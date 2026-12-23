import { describe, expect, it } from "vitest";
import { MEDIA_RULES } from "../../../../../src/shared/media/media-rules";
import {
  mediaResponseHead,
  parseRangeHeader,
  parseUploadParams,
  selectReadConditions,
} from "../../../../../src/worker/features/media/media-http";
import { AppError } from "../../../../../src/worker/lib/http/app-error";

const IMAGE = { kind: "image", width: "1200", height: "800", contentLength: "1000", contentType: "image/jpeg" };
const AUDIO = { kind: "audio", width: undefined, height: undefined, contentLength: "5000", contentType: "audio/mpeg" };

/** 投げられた AppError の status と code を取り出す。 */
function rejection(run: () => unknown): { status: number; code: string } {
  try {
    run();
  } catch (error) {
    if (error instanceof AppError) return { status: error.status, code: error.code };
    throw error;
  }
  throw new Error("エラーにならなかった");
}

describe("アップロードの入力の検証", () => {
  it("画像は種別・Content-Type・大きさ・寸法を受け取る", () => {
    expect(parseUploadParams(IMAGE)).toEqual({ kind: "image", contentType: "image/jpeg", size: 1000, width: 1200, height: 800 });
  });

  it("Content-Type のパラメータと大文字小文字は無視する", () => {
    expect(parseUploadParams({ ...IMAGE, contentType: "Image/JPEG; charset=binary" }).contentType).toBe("image/jpeg");
  });

  it("音源は寸法を見ず、0 として扱う", () => {
    expect(parseUploadParams({ ...AUDIO, width: "abc", height: "-1" })).toEqual({
      kind: "audio",
      contentType: "audio/mpeg",
      size: 5000,
      width: 0,
      height: 0,
    });
  });

  it.each([undefined, "", "video", "IMAGE", "image,audio"])("kind が %s なら 400 invalid_input", (kind) => {
    expect(rejection(() => parseUploadParams({ ...IMAGE, kind }))).toEqual({ status: 400, code: "invalid_input" });
  });

  it("Content-Length がなければ 411 length_required", () => {
    expect(rejection(() => parseUploadParams({ ...IMAGE, contentLength: undefined }))).toEqual({
      status: 411,
      code: "length_required",
    });
  });

  it.each(["abc", "-5", "1.5", "1e3", ""])("Content-Length が数値でない（%s）なら 400 invalid_input", (contentLength) => {
    expect(rejection(() => parseUploadParams({ ...IMAGE, contentLength }))).toEqual({ status: 400, code: "invalid_input" });
  });

  it.each(["image/svg+xml", "text/html", "image/png", "image/webp", "video/mp4", "audio/mpeg", undefined])(
    "画像として %s は 415 unsupported_media_type",
    (contentType) => {
      expect(rejection(() => parseUploadParams({ ...IMAGE, contentType }))).toEqual({
        status: 415,
        code: "unsupported_media_type",
      });
    },
  );

  it("音源として video/mp4 や image/jpeg は 415", () => {
    for (const contentType of ["video/mp4", "image/jpeg"]) {
      expect(rejection(() => parseUploadParams({ ...AUDIO, contentType })).status).toBe(415);
    }
  });

  it("上限ちょうどは受け付け、1バイト超は 413 too_large", () => {
    const max = MEDIA_RULES.image.maxBytes;
    expect(parseUploadParams({ ...IMAGE, contentLength: String(max) }).size).toBe(max);
    expect(rejection(() => parseUploadParams({ ...IMAGE, contentLength: String(max + 1) }))).toEqual({
      status: 413,
      code: "too_large",
    });
  });

  it("0バイトは 400 invalid_input", () => {
    expect(rejection(() => parseUploadParams({ ...IMAGE, contentLength: "0" }))).toEqual({ status: 400, code: "invalid_input" });
  });

  it("画像の寸法は 1〜20000 の整数だけ受け付ける", () => {
    expect(parseUploadParams({ ...IMAGE, width: "1", height: "20000" })).toMatchObject({ width: 1, height: 20000 });
    for (const bad of [undefined, "", "0", "-1", "abc", "1.5", "20001", "99999", "100000", "1e3", " 10", "0x10", "010"]) {
      expect(rejection(() => parseUploadParams({ ...IMAGE, width: bad }))).toEqual({ status: 400, code: "invalid_input" });
      expect(rejection(() => parseUploadParams({ ...IMAGE, height: bad }))).toEqual({ status: 400, code: "invalid_input" });
    }
  });
});

describe("Range ヘッダーの解釈", () => {
  it("ヘッダーがなければ null", () => {
    expect(parseRangeHeader(undefined)).toBeNull();
  });

  it("開始と終了の指定", () => {
    expect(parseRangeHeader("bytes=0-9")).toEqual({ kind: "from", start: 0, end: 9 });
    expect(parseRangeHeader("bytes=0-1")).toEqual({ kind: "from", start: 0, end: 1 });
  });

  it("開始だけの指定（開放範囲）", () => {
    expect(parseRangeHeader("bytes=5-")).toEqual({ kind: "from", start: 5, end: null });
  });

  it("末尾からの指定", () => {
    expect(parseRangeHeader("bytes=-10")).toEqual({ kind: "suffix", length: 10 });
  });

  it.each(["bytes=abc", "items=0-1", "bytes=0-1,5-6", "bytes=5-2", "bytes=-", "bytes=--5", "bytes=1-2-3", "garbage", ""])(
    "解釈できない指定（%s）は無視する（null）",
    (value) => {
      expect(parseRangeHeader(value)).toBeNull();
    },
  );
});

describe("R2 に渡す条件ヘッダーの選別", () => {
  it("解釈できる Range と、単一の ETag の If-None-Match だけを渡す", () => {
    const selected = selectReadConditions(new Headers({ Range: "bytes=0-9", "If-None-Match": '"abc123"', Cookie: "mem_view=x" }));
    expect([...selected.entries()].sort()).toEqual([
      ["if-none-match", '"abc123"'],
      ["range", "bytes=0-9"],
    ]);
  });

  it("弱い ETag も渡す", () => {
    expect(selectReadConditions(new Headers({ "If-None-Match": 'W/"abc123"' })).get("If-None-Match")).toBe('W/"abc123"');
  });

  it("形式が不正な値や、扱わない条件ヘッダーは渡さない", () => {
    const selected = selectReadConditions(
      new Headers({
        Range: "bytes=abc",
        "If-None-Match": "garbage",
        "If-Match": '"abc123"',
        "If-Modified-Since": "Wed, 23 Dec 2026 04:02:23 GMT",
        "If-Unmodified-Since": "Wed, 23 Dec 2026 04:02:23 GMT",
      }),
    );
    expect([...selected.keys()]).toEqual([]);
  });
});

describe("メディア配信の応答ヘッダー", () => {
  const object = { size: 100, httpEtag: '"etag1"', contentType: "image/jpeg", hasBody: true };
  const common = {
    "Content-Type": "image/jpeg",
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "private, max-age=3600",
    ETag: '"etag1"',
    "Accept-Ranges": "bytes",
  };

  it("Range がなければ 200 で全体を返す", () => {
    expect(mediaResponseHead({ ...object, range: { offset: 0, length: 100 } }, null)).toEqual({
      status: 200,
      headers: { ...common, "Content-Length": "100" },
    });
  });

  it("Range があれば 206 で、返す範囲を Content-Range に書く", () => {
    expect(mediaResponseHead({ ...object, range: { offset: 0, length: 10 } }, { kind: "from", start: 0, end: 9 })).toEqual({
      status: 206,
      headers: { ...common, "Content-Length": "10", "Content-Range": "bytes 0-9/100" },
    });
  });

  it("開放範囲は末尾までを返す", () => {
    const head = mediaResponseHead({ ...object, range: { offset: 5 } }, { kind: "from", start: 5, end: null });
    expect(head.status).toBe(206);
    expect(head.headers["Content-Range"]).toBe("bytes 5-99/100");
    expect(head.headers["Content-Length"]).toBe("95");
  });

  it("末尾からの範囲（suffix の形で返ってきた場合も）を解決する", () => {
    const head = mediaResponseHead({ ...object, range: { suffix: 10 } }, { kind: "suffix", length: 10 });
    expect(head.status).toBe(206);
    expect(head.headers["Content-Range"]).toBe("bytes 90-99/100");
  });

  it("全体を指す範囲（bytes=0-）でも 206 で返す", () => {
    const head = mediaResponseHead({ ...object, range: { offset: 0, length: 100 } }, { kind: "from", start: 0, end: null });
    expect(head.status).toBe(206);
    expect(head.headers["Content-Range"]).toBe("bytes 0-99/100");
  });

  it("開始位置が大きさ以上なら 416 で、全体の大きさだけを知らせる", () => {
    expect(mediaResponseHead({ ...object, range: { offset: 0, length: 100 } }, { kind: "from", start: 100, end: null })).toEqual({
      status: 416,
      headers: { "Content-Range": "bytes */100", "Cache-Control": "no-store" },
    });
  });

  it("本文なし（If-None-Match が一致）は 304 で、ETag とキャッシュの指定だけを返す", () => {
    expect(mediaResponseHead({ ...object, hasBody: false, range: undefined }, null)).toEqual({
      status: 304,
      headers: { ETag: '"etag1"', "Cache-Control": "private, max-age=3600" },
    });
  });

  it("許可リストにない Content-Type で保存されていたものは、実行されない種別として返す", () => {
    for (const contentType of ["text/html", "image/svg+xml", undefined]) {
      const head = mediaResponseHead({ ...object, contentType, range: { offset: 0, length: 100 } }, null);
      expect(head.headers["Content-Type"]).toBe("application/octet-stream");
      expect(head.headers["X-Content-Type-Options"]).toBe("nosniff");
    }
  });
});

import { describe, expect, it } from "vitest";
import { checkUpload, IMAGE_MAX_DIMENSION, MEDIA_RULES } from "../../../../src/shared/media/media-rules";

describe("メディアの受け入れ判定", () => {
  it("画像は上限ちょうどまで可、1バイト超えると不可", () => {
    const max = MEDIA_RULES.image.maxBytes;
    expect(checkUpload({ kind: "image", contentType: "image/jpeg", size: max })).toEqual({ ok: true, contentType: "image/jpeg" });
    expect(checkUpload({ kind: "image", contentType: "image/jpeg", size: max + 1 })).toEqual({ ok: false, reason: "too_large" });
  });

  it("音源は上限ちょうどまで可、1バイト超えると不可", () => {
    const max = MEDIA_RULES.audio.maxBytes;
    expect(checkUpload({ kind: "audio", contentType: "audio/mpeg", size: max }).ok).toBe(true);
    expect(checkUpload({ kind: "audio", contentType: "audio/mpeg", size: max + 1 })).toEqual({ ok: false, reason: "too_large" });
  });

  it("実行されうる形式（SVG・HTML）は不可", () => {
    expect(checkUpload({ kind: "image", contentType: "image/svg+xml", size: 100 })).toEqual({ ok: false, reason: "unsupported_media_type" });
    expect(checkUpload({ kind: "image", contentType: "text/html", size: 100 })).toEqual({ ok: false, reason: "unsupported_media_type" });
  });

  it("種別と Content-Type が食い違えば不可", () => {
    expect(checkUpload({ kind: "image", contentType: "audio/mpeg", size: 100 })).toEqual({ ok: false, reason: "unsupported_media_type" });
    expect(checkUpload({ kind: "audio", contentType: "image/jpeg", size: 100 })).toEqual({ ok: false, reason: "unsupported_media_type" });
  });

  it("再エンコード前の形式（PNG・WebP）と動画は不可", () => {
    expect(checkUpload({ kind: "image", contentType: "image/png", size: 100 })).toEqual({ ok: false, reason: "unsupported_media_type" });
    expect(checkUpload({ kind: "image", contentType: "image/webp", size: 100 })).toEqual({ ok: false, reason: "unsupported_media_type" });
    expect(checkUpload({ kind: "audio", contentType: "video/mp4", size: 100 })).toEqual({ ok: false, reason: "unsupported_media_type" });
  });

  it("音源は MP3・M4A・AAC・WAV を、ブラウザが報告する別名も含めて受け付ける", () => {
    for (const contentType of ["audio/mpeg", "audio/mp3", "audio/mp4", "audio/x-m4a", "audio/aac", "audio/wav", "audio/x-wav"]) {
      expect(checkUpload({ kind: "audio", contentType, size: 100 })).toEqual({ ok: true, contentType });
    }
  });

  it("0バイトは不可", () => {
    expect(checkUpload({ kind: "image", contentType: "image/jpeg", size: 0 })).toEqual({ ok: false, reason: "empty" });
  });

  it("Content-Type は大文字やパラメータ付きでも正規化して返す", () => {
    expect(checkUpload({ kind: "image", contentType: "Image/JPEG; charset=binary", size: 10 })).toEqual({
      ok: true,
      contentType: "image/jpeg",
    });
  });

  it("Content-Type が空なら不可", () => {
    expect(checkUpload({ kind: "image", contentType: "", size: 10 })).toEqual({ ok: false, reason: "unsupported_media_type" });
  });
});

// 上限の値そのものを固定する（定数を書き換えたら、ここが落ちて気づけるようにする）
describe("メディアの上限値", () => {
  it("画像は 8MB（8,388,608 バイト）まで", () => {
    expect(MEDIA_RULES.image.maxBytes).toBe(8_388_608);
    expect(checkUpload({ kind: "image", contentType: "image/jpeg", size: 8_388_608 }).ok).toBe(true);
    expect(checkUpload({ kind: "image", contentType: "image/jpeg", size: 8_388_609 })).toEqual({ ok: false, reason: "too_large" });
  });

  it("音源は 25MB（26,214,400 バイト）まで", () => {
    expect(MEDIA_RULES.audio.maxBytes).toBe(26_214_400);
    expect(checkUpload({ kind: "audio", contentType: "audio/mpeg", size: 26_214_400 }).ok).toBe(true);
    expect(checkUpload({ kind: "audio", contentType: "audio/mpeg", size: 26_214_401 })).toEqual({ ok: false, reason: "too_large" });
  });

  it("画像の幅・高さは 20000 まで", () => {
    expect(IMAGE_MAX_DIMENSION).toBe(20000);
  });
});

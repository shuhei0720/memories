import { describe, expect, it } from "vitest";
import type { UploadedMedia } from "../../src/shared/media/media-api";
import { MEDIA_RULES } from "../../src/shared/media/media-rules";
import { OTHER_PASSPHRASE, TEST_HINT, TEST_PASSPHRASE, TEST_PROOF, WRONG_PROOF } from "../support/api-credentials";
import { sampleContent, sampleMoment, SAMPLE_MEDIA_ID } from "../support/sample-content";
import { sampleAudioBytes, sampleJpegBytes } from "../support/sample-media";
import { errorOf, snapshotBucket, TestClient, withTamperedSignature } from "./support/client";
import {
  currentGateId,
  preparePage,
  regenerateSlug,
  saveContent,
  sendUpload,
  setAccess,
  setPublished,
  setUpOwner,
  uploadAudio,
  uploadJpeg,
  viewerWithToken,
} from "./support/scenario";

const MEDIA_ID_FORMAT = /^[a-z0-9]{20}$/;

async function bytesOf(response: Response): Promise<Uint8Array> {
  return new Uint8Array(await response.arrayBuffer());
}

describe("メディアのアップロード", () => {
  it("JPEG をアップロードすると 201 で、サーバーが決めたIDと保存した種別・寸法が返る", async () => {
    const owner = await setUpOwner();
    const bytes = sampleJpegBytes(300);
    const response = await sendUpload(owner, { bytes, width: 1200, height: 800 });

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({
      id: expect.stringMatching(MEDIA_ID_FORMAT),
      kind: "image",
      contentType: "image/jpeg",
      size: 300,
      width: 1200,
      height: 800,
    });
  });

  it("音源は寸法なしでアップロードでき、寸法は 0 として返る", async () => {
    const owner = await setUpOwner();
    const response = await sendUpload(owner, { kind: "audio", contentType: "audio/mpeg", bytes: sampleAudioBytes(700) });

    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ kind: "audio", contentType: "audio/mpeg", size: 700, width: 0, height: 0 });
  });

  it("アップロードのたびに別のIDになる", async () => {
    const owner = await setUpOwner();
    const first = await uploadJpeg(owner);
    const second = await uploadJpeg(owner);
    expect(second.id).not.toBe(first.id);
  });

  it.each([
    ["image", "image/svg+xml"],
    ["image", "text/html"],
    ["image", "image/png"],
    ["image", "video/mp4"],
    ["image", "audio/mpeg"],
    ["audio", "video/mp4"],
    ["audio", "image/jpeg"],
  ])("kind=%s に %s は 415 unsupported_media_type で、保存されない", async (kind, contentType) => {
    const owner = await setUpOwner();
    const before = await snapshotBucket();

    const response = await sendUpload(owner, { kind, contentType, width: 100, height: 100 });
    expect(response.status).toBe(415);
    expect((await errorOf(response)).code).toBe("unsupported_media_type");
    expect(await snapshotBucket()).toEqual(before);
  });

  it("上限ちょうどの画像は受け付け、1バイトでも超えると 413 too_large で保存されない", async () => {
    const owner = await setUpOwner();
    const max = MEDIA_RULES.image.maxBytes;

    const accepted = await sendUpload(owner, { bytes: sampleJpegBytes(max), width: 100, height: 100 });
    expect(accepted.status).toBe(201);
    const before = await snapshotBucket();

    const rejected = await sendUpload(owner, { bytes: sampleJpegBytes(max + 1), width: 100, height: 100 });
    expect(rejected.status).toBe(413);
    expect((await errorOf(rejected)).code).toBe("too_large");
    expect(await snapshotBucket()).toEqual(before);
  });

  it("Content-Length がなければ 411 length_required", async () => {
    const owner = await setUpOwner();
    const before = await snapshotBucket();

    const response = await sendUpload(owner, { width: 100, height: 100, withContentLength: false });
    expect(response.status).toBe(411);
    expect((await errorOf(response)).code).toBe("length_required");
    expect(await snapshotBucket()).toEqual(before);
  });

  it("0バイトは 400 invalid_input", async () => {
    const owner = await setUpOwner();
    const response = await sendUpload(owner, { bytes: new Uint8Array(0), width: 100, height: 100 });
    expect(response.status).toBe(400);
    expect((await errorOf(response)).code).toBe("invalid_input");
  });

  it.each(["video", "", "IMAGE"])("kind が不正（%s）なら 400 invalid_input", async (kind) => {
    const owner = await setUpOwner();
    const before = await snapshotBucket();
    const response = await sendUpload(owner, { kind, width: 100, height: 100 });
    expect(response.status).toBe(400);
    expect((await errorOf(response)).code).toBe("invalid_input");
    expect(await snapshotBucket()).toEqual(before);
  });

  it.each([
    ["幅が 0", { width: 0, height: 100 }],
    ["高さが 0", { width: 100, height: 0 }],
    ["幅が負数", { width: -5, height: 100 }],
    ["高さが負数", { width: 100, height: -5 }],
    ["幅が数値でない", { width: "abc", height: 100 }],
    ["高さが小数", { width: 100, height: "1.5" }],
    ["幅が上限超え", { width: 20001, height: 100 }],
    ["幅がない", { height: 100 }],
    ["高さがない", { width: 100 }],
  ])("画像の寸法が不正（%s）なら 400 invalid_input で、保存されない", async (_label, size) => {
    const owner = await setUpOwner();
    const before = await snapshotBucket();
    const response = await sendUpload(owner, size);
    expect(response.status).toBe(400);
    expect((await errorOf(response)).code).toBe("invalid_input");
    expect(await snapshotBucket()).toEqual(before);
  });

  it("Content-Length と本文の長さが食い違うアップロードは 400 で、保存されない", async () => {
    const owner = await setUpOwner();
    const before = await snapshotBucket();
    const response = await owner.post("/api/media?kind=image&width=100&height=100", {
      body: sampleJpegBytes(256),
      headers: { "Content-Type": "image/jpeg", "Content-Length": "100" },
    });
    expect(response.status).toBe(400);
    expect((await errorOf(response)).code).toBe("invalid_input");
    expect(await snapshotBucket()).toEqual(before);
  });
});

describe("メディアの配信（編集者）", () => {
  it("アップロードしたバイト列を同一内容で取得でき、保存時の Content-Type と nosniff が付く", async () => {
    const owner = await setUpOwner();
    const bytes = sampleJpegBytes(1000);
    const media = await uploadJpeg(owner, bytes);

    const response = await owner.get(`/media/${media.id}`);
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("image/jpeg");
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(response.headers.get("Cache-Control")).toBe("private, max-age=3600");
    expect(response.headers.get("Accept-Ranges")).toBe("bytes");
    expect(response.headers.get("ETag")).toMatch(/^"[^"]+"$/);
    expect(await bytesOf(response)).toEqual(bytes);
  });

  it("音源も保存時の Content-Type で取得できる", async () => {
    const owner = await setUpOwner();
    const bytes = sampleAudioBytes(2000);
    const media = await uploadAudio(owner, bytes);

    const response = await owner.get(`/media/${media.id}`);
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("audio/mpeg");
    expect(await bytesOf(response)).toEqual(bytes);
  });

  it("Cookie がなければ 401 で、本文にメディアの中身もIDも含まれない", async () => {
    const owner = await setUpOwner();
    const media = await uploadJpeg(owner);

    const response = await new TestClient().get(`/media/${media.id}`);
    expect(response.status).toBe(401);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    const text = await response.text();
    expect(JSON.parse(text)).toEqual({ error: { code: "unauthorized", message: expect.any(String) } });
    expect(text).not.toContain(media.id);
  });

  it("Cookie がなければ、存在しないID・形式違反のIDでも 401（存在の有無を教えない）", async () => {
    await setUpOwner();
    for (const id of [SAMPLE_MEDIA_ID, "short", "UPPERCASE00000000000"]) {
      const response = await new TestClient().get(`/media/${id}`);
      expect(response.status).toBe(401);
    }
  });

  it("Cookie がなければ、Range つき・If-None-Match つきでも 401（206 や 304 を返さない）", async () => {
    const owner = await setUpOwner();
    const media = await uploadJpeg(owner);
    const etag = (await owner.get(`/media/${media.id}`)).headers.get("ETag") ?? "";
    expect(etag).not.toBe("");

    const anonymous = new TestClient();
    const ranged = await anonymous.get(`/media/${media.id}`, { headers: { Range: "bytes=0-9" } });
    expect(ranged.status).toBe(401);
    expect(ranged.headers.get("Content-Range")).toBeNull();
    expect((await errorOf(ranged)).code).toBe("unauthorized");

    const conditional = await anonymous.get(`/media/${media.id}`, { headers: { "If-None-Match": etag } });
    expect(conditional.status).toBe(401);
    expect(conditional.headers.get("ETag")).toBeNull();
  });

  it.each(["short", "UPPERCASE00000000000", "has-hyphen-000000000", "a".repeat(41)])(
    "形式違反のID（%s）は 404",
    async (id) => {
      const owner = await setUpOwner();
      const response = await owner.get(`/media/${id}`);
      expect(response.status).toBe(404);
      expect((await errorOf(response)).code).toBe("not_found");
    },
  );

  it("存在しないIDは 404", async () => {
    const owner = await setUpOwner();
    const response = await owner.get(`/media/${SAMPLE_MEDIA_ID}`);
    expect(response.status).toBe(404);
    expect((await errorOf(response)).code).toBe("not_found");
  });

  describe("Range と条件付き取得", () => {
    const bytes = sampleJpegBytes(1000);

    async function uploaded(): Promise<{ owner: TestClient; media: UploadedMedia }> {
      const owner = await setUpOwner();
      return { owner, media: await uploadJpeg(owner, bytes) };
    }

    it.each([
      ["bytes=0-9", "bytes 0-9/1000", bytes.slice(0, 10)],
      ["bytes=0-1", "bytes 0-1/1000", bytes.slice(0, 2)],
      ["bytes=5-", "bytes 5-999/1000", bytes.slice(5)],
      ["bytes=990-2000", "bytes 990-999/1000", bytes.slice(990)],
      ["bytes=-10", "bytes 990-999/1000", bytes.slice(990)],
    ])("Range: %s には 206 と Content-Range: %s で、その範囲だけを返す", async (range, contentRange, expected) => {
      const { owner, media } = await uploaded();
      const response = await owner.get(`/media/${media.id}`, { headers: { Range: range } });

      expect(response.status).toBe(206);
      expect(response.headers.get("Content-Range")).toBe(contentRange);
      expect(response.headers.get("Accept-Ranges")).toBe("bytes");
      expect(response.headers.get("Content-Type")).toBe("image/jpeg");
      expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
      expect(await bytesOf(response)).toEqual(expected);
    });

    it("大きさを超えた位置から始まる Range は 416", async () => {
      const { owner, media } = await uploaded();
      const response = await owner.get(`/media/${media.id}`, { headers: { Range: "bytes=1000-" } });
      expect(response.status).toBe(416);
      expect(response.headers.get("Content-Range")).toBe("bytes */1000");
    });

    it.each(["bytes=abc", "items=0-1", "bytes=0-1,5-6"])("解釈できない Range（%s）は無視して全体を 200 で返す", async (range) => {
      const { owner, media } = await uploaded();
      const response = await owner.get(`/media/${media.id}`, { headers: { Range: range } });
      expect(response.status).toBe(200);
      expect(response.headers.get("Content-Range")).toBeNull();
      expect(await bytesOf(response)).toEqual(bytes);
    });

    it("If-None-Match が ETag と一致すれば 304 で、本文を返さない", async () => {
      const { owner, media } = await uploaded();
      const etag = (await owner.get(`/media/${media.id}`)).headers.get("ETag") ?? "";

      const response = await owner.get(`/media/${media.id}`, { headers: { "If-None-Match": etag } });
      expect(response.status).toBe(304);
      expect(response.headers.get("ETag")).toBe(etag);
      expect(response.headers.get("Cache-Control")).toBe("private, max-age=3600");
      expect((await bytesOf(response)).byteLength).toBe(0);
    });

    it("If-None-Match が一致しなければ 200 で全体を返す", async () => {
      const { owner, media } = await uploaded();
      const response = await owner.get(`/media/${media.id}`, { headers: { "If-None-Match": '"some-other-etag"' } });
      expect(response.status).toBe(200);
      expect(await bytesOf(response)).toEqual(bytes);
    });

    it("形式が不正な If-None-Match は無視して 200 で返す", async () => {
      const { owner, media } = await uploaded();
      const response = await owner.get(`/media/${media.id}`, { headers: { "If-None-Match": "garbage" } });
      expect(response.status).toBe(200);
      expect(await bytesOf(response)).toEqual(bytes);
    });
  });
});

describe("メディアの配信（閲覧トークン）", () => {
  // 閲覧Cookieは、閲覧APIを通さずに直接発行したトークンで用意する（閲覧APIの確認は viewing のテストが行う）

  it("公開中で gateId が一致する閲覧トークンなら、ページが参照している写真を取得できる", async () => {
    const page = await preparePage();
    const viewer = await viewerWithToken();

    const response = await viewer.get(`/media/${page.mediaId}`);
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("image/jpeg");
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(response.headers.get("Cache-Control")).toBe("private, max-age=3600");
    expect(await bytesOf(response)).toEqual(page.mediaBytes);
  });

  it("合言葉なしの公開ページでも、閲覧トークンがなければ 401（slug やIDを知っているだけでは取れない）", async () => {
    const page = await preparePage({ passphrase: null });
    expect((await new TestClient().get(`/media/${page.mediaId}`)).status).toBe(401);
    expect((await (await viewerWithToken()).get(`/media/${page.mediaId}`)).status).toBe(200);
  });

  it("BGM として参照している音源も取得できる", async () => {
    const owner = await setUpOwner();
    const bgmBytes = sampleAudioBytes(900);
    const bgm = await uploadAudio(owner, bgmBytes);
    await saveContent(owner, sampleContent({ moments: [], bgmMediaId: bgm.id }));
    await setPublished(owner, true);

    const response = await (await viewerWithToken()).get(`/media/${bgm.id}`);
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("audio/mpeg");
    expect(await bytesOf(response)).toEqual(bgmBytes);
  });

  it("ページが参照していないメディアは 404（編集者は取れる）", async () => {
    const page = await preparePage();
    const spare = await uploadJpeg(page.owner, sampleJpegBytes(321));
    const viewer = await viewerWithToken();

    const response = await viewer.get(`/media/${spare.id}`);
    expect(response.status).toBe(404);
    expect((await errorOf(response)).code).toBe("not_found");
    expect((await page.owner.get(`/media/${spare.id}`)).status).toBe(200);
  });

  it("ページから外した写真は取れなくなり、差し替えた写真は取れる", async () => {
    const page = await preparePage();
    const replacement = await uploadJpeg(page.owner, sampleJpegBytes(444));
    const viewer = await viewerWithToken();
    expect((await viewer.get(`/media/${page.mediaId}`)).status).toBe(200);

    await saveContent(page.owner, { ...page.content, moments: [sampleMoment({ mediaId: replacement.id })] });

    expect((await viewer.get(`/media/${page.mediaId}`)).status).toBe(404);
    const fresh = await viewer.get(`/media/${replacement.id}`);
    expect(fresh.status).toBe(200);
    expect(await bytesOf(fresh)).toEqual(sampleJpegBytes(444));
    // 編集者は、外した写真もまだ取れる（削除するまで残っている）
    expect((await page.owner.get(`/media/${page.mediaId}`)).status).toBe(200);
  });

  it("存在しないID・形式違反のIDは 404", async () => {
    await preparePage();
    const viewer = await viewerWithToken();
    for (const id of [SAMPLE_MEDIA_ID, "short", "UPPERCASE00000000000"]) {
      const response = await viewer.get(`/media/${id}`);
      expect(response.status).toBe(404);
      expect((await errorOf(response)).code).toBe("not_found");
    }
  });

  it("非公開のページでは、閲覧トークンがあっても 401。再び公開すれば同じトークンで取れる", async () => {
    const page = await preparePage();
    const viewer = await viewerWithToken();

    await setPublished(page.owner, false);
    const response = await viewer.get(`/media/${page.mediaId}`);
    expect(response.status).toBe(401);
    expect((await errorOf(response)).code).toBe("unauthorized");

    await setPublished(page.owner, true);
    expect((await viewer.get(`/media/${page.mediaId}`)).status).toBe(200);
  });

  it.each([
    ["合言葉を変更", (page: { owner: TestClient }) => setAccess(page.owner, { passphrase: OTHER_PASSPHRASE, hint: TEST_HINT })],
    ["合言葉を解除", (page: { owner: TestClient }) => setAccess(page.owner, { passphrase: null, hint: "" })],
    ["slug を再生成", (page: { owner: TestClient }) => regenerateSlug(page.owner)],
  ])("%s すると、それまでの閲覧トークンでは 401 になり、新しい gateId のトークンなら取れる", async (_label, change) => {
    const page = await preparePage();
    const viewer = await viewerWithToken();
    expect((await viewer.get(`/media/${page.mediaId}`)).status).toBe(200);

    await change(page);

    const response = await viewer.get(`/media/${page.mediaId}`);
    expect(response.status).toBe(401);
    const text = await response.text();
    expect(JSON.parse(text)).toEqual({ error: { code: "unauthorized", message: expect.any(String) } });
    expect(text).not.toContain(page.mediaId);
    expect((await (await viewerWithToken()).get(`/media/${page.mediaId}`)).status).toBe(200);
  });

  it("ヒントだけの変更では、それまでの閲覧トークンは有効なまま", async () => {
    const page = await preparePage();
    const viewer = await viewerWithToken();

    await setAccess(page.owner, { hint: "別のヒント" });
    expect((await viewer.get(`/media/${page.mediaId}`)).status).toBe(200);
  });

  it("別の gateId のトークン・期限切れ・改ざん・用途違いのトークンは 401", async () => {
    const page = await preparePage();
    const valid = (await viewerWithToken()).cookies.get("mem_view") ?? "";
    const eightDaysAgo = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000);

    const rejected = [
      (await viewerWithToken({ gateId: "gate0000000000000000" })).cookies.get("mem_view") ?? "",
      (await viewerWithToken({ issuedAt: eightDaysAgo })).cookies.get("mem_view") ?? "",
      withTamperedSignature(valid),
      "not-a-token",
      page.owner.cookies.get("mem_owner") ?? "",
    ];
    for (const token of rejected) {
      const client = new TestClient();
      client.cookies.set("mem_view", token);
      expect((await client.get(`/media/${page.mediaId}`)).status).toBe(401);
    }

    // 期限まで1日残っているトークンは通る（有効期間は7日）
    const sixDaysAgo = new Date(Date.now() - 6 * 24 * 60 * 60 * 1000);
    expect((await (await viewerWithToken({ issuedAt: sixDaysAgo })).get(`/media/${page.mediaId}`)).status).toBe(200);
  });

  it("閲覧トークンを編集者Cookieの名前で送っても、参照されていないメディアは取れない", async () => {
    const page = await preparePage();
    const spare = await uploadJpeg(page.owner, sampleJpegBytes(321));
    const client = new TestClient();
    client.cookies.set("mem_owner", (await viewerWithToken()).cookies.get("mem_view") ?? "");

    expect((await client.get(`/media/${spare.id}`)).status).toBe(401);
    expect((await client.get(`/media/${page.mediaId}`)).status).toBe(401);
  });

  it("Range と If-None-Match は認可を通ったときだけ働き、失効後は同じリクエストでも 401", async () => {
    const page = await preparePage();
    const viewer = await viewerWithToken();

    const ranged = await viewer.get(`/media/${page.mediaId}`, { headers: { Range: "bytes=0-9" } });
    expect(ranged.status).toBe(206);
    expect(ranged.headers.get("Content-Range")).toBe(`bytes 0-9/${page.mediaBytes.byteLength}`);
    expect(await bytesOf(ranged)).toEqual(page.mediaBytes.slice(0, 10));

    const etag = (await viewer.get(`/media/${page.mediaId}`)).headers.get("ETag") ?? "";
    expect(etag).not.toBe("");
    expect((await viewer.get(`/media/${page.mediaId}`, { headers: { "If-None-Match": etag } })).status).toBe(304);

    await setAccess(page.owner, { passphrase: OTHER_PASSPHRASE, hint: TEST_HINT });

    const conditional = await viewer.get(`/media/${page.mediaId}`, { headers: { "If-None-Match": etag } });
    expect(conditional.status).toBe(401);
    expect(conditional.headers.get("ETag")).toBeNull();
    const rangedAfter = await viewer.get(`/media/${page.mediaId}`, { headers: { Range: "bytes=0-9" } });
    expect(rangedAfter.status).toBe(401);
    expect(rangedAfter.headers.get("Content-Range")).toBeNull();
  });

  it("ログインが 429 で止められている間も、閲覧トークンでのメディア取得は通る", async () => {
    const page = await preparePage();
    const viewer = await viewerWithToken();
    const attacker = new TestClient();
    for (let attempt = 0; attempt < 10; attempt += 1) {
      expect((await attacker.post("/api/auth/login", { json: { proof: WRONG_PROOF } })).status).toBe(401);
    }
    expect((await attacker.post("/api/auth/login", { json: { proof: TEST_PROOF } })).status).toBe(429);

    expect((await viewer.get(`/media/${page.mediaId}`)).status).toBe(200);
    expect((await page.owner.get(`/media/${page.mediaId}`)).status).toBe(200);
  });

  it("合言葉つきで公開していても、編集者は閲覧トークンなしで全メディアを取れる", async () => {
    const page = await preparePage({ passphrase: TEST_PASSPHRASE });
    const spare = await uploadJpeg(page.owner, sampleJpegBytes(321));
    expect(await currentGateId()).toMatch(/^[a-z0-9]{20}$/);

    expect((await page.owner.get(`/media/${page.mediaId}`)).status).toBe(200);
    expect((await page.owner.get(`/media/${spare.id}`)).status).toBe(200);
  });
});

describe("メディアの削除", () => {
  it("ページが写真として参照しているメディアは 409 media_in_use で、消えない", async () => {
    const owner = await setUpOwner();
    const media = await uploadJpeg(owner);
    await saveContent(owner, sampleContent({ moments: [sampleMoment({ mediaId: media.id })] }));

    const response = await owner.delete(`/api/media/${media.id}`);
    expect(response.status).toBe(409);
    expect((await errorOf(response)).code).toBe("media_in_use");
    expect((await owner.get(`/media/${media.id}`)).status).toBe(200);
  });

  it("ページが BGM として参照しているメディアも 409 media_in_use", async () => {
    const owner = await setUpOwner();
    const bgm = await uploadAudio(owner);
    await saveContent(owner, sampleContent({ moments: [], bgmMediaId: bgm.id }));

    const response = await owner.delete(`/api/media/${bgm.id}`);
    expect(response.status).toBe(409);
    expect((await errorOf(response)).code).toBe("media_in_use");
    expect((await owner.get(`/media/${bgm.id}`)).status).toBe(200);
  });

  it("参照を外した保存の後は 204 で削除でき、以後の取得は 404", async () => {
    const owner = await setUpOwner();
    const media = await uploadJpeg(owner);
    await saveContent(owner, sampleContent({ moments: [sampleMoment({ mediaId: media.id })] }));
    await saveContent(owner, sampleContent({ moments: [] }));

    const response = await owner.delete(`/api/media/${media.id}`);
    expect(response.status).toBe(204);
    expect((await owner.get(`/media/${media.id}`)).status).toBe(404);
  });

  it("他のメディアを消しても、残したメディアはそのまま取れる", async () => {
    const owner = await setUpOwner();
    const kept = await uploadJpeg(owner, sampleJpegBytes(400));
    const removed = await uploadJpeg(owner, sampleJpegBytes(500));

    expect((await owner.delete(`/api/media/${removed.id}`)).status).toBe(204);
    expect((await owner.get(`/media/${removed.id}`)).status).toBe(404);
    const response = await owner.get(`/media/${kept.id}`);
    expect(response.status).toBe(200);
    expect(await bytesOf(response)).toEqual(sampleJpegBytes(400));
  });

  it("存在しないIDの削除も 204（やり直しても同じ結果）", async () => {
    const owner = await setUpOwner();
    expect((await owner.delete(`/api/media/${SAMPLE_MEDIA_ID}`)).status).toBe(204);
  });

  it("形式違反のIDの削除は 404", async () => {
    const owner = await setUpOwner();
    const response = await owner.delete("/api/media/NOT-AN-ID");
    expect(response.status).toBe(404);
    expect((await errorOf(response)).code).toBe("not_found");
  });
});

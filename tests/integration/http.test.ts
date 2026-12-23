import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import app from "../../src/worker/index";
import { TEST_PROOF, TEST_SALT } from "../support/api-credentials";
import { sampleContent } from "../support/sample-content";
import { errorOf, snapshotBucket, TestClient } from "./support/client";
import { getPage, setUpOwner, uploadJpeg } from "./support/scenario";
import { STORAGE_KEYS } from "./support/storage-keys";

const OTHER_ORIGIN = "https://other.example";

/** JSON本文の上限（512KB）。値そのものをここで固定する。 */
const JSON_LIMIT_BYTES = 524_288;
const CHUNK_BYTES = 64 * 1024;

/**
 * 指定したバイト数ちょうどの、妥当なJSON本文（公開状態の切り替え）。
 * 余白は多バイト文字で埋める（文字数ではなくバイト数で数えていることを確かめるため）。
 */
function publishedJsonOfBytes(totalBytes: number): Uint8Array<ArrayBuffer> {
  const encoder = new TextEncoder();
  const head = '{"published":true,"pad":"';
  const tail = '"}';
  const room = totalBytes - encoder.encode(head).byteLength - encoder.encode(tail).byteLength;
  const wide = "あ"; // UTF-8 で3バイト
  const text = `${head}${wide.repeat(Math.floor(room / 3))}${"a".repeat(room % 3)}${tail}`;
  const bytes = encoder.encode(text);
  if (bytes.byteLength !== totalBytes || text.length >= totalBytes) throw new Error("本文の大きさを作り損ねた");
  return bytes;
}

/** バイト列を、Content-Length を付けずに小分けで送る本文にする。 */
function streamOf(bytes: Uint8Array<ArrayBuffer>, chunkBytes = CHUNK_BYTES): ReadableStream<Uint8Array<ArrayBuffer>> {
  let offset = 0;
  return new ReadableStream({
    pull(controller) {
      if (offset >= bytes.byteLength) {
        controller.close();
        return;
      }
      controller.enqueue(bytes.slice(offset, offset + chunkBytes));
      offset += chunkBytes;
    },
  });
}

describe("https へのリダイレクト", () => {
  it("http でのアクセスは、同じパスの https へ 301 で送る", async () => {
    const response = await app.fetch(new Request("http://memories.example/api/auth/status?x=1"), env);
    expect(response.status).toBe(301);
    expect(response.headers.get("Location")).toBe("https://memories.example/api/auth/status?x=1");
  });

  it("https でのアクセスはそのまま処理する", async () => {
    const response = await app.fetch(new Request("https://memories.example/api/auth/status"), env);
    expect(response.status).toBe(200);
  });

  it.each(["http://localhost/api/auth/status", "http://127.0.0.1:8787/api/auth/status"])(
    "ローカル（%s）はリダイレクトしない",
    async (url) => {
      const response = await app.fetch(new Request(url), env);
      expect(response.status).toBe(200);
    },
  );
});

describe("API共通の応答", () => {
  it("未知の /api/* は、共通形式の 404 not_found を返す", async () => {
    const response = await new TestClient().get("/api/no-such-route");
    expect(response.status).toBe(404);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toEqual({ error: { code: "not_found", message: expect.any(String) } });
  });

  it("旧形式の閲覧API（slug をURLに載せる形）は存在しない", async () => {
    const owner = await setUpOwner();
    const { slug } = await getPage(owner);
    for (const path of [`/api/view/${slug}`, `/api/view/${slug}/content`]) {
      const response = await owner.get(path);
      expect(response.status).toBe(404);
    }
  });

  it("成功した応答にも、エラーの応答にも Cache-Control: no-store が付く", async () => {
    const client = new TestClient();
    const ok = await client.get("/api/auth/status");
    expect(ok.status).toBe(200);
    expect(ok.headers.get("Cache-Control")).toBe("no-store");

    const unauthorized = await client.get("/api/page");
    expect(unauthorized.status).toBe(401);
    expect(unauthorized.headers.get("Cache-Control")).toBe("no-store");

    const badOrigin = await client.post("/api/auth/logout", { origin: OTHER_ORIGIN });
    expect(badOrigin.status).toBe(403);
    expect(badOrigin.headers.get("Cache-Control")).toBe("no-store");
  });

  it("想定外の例外は 500 internal_error にし、内部の情報を応答に出さない", async () => {
    // 保存済みの文書が壊れている状況を作る
    await env.BUCKET.put(STORAGE_KEYS.owner, "{ 壊れている");

    const response = await new TestClient().get("/api/auth/status");
    expect(response.status).toBe(500);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    const text = await response.text();
    expect(JSON.parse(text)).toEqual({ error: { code: "internal_error", message: expect.any(String) } });
    expect(text).not.toContain(STORAGE_KEYS.owner);
    expect(text).not.toMatch(/stack|json-object|StoredDocumentError|壊れている/);
  });
});

describe("JSON本文の大きさの上限", () => {
  it("Content-Length のない本文は、上限ちょうど（524,288 バイト）までは受け付ける", async () => {
    const owner = await setUpOwner();
    await getPage(owner);

    const response = await owner.put("/api/page/published", {
      body: streamOf(publishedJsonOfBytes(JSON_LIMIT_BYTES)),
      headers: { "Content-Type": "application/json" },
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ published: true });
    expect((await getPage(owner)).published).toBe(true);
  });

  it("Content-Length のない本文が上限を1バイトでも超えると 413 too_large で、何も変わらない（文字数ではなくバイト数で数える）", async () => {
    const owner = await setUpOwner();
    await getPage(owner);
    const before = await snapshotBucket();

    const response = await owner.put("/api/page/published", {
      body: streamOf(publishedJsonOfBytes(JSON_LIMIT_BYTES + 1)),
      headers: { "Content-Type": "application/json" },
    });

    expect(response.status).toBe(413);
    expect(await response.json()).toEqual({ error: { code: "too_large", message: expect.any(String) } });
    expect(await snapshotBucket()).toEqual(before);
    expect((await getPage(owner)).published).toBe(false);
  });

  it("上限を超えた時点で読み取りを打ち切り、残りの本文を読まない", async () => {
    const TOTAL_BYTES = 16 * 1024 * 1024;
    let sentBytes = 0;
    const endless = new ReadableStream<Uint8Array<ArrayBuffer>>({
      pull(controller) {
        if (sentBytes >= TOTAL_BYTES) {
          controller.close();
          return;
        }
        controller.enqueue(new Uint8Array(CHUNK_BYTES).fill(0x20));
        sentBytes += CHUNK_BYTES;
      },
    });

    // 誰でも呼べるAPIで確かめる（認証の前に本文を読むため）
    const response = await new TestClient().post("/api/auth/login", {
      body: endless,
      headers: { "Content-Type": "application/json" },
    });

    expect(response.status).toBe(413);
    expect((await errorOf(response)).code).toBe("too_large");
    // 読むのは上限を超えるところまで（先読みの分を見込んでも上限の2倍以内）。16MB を読み切ってから判定していないこと
    expect(sentBytes).toBeGreaterThan(JSON_LIMIT_BYTES);
    expect(sentBytes).toBeLessThanOrEqual(2 * JSON_LIMIT_BYTES);
  });

  it("Content-Length が上限を超えていれば 413（上限ちょうどの申告は受け付ける）", async () => {
    const owner = await setUpOwner();
    await getPage(owner);

    const over = await owner.put("/api/page/published", {
      body: publishedJsonOfBytes(JSON_LIMIT_BYTES + 1),
      headers: { "Content-Type": "application/json", "Content-Length": String(JSON_LIMIT_BYTES + 1) },
    });
    expect(over.status).toBe(413);
    expect((await errorOf(over)).code).toBe("too_large");
    expect((await getPage(owner)).published).toBe(false);

    const exact = await owner.put("/api/page/published", {
      body: publishedJsonOfBytes(JSON_LIMIT_BYTES),
      headers: { "Content-Type": "application/json", "Content-Length": String(JSON_LIMIT_BYTES) },
    });
    expect(exact.status).toBe(200);
    expect((await getPage(owner)).published).toBe(true);
  });

  it("本文のない送信は 400 invalid_input", async () => {
    const response = await new TestClient().post("/api/auth/login");
    expect(response.status).toBe(400);
    expect((await errorOf(response)).code).toBe("invalid_input");
  });

  it("小分けに届いた本文は、多バイト文字が途中で分かれていても元どおりに読む", async () => {
    const owner = await setUpOwner();
    const { revision } = await getPage(owner);
    const content = sampleContent({ moments: [] });
    const body = new TextEncoder().encode(JSON.stringify({ baseRevision: revision, content }));

    const response = await owner.put("/api/page/content", {
      body: streamOf(body, 7),
      headers: { "Content-Type": "application/json" },
    });

    expect(response.status).toBe(200);
    expect((await getPage(owner)).content).toEqual(content);
  });
});

describe("Origin の検証", () => {
  it("別サイトからの POST は 403 bad_origin で、何も変わらない", async () => {
    const client = new TestClient();
    const response = await client.post("/api/auth/setup", {
      json: { salt: TEST_SALT, proof: TEST_PROOF },
      origin: OTHER_ORIGIN,
    });
    expect(response.status).toBe(403);
    expect((await errorOf(response)).code).toBe("bad_origin");
    expect(client.cookies.size).toBe(0);
    expect(await snapshotBucket()).toEqual([]);
  });

  it("Origin のない POST も 403 bad_origin", async () => {
    const client = new TestClient();
    const response = await client.post("/api/auth/setup", { json: { salt: TEST_SALT, proof: TEST_PROOF }, origin: null });
    expect(response.status).toBe(403);
    expect((await errorOf(response)).code).toBe("bad_origin");
    expect(await snapshotBucket()).toEqual([]);
  });

  it("スキームやポートだけが違う Origin も別サイトとして拒否する", async () => {
    const client = new TestClient();
    for (const origin of ["https://localhost", "http://localhost:8080", "null"]) {
      const response = await client.post("/api/auth/setup", { json: { salt: TEST_SALT, proof: TEST_PROOF }, origin });
      expect(response.status).toBe(403);
    }
    expect(await snapshotBucket()).toEqual([]);
  });

  it("編集者のCookieがあっても、別サイトからの PUT と DELETE は 403 で、何も変わらない", async () => {
    const owner = await setUpOwner();
    const page = await getPage(owner);
    const media = await uploadJpeg(owner);
    const before = await snapshotBucket();

    const put = await owner.put("/api/page/content", {
      json: { baseRevision: page.revision, content: sampleContent({ moments: [] }) },
      origin: OTHER_ORIGIN,
    });
    expect(put.status).toBe(403);
    expect((await errorOf(put)).code).toBe("bad_origin");

    const putWithoutOrigin = await owner.put("/api/page/published", { json: { published: true }, origin: null });
    expect(putWithoutOrigin.status).toBe(403);

    const remove = await owner.delete(`/api/media/${media.id}`, { origin: OTHER_ORIGIN });
    expect(remove.status).toBe(403);
    expect((await errorOf(remove)).code).toBe("bad_origin");

    expect(await snapshotBucket()).toEqual(before);
  });

  it("GET は Origin がなくても通る", async () => {
    const response = await new TestClient().get("/api/auth/status");
    expect(response.status).toBe(200);
  });
});

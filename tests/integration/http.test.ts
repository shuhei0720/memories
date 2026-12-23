import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import app from "../../src/worker/index";
import { TEST_PROOF, TEST_SALT } from "../support/api-credentials";
import { sampleContent } from "../support/sample-content";
import { errorOf, snapshotBucket, TestClient } from "./support/client";
import { getPage, setUpOwner, uploadJpeg } from "./support/scenario";
import { STORAGE_KEYS } from "./support/storage-keys";

const OTHER_ORIGIN = "https://other.example";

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

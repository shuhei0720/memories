import { describe, expect, it } from "vitest";
import { OTHER_PASSPHRASE, TEST_HINT } from "../support/api-credentials";
import { sampleContent } from "../support/sample-content";
import { sampleJpegBytes } from "../support/sample-media";
import { errorOf, snapshotBucket, TestClient, type SendOptions } from "./support/client";
import { getPage, preparePage, seedAnswer, uploadJpeg, viewerWithToken, type PreparedPage } from "./support/scenario";

/**
 * docs/rules/security.md: 編集者専用のルートは、編集者セッションがなければ必ず拒否する。
 * ルートを足したら、この表にも足すこと。
 */

type Scenario = PreparedPage & {
  viewer: TestClient;
  /** ページが参照していない（削除できる）メディア。 */
  spareMediaId: string;
  revision: number;
};

type OwnerOnlyRoute = {
  name: string;
  method: "GET" | "POST" | "PUT" | "DELETE";
  path: (scenario: Scenario) => string;
  options?: (scenario: Scenario) => SendOptions;
};

const jpeg = sampleJpegBytes();

const OWNER_ONLY_ROUTES: OwnerOnlyRoute[] = [
  { name: "GET /api/page", method: "GET", path: () => "/api/page" },
  {
    name: "PUT /api/page/content",
    method: "PUT",
    path: () => "/api/page/content",
    options: ({ revision }) => ({ json: { baseRevision: revision, content: sampleContent({ moments: [] }) } }),
  },
  {
    name: "PUT /api/page/access",
    method: "PUT",
    path: () => "/api/page/access",
    options: () => ({ json: { passphrase: OTHER_PASSPHRASE, hint: TEST_HINT } }),
  },
  {
    name: "PUT /api/page/published",
    method: "PUT",
    path: () => "/api/page/published",
    options: () => ({ json: { published: false } }),
  },
  { name: "POST /api/page/slug", method: "POST", path: () => "/api/page/slug" },
  {
    name: "POST /api/media",
    method: "POST",
    path: () => "/api/media?kind=image&width=100&height=100",
    options: () => ({ body: jpeg, headers: { "Content-Type": "image/jpeg", "Content-Length": String(jpeg.byteLength) } }),
  },
  { name: "DELETE /api/media/:id", method: "DELETE", path: ({ spareMediaId }) => `/api/media/${spareMediaId}` },
  { name: "GET /api/answer", method: "GET", path: () => "/api/answer" },
  { name: "DELETE /api/answer", method: "DELETE", path: () => "/api/answer" },
];

/** 公開中・合言葉つき・写真つき・回答済みのページと、有効な閲覧Cookieを持つ閲覧者を用意する。 */
async function arrange(): Promise<Scenario> {
  const page = await preparePage();
  const spare = await uploadJpeg(page.owner, sampleJpegBytes(300));
  const viewer = await viewerWithToken();
  await seedAnswer();
  const { revision } = await getPage(page.owner);
  return { ...page, viewer, spareMediaId: spare.id, revision };
}

const PRINCIPALS: { name: string; client: (scenario: Scenario) => TestClient }[] = [
  { name: "Cookie なし", client: () => new TestClient() },
  {
    name: "閲覧Cookieだけ",
    client: ({ viewer }) => {
      const client = new TestClient();
      client.cookies.set("mem_view", viewer.cookies.get("mem_view") ?? "");
      return client;
    },
  },
  {
    name: "閲覧トークンを編集者Cookieの名前で送る",
    client: ({ viewer }) => {
      const client = new TestClient();
      client.cookies.set("mem_owner", viewer.cookies.get("mem_view") ?? "");
      return client;
    },
  },
];

describe("編集者専用ルートの認可", () => {
  describe.each(OWNER_ONLY_ROUTES)("$name", (route) => {
    it.each(PRINCIPALS)("$name では 401 unauthorized で、状態は何も変わらず、中身も返らない", async (principal) => {
      const scenario = await arrange();
      const before = await snapshotBucket();

      const response = await principal
        .client(scenario)
        .send(route.method, route.path(scenario), route.options?.(scenario));

      expect(response.status).toBe(401);
      const text = await response.text();
      expect(JSON.parse(text)).toEqual({ error: { code: "unauthorized", message: expect.any(String) } });
      expect(text).not.toContain(scenario.slug);
      expect(text).not.toContain(scenario.content.recipientName);
      expect(text).not.toContain(scenario.mediaId);
      expect(await snapshotBucket()).toEqual(before);
    });

    it("同じリクエストでも、編集者セッションがあれば通る", async () => {
      const scenario = await arrange();
      const response = await scenario.owner.send(route.method, route.path(scenario), route.options?.(scenario));
      expect([200, 201, 204]).toContain(response.status);
    });
  });

  it("編集者トークンに1文字足したもの（署名が合わない）は 401", async () => {
    const scenario = await arrange();
    const client = new TestClient();
    client.cookies.set("mem_owner", `${scenario.owner.cookies.get("mem_owner") ?? ""}x`);
    const response = await client.get("/api/page");
    expect(response.status).toBe(401);
    expect((await errorOf(response)).code).toBe("unauthorized");
  });
});

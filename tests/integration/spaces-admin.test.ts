import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import type { InviteResponse, SpaceList } from "../../src/shared/spaces/spaces-api";
import { SPACE_LIMITS } from "../../src/shared/spaces/space-rules";
import { MAX_ATTEMPTS } from "../../src/worker/lib/rate-limit/attempt-window";
import { TEST_PROOF, WRONG_PROOF } from "../support/api-credentials";
import { cookieKey, errorOf, snapshotBucket, TestClient } from "./support/client";
import { adminOnlyRoutes } from "./support/owner-only-routes";
import { preparePage, preparePageFor, setUpOwner, viewerWithToken } from "./support/scenario";
import {
  inviteAndJoin,
  inviteMember,
  listSpaces,
  sendRemoval,
  sendRenew,
  storedSpace,
  storedSpaces,
} from "./support/spaces-scenario";
import { SPACES_REGISTRY_KEY, STORAGE_KEYS } from "./support/storage-keys";

/** 管理者だけが、招待の作成・一覧・作り直し・削除をできる（docs/rules/security.md）。 */

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

const login = (client: TestClient, proof: string) => client.post("/api/auth/login", { json: { proof } });

/** 保存先の全オブジェクト（再入力の試行回数の記録を除く）。再入力を通ったあとで拒否される経路の「何も変わらない」を確かめる。 */
const snapshotExceptConfirmAttempts = async () =>
  (await snapshotBucket()).filter((line) => !line.startsWith(STORAGE_KEYS.confirmAttempts));

/** 台帳に、招待中のスペースを count 件、直接置く（上限の確認用）。 */
async function seedSpaces(count: number): Promise<void> {
  const spaces = Array.from({ length: count }, (_, index) => ({
    id: `seed${String(index).padStart(12, "0")}`,
    label: `仮の人${index}`,
    createdAt: "2026-01-01T00:00:00.000Z",
    epoch: `epoch${String(index).padStart(11, "0")}`,
    inviteHash: "0".repeat(64),
    joinedAt: null,
    removing: false,
  }));
  await env.BUCKET.put(SPACES_REGISTRY_KEY, JSON.stringify({ schemaVersion: 1, spaces }));
}

describe("招待の作成と一覧", () => {
  it("招待を作ると、スペースのIDと招待コードが返り、一覧に「招待中」で出る", async () => {
    const admin = await setUpOwner();

    const response = await admin.post("/api/spaces", { json: { label: "テストの人" } });

    expect(response.status).toBe(201);
    const created = await response.json<InviteResponse>();
    expect(created.space).toEqual({
      id: expect.stringMatching(/^[a-z0-9]{16}$/),
      label: "テストの人",
      createdAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
      state: "invited",
    });
    expect(created.invite).toMatch(/^[a-z0-9]{22}$/);
    expect(await listSpaces(admin)).toEqual({ spaces: [created.space], limit: SPACE_LIMITS.spaces });
  });

  it("招待が無いときの一覧は空", async () => {
    const admin = await setUpOwner();
    expect(await listSpaces(admin)).toEqual({ spaces: [], limit: SPACE_LIMITS.spaces });
  });

  it("応答には、招待コードのハッシュも認証の世代も含まれない", async () => {
    const admin = await setUpOwner();
    const response = await admin.post("/api/spaces", { json: { label: "テストの人" } });
    const created = await response.json<InviteResponse>();
    const stored = await storedSpace(created.space.id);

    const listText = await (await admin.get("/api/spaces")).text();
    for (const text of [JSON.stringify(created), listText]) {
      expect(text).not.toContain(stored.epoch);
      expect(text).not.toContain(stored.inviteHash ?? "ハッシュが保存されていない");
    }
    expect(Object.keys(created.space).sort()).toEqual(["createdAt", "id", "label", "state"]);
    expect(Object.keys((JSON.parse(listText) as SpaceList).spaces[0] ?? {}).sort()).toEqual([
      "createdAt",
      "id",
      "label",
      "state",
    ]);
  });

  it("保存先には招待コードのハッシュだけが残り、原文はどこにも無い", async () => {
    const admin = await setUpOwner();
    const invited = await inviteMember(admin);

    expect((await storedSpace(invited.id)).inviteHash).toBe(await sha256Hex(invited.invite));
    for (const object of (await env.BUCKET.list()).objects) {
      expect(await (await env.BUCKET.get(object.key))?.text()).not.toContain(invited.invite);
    }
  });

  it("招待ごとに、別のスペース・別の招待コードになる（名前が同じでも）", async () => {
    const admin = await setUpOwner();
    const first = await inviteMember(admin, "同じ名前");
    const second = await inviteMember(admin, "同じ名前");

    expect(second.id).not.toBe(first.id);
    expect(second.invite).not.toBe(first.invite);
    expect((await listSpaces(admin)).spaces.map((space) => space.id)).toEqual([first.id, second.id]);
  });

  it.each([
    ["1字", "あ", "あ"],
    ["上限ちょうど（30字）", "あ".repeat(SPACE_LIMITS.label), "あ".repeat(SPACE_LIMITS.label)],
    ["前後に空白（除いて保存する）", "  テストの人  ", "テストの人"],
    ["絵文字の合成（ゼロ幅の接合子）を含む", "👨‍👩‍👧さん", "👨‍👩‍👧さん"],
  ])("名前が %s なら作れる", async (_name, label, saved) => {
    const admin = await setUpOwner();
    const response = await admin.post("/api/spaces", { json: { label } });
    expect(response.status).toBe(201);
    expect((await response.json<InviteResponse>()).space.label).toBe(saved);
  });

  it.each([
    ["空", { label: "" }],
    ["空白だけ", { label: "   " }],
    ["上限より1字多い（31字）", { label: "あ".repeat(SPACE_LIMITS.label + 1) }],
    ["途中に改行", { label: "テスト\nの人" }],
    ["NUL を含む", { label: "テスト\u0000の人" }],
    ["見えない文字だけ（ゼロ幅空白）", { label: "\u200b\u200b" }],
    ["見えない文字と空白だけ", { label: "\u200b \u2060" }],
    ["文字列でない", { label: 123 }],
    ["label が無い", {}],
  ])("名前が %s なら 400 で、何も作られない", async (_name, json) => {
    const admin = await setUpOwner();
    const before = await snapshotBucket();

    const response = await admin.post("/api/spaces", { json });

    expect(response.status).toBe(400);
    expect((await errorOf(response)).code).toBe("invalid_input");
    expect(await snapshotBucket()).toEqual(before);
  });

  it("上限の人数までは作れて、1人でも超えると 409 spaces_full", async () => {
    const admin = await setUpOwner();
    await seedSpaces(SPACE_LIMITS.spaces - 1);

    expect((await admin.post("/api/spaces", { json: { label: "30人目" } })).status).toBe(201);

    const before = await snapshotBucket();
    const response = await admin.post("/api/spaces", { json: { label: "31人目" } });
    expect(response.status).toBe(409);
    expect((await errorOf(response)).code).toBe("spaces_full");
    expect(await snapshotBucket()).toEqual(before);
    expect(await storedSpaces()).toHaveLength(SPACE_LIMITS.spaces);
  });
});

describe("管理者専用のAPIの認可", () => {
  type Scenario = { admin: TestClient; viewer: TestClient; member: TestClient; memberBase: string; spaceId: string };

  /** 管理者（公開中のページあり）・その閲覧者・初期設定の済んだメンバー1人を用意する。 */
  async function arrange(): Promise<Scenario> {
    const page = await preparePage();
    const viewer = await viewerWithToken();
    const joined = await inviteAndJoin(page.owner, "テストの人");
    return { admin: page.owner, viewer, member: joined.member, memberBase: joined.base, spaceId: joined.id };
  }

  const PRINCIPALS: { name: string; client: (scenario: Scenario) => TestClient }[] = [
    { name: "Cookie なし", client: () => new TestClient() },
    {
      name: "閲覧トークンを編集者Cookieの名前で送る",
      client: ({ viewer }) => {
        const client = new TestClient();
        client.cookies.set("mem_owner", viewer.cookies.get("mem_view") ?? "");
        return client;
      },
    },
    {
      name: "メンバーの編集者トークンを、管理者の編集者Cookieの名前で送る",
      client: ({ member, memberBase }) => {
        const client = new TestClient();
        client.cookies.set("mem_owner", member.cookies.get(cookieKey("mem_s_owner", memberBase)) ?? "");
        return client;
      },
    },
  ];

  // spaceId は実行時に決まるので、表は名前だけ先に作り、リクエストは実行時に組み立てる
  const ROUTE_NAMES = adminOnlyRoutes("0".repeat(16)).map((route) => route.name);

  describe.each(ROUTE_NAMES)("%s", (routeName) => {
    const routeOf = (spaceId: string) => {
      const route = adminOnlyRoutes(spaceId).find((candidate) => candidate.name === routeName);
      if (route === undefined) throw new Error("表に無いルート");
      return route;
    };
    const target = { spareMediaId: "", revision: 0 };

    it.each(PRINCIPALS)("$name では 401 unauthorized で、状態は何も変わらず、中身も返らない", async (principal) => {
      const scenario = await arrange();
      const route = routeOf(scenario.spaceId);
      const before = await snapshotBucket();

      const response = await principal.client(scenario).send(route.method, route.path(target), route.options?.(target));

      expect(response.status).toBe(401);
      const text = await response.text();
      expect(JSON.parse(text)).toEqual({ error: { code: "unauthorized", message: expect.any(String) } });
      expect(text).not.toContain("テストの人");
      expect(text).not.toContain(scenario.spaceId);
      expect(await snapshotBucket()).toEqual(before);
    });

    it("同じリクエストでも、管理者の編集者セッションがあれば通る", async () => {
      const scenario = await arrange();
      const route = routeOf(scenario.spaceId);
      const response = await scenario.admin.send(route.method, route.path(target), route.options?.(target));
      expect([200, 201, 204]).toContain(response.status);
    });

    it("メンバーのスペースの側には、このAPIは無い（メンバーの編集者セッションでも、管理者のセッションでも 404）", async () => {
      const scenario = await arrange();
      const route = routeOf(scenario.spaceId);
      const before = await snapshotBucket();

      for (const client of [scenario.member, scenario.admin.at(scenario.memberBase)]) {
        const response = await client.send(route.method, route.path(target), route.options?.(target));
        expect(response.status).toBe(404);
        expect((await errorOf(response)).code).toBe("not_found");
      }
      expect(await snapshotBucket()).toEqual(before);
    });
  });

  it("別オリジンからの POST は 403 bad_origin で、何も作られない", async () => {
    const admin = await setUpOwner();
    const before = await snapshotBucket();

    const response = await admin.post("/api/spaces", { json: { label: "テストの人" }, origin: "https://evil.example" });

    expect(response.status).toBe(403);
    expect((await errorOf(response)).code).toBe("bad_origin");
    expect(await snapshotBucket()).toEqual(before);
  });

  it.each([
    ["作り直し", "invite"],
    ["削除", "removal"],
  ])("別オリジンからの %s は 403 bad_origin で、何も変わらない（再入力の試行回数にも数えない）", async (_name, action) => {
    const admin = await setUpOwner();
    const joined = await inviteAndJoin(admin);
    const before = await snapshotBucket();

    const response = await admin.post(`/api/spaces/${joined.id}/${action}`, {
      json: { proof: TEST_PROOF },
      origin: "https://evil.example",
    });

    expect(response.status).toBe(403);
    expect((await errorOf(response)).code).toBe("bad_origin");
    expect(await snapshotBucket()).toEqual(before);
    expect((await joined.member.get("/api/page")).status).toBe(200);
  });

  it("管理者用のAPIの応答はキャッシュさせない", async () => {
    const admin = await setUpOwner();
    expect((await admin.get("/api/spaces")).headers.get("Cache-Control")).toBe("no-store");
  });
});

describe("パスワードの再入力（招待リンクの作り直し・削除）", () => {
  const OPERATIONS = [
    { name: "作り直し", send: sendRenew },
    { name: "削除", send: sendRemoval },
  ];

  describe.each(OPERATIONS)("$name", ({ send }) => {
    it("導出値を付けないと 400 で、何も変わらない", async () => {
      const admin = await setUpOwner();
      const invited = await inviteMember(admin);
      const before = await snapshotBucket();

      const response = await send(admin, invited.id, null);

      expect(response.status).toBe(400);
      expect((await errorOf(response)).code).toBe("invalid_input");
      expect(await snapshotBucket()).toEqual(before);
    });

    it("違うパスワードの導出値では 401 invalid_credentials で、スペースも台帳も変わらない", async () => {
      const admin = await setUpOwner();
      const joined = await inviteAndJoin(admin);
      const before = await snapshotExceptConfirmAttempts();

      const response = await send(admin, joined.id, WRONG_PROOF);

      expect(response.status).toBe(401);
      expect(await errorOf(response)).toMatchObject({ code: "invalid_credentials", remainingAttempts: MAX_ATTEMPTS - 1 });
      expect(await snapshotExceptConfirmAttempts()).toEqual(before);
      expect((await joined.member.get("/api/page")).status).toBe(200);
    });

    it("違う導出値を上限まで重ねると、正しい導出値でも 429。ログインの試行回数とは別に数える（その間もログインはできる）", async () => {
      const admin = await setUpOwner();
      const invited = await inviteMember(admin);
      for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
        expect((await send(admin, invited.id, WRONG_PROOF)).status).toBe(401);
      }

      const response = await send(admin, invited.id, TEST_PROOF);

      expect(response.status).toBe(429);
      expect((await errorOf(response)).code).toBe("too_many_attempts");
      expect((await storedSpaces()).map((space) => space.id)).toEqual([invited.id]);
      expect((await storedSpace(invited.id)).removing).toBe(false);
      expect((await login(new TestClient(), TEST_PROOF)).status).toBe(200);
    });

    it("誰でも送れるログインの失敗を上限まで重ねられても、管理者の操作は止まらない", async () => {
      const admin = await setUpOwner();
      const invited = await inviteMember(admin);
      const stranger = new TestClient();
      for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
        expect((await login(stranger, WRONG_PROOF)).status).toBe(401);
      }
      expect((await login(stranger, TEST_PROOF)).status).toBe(429);

      const response = await send(admin, invited.id, TEST_PROOF);

      expect([200, 204]).toContain(response.status);
    });
  });
});

describe("細工したIDでの作り直し・削除", () => {
  /** 管理者（公開中のページあり）と、ページを持つメンバー1人。 */
  async function arrange() {
    const page = await preparePage();
    const joined = await inviteAndJoin(page.owner);
    await preparePageFor(joined.member);
    return { admin: page.owner, ...joined };
  }

  // パスの :id の位置に、そのまま入れる文字列（<ID> は、実在するメンバーのスペースのIDに置き換える）
  const CRAFTED_IDS = [
    ["親をさす ..", ".."],
    ["符号化した ..", "%2e%2e"],
    ["実在のIDの下の ..（符号化したスラッシュ）", "<ID>%2F.."],
    ["実在のIDの下のキー（符号化したスラッシュ）", "<ID>%2Fc"],
    ["符号化したスラッシュだけ", "%2F"],
    ["実在のIDの前に空白", "%20<ID>"],
    ["実在のIDの後ろに改行", "<ID>%0A"],
    ["実在のIDの後ろに NUL", "<ID>%00"],
    ["実在のIDの後ろに1字", "<ID>x"],
    ["実在のIDの後ろにピリオド", "<ID>."],
    ["実在のIDの大文字", "<ID:UPPER>"],
    ["ワイルドカード", "*"],
    ["管理者の保存先の名前", "admin"],
  ] as const;

  describe.each([
    ["作り直し", "invite"],
    ["削除", "removal"],
  ])("%s", (_name, action) => {
    it.each(CRAFTED_IDS)("%s は 404 で、どのスペースの保存物も変わらない", async (_case, template) => {
      const { admin, id, member } = await arrange();
      const crafted = template.replace("<ID:UPPER>", id.toUpperCase()).replace("<ID>", id);
      const before = await snapshotExceptConfirmAttempts();

      const response = await admin.post(`/api/spaces/${crafted}/${action}`, { json: { proof: TEST_PROOF } });

      expect(response.status).toBe(404);
      expect(await snapshotExceptConfirmAttempts()).toEqual(before);
      expect((await storedSpace(id)).removing).toBe(false);
      expect((await member.get("/api/page")).status).toBe(200);
      expect((await admin.get("/api/page")).status).toBe(200);
    });
  });
});

import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import type { AuthStatus } from "../../src/shared/auth/auth-api";
import { KDF_ITERATIONS } from "../../src/shared/auth/password";
import {
  MEMBER_PROOF,
  MEMBER_SALT,
  SECOND_MEMBER_PROOF,
  SECOND_MEMBER_SALT,
  TEST_PROOF,
  WRONG_PROOF,
} from "../support/api-credentials";
import { setUpOwner as createOwnerIn } from "../../src/worker/features/auth/auth.service";
import { authStoreOf } from "../../src/worker/features/spaces/spaces.repository";
import { joinSpace } from "../../src/worker/features/spaces/spaces.service";
import { cookieKey, errorOf, setCookieLine, snapshotBucket, TestClient } from "./support/client";
import { getPage, setUpOwner } from "./support/scenario";
import {
  inviteAndJoin,
  inviteMember,
  joinMember,
  keysUnder,
  listSpaces,
  memberBase,
  sendJoin,
  storedSpace,
} from "./support/spaces-scenario";
import { memberAuthKeys, spacePrefix, SPACES_REGISTRY_KEY, STORAGE_KEYS } from "./support/storage-keys";

/** メンバーの初期設定（招待コード）と、メンバーのスペースの入口。 */

async function statusOf(client: TestClient): Promise<AuthStatus> {
  const response = await client.get("/api/auth/status");
  expect(response.status).toBe(200);
  return response.json<AuthStatus>();
}

const login = (client: TestClient, proof: string) => client.post("/api/auth/login", { json: { proof } });

describe("メンバーの初期設定", () => {
  it("招待中のスペースは、未設定として見える", async () => {
    const invited = await inviteMember(await setUpOwner());
    expect(await statusOf(new TestClient(invited.base))).toEqual({ setupDone: false, authenticated: false, kdf: null });
  });

  it("正しい招待コードで 201。編集者Cookieは、そのスペースの Path にだけ付く", async () => {
    const invited = await inviteMember(await setUpOwner());
    const member = new TestClient(invited.base);

    const response = await sendJoin(member, invited.invite);

    expect(response.status).toBe(201);
    const cookie = setCookieLine(response, "mem_s_owner") ?? "";
    expect(cookie).toMatch(/^mem_s_owner=[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+;/);
    for (const attribute of ["HttpOnly", "Secure", "SameSite=Lax", `Path=${invited.base}`, `Max-Age=${30 * 24 * 60 * 60}`]) {
      expect(cookie.split("; ")).toContain(attribute);
    }
    // 管理者のスペースの Cookie は出さない
    expect(setCookieLine(response, "mem_owner")).toBeUndefined();
    expect(await statusOf(member)).toEqual({
      setupDone: true,
      authenticated: true,
      kdf: { salt: MEMBER_SALT, iterations: KDF_ITERATIONS },
    });
    expect((await member.get("/api/page")).status).toBe(200);
  });

  it("初期設定が済むと、一覧が「利用中」になり、招待コードのハッシュは消える", async () => {
    const admin = await setUpOwner();
    const invited = await inviteMember(admin);
    await joinMember(invited);

    expect((await listSpaces(admin)).spaces).toEqual([expect.objectContaining({ id: invited.id, state: "active" })]);
    const stored = await storedSpace(invited.id);
    expect(stored.inviteHash).toBeNull();
    expect(stored.joinedAt).toEqual(expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/));
  });

  it("認証情報は、そのスペースの いまの世代 の下に作られ、管理者の認証情報は変わらない", async () => {
    const admin = await setUpOwner();
    const rootOwner = await env.BUCKET.head(STORAGE_KEYS.owner);
    const invited = await inviteMember(admin);
    const { epoch } = await storedSpace(invited.id);

    await joinMember(invited);

    expect(await keysUnder(spacePrefix(invited.id))).toEqual([memberAuthKeys(invited.id, epoch).owner]);
    expect((await env.BUCKET.head(STORAGE_KEYS.owner))?.etag).toBe(rootOwner?.etag);
  });

  it("招待コードを付けないと 400 で、認証情報は作られない（招待コードの要らない初期設定の入口は無い）", async () => {
    const invited = await inviteMember(await setUpOwner());
    const before = await snapshotBucket();
    const client = new TestClient(invited.base);

    const response = await sendJoin(client, null);

    expect(response.status).toBe(400);
    expect((await errorOf(response)).code).toBe("invalid_input");
    expect(client.cookies.size).toBe(0);
    expect(await snapshotBucket()).toEqual(before);
  });

  it.each([
    ["別の値（形式は正しい）", () => "z".repeat(22)],
    ["1字短い（21字）", (invite: string) => invite.slice(1)],
    ["1字長い（23字）", (invite: string) => `${invite}a`],
    ["大文字にしたもの", (invite: string) => invite.toUpperCase()],
    ["前後に空白を付けたもの", (invite: string) => ` ${invite} `],
  ])("招待コードが %s だと 403 invalid_invite で、認証情報は作られない", async (_name, alter) => {
    const invited = await inviteMember(await setUpOwner());
    const before = await snapshotBucket();
    const client = new TestClient(invited.base);

    const response = await sendJoin(client, alter(invited.invite));

    expect(response.status).toBe(403);
    expect((await errorOf(response)).code).toBe("invalid_invite");
    expect(client.cookies.size).toBe(0);
    expect(await snapshotBucket()).toEqual(before);
  });

  it("同じ招待コードの2回目は 403（1回しか使えない）。先に決めた人のパスワードとセッションは変わらない", async () => {
    const invited = await inviteMember(await setUpOwner());
    const member = await joinMember(invited);
    const before = await snapshotBucket();
    const second = new TestClient(invited.base);

    const response = await sendJoin(second, invited.invite, SECOND_MEMBER_PROOF, SECOND_MEMBER_SALT);

    expect(response.status).toBe(403);
    expect((await errorOf(response)).code).toBe("invalid_invite");
    expect(second.cookies.size).toBe(0);
    expect(await snapshotBucket()).toEqual(before);
    expect((await member.get("/api/page")).status).toBe(200);
    expect((await login(new TestClient(invited.base), SECOND_MEMBER_PROOF)).status).toBe(401);
  });

  it("同じ招待コードで同時に2つ届いても、成功は1つだけで、成功した側のパスワードが残る", async () => {
    const admin = await setUpOwner();
    const invited = await inviteMember(admin);
    const attempts = [
      { client: new TestClient(invited.base), proof: MEMBER_PROOF, salt: MEMBER_SALT },
      { client: new TestClient(invited.base), proof: SECOND_MEMBER_PROOF, salt: SECOND_MEMBER_SALT },
    ];

    const responses = await Promise.all(
      attempts.map((attempt) => sendJoin(attempt.client, invited.invite, attempt.proof, attempt.salt)),
    );

    // 負けた側は、作成に負けた（409）か、招待が使用済みになったあとに照合した（403）かのどちらか
    const statuses = responses.map((response) => response.status);
    const winner = attempts[statuses.indexOf(201)];
    const loser = attempts[statuses.findIndex((status) => status !== 201)];
    if (winner === undefined || loser === undefined) throw new Error("成功と失敗が1つずつになっていない");
    expect(statuses.filter((status) => status === 201)).toHaveLength(1);
    expect([403, 409]).toContain(statuses.find((status) => status !== 201));

    expect((await winner.client.get("/api/page")).status).toBe(200);
    expect(loser.client.cookies.size).toBe(0);
    expect((await login(new TestClient(invited.base), winner.proof)).status).toBe(200);
    expect((await login(new TestClient(invited.base), loser.proof)).status).toBe(401);
    expect((await listSpaces(admin)).spaces[0]?.state).toBe("active");
  });

  it("別のスペースの招待コードは使えない", async () => {
    const admin = await setUpOwner();
    const first = await inviteMember(admin, "1人目");
    const second = await inviteMember(admin, "2人目");
    const before = await snapshotBucket();

    const response = await sendJoin(new TestClient(second.base), first.invite);

    expect(response.status).toBe(403);
    expect((await errorOf(response)).code).toBe("invalid_invite");
    expect(await snapshotBucket()).toEqual(before);
  });

  it("管理者のスペースの初期設定は今のまま（招待コードは要らず、付けても無視される）", async () => {
    const client = new TestClient();
    const response = await client.post("/api/auth/setup", {
      json: { salt: MEMBER_SALT, proof: TEST_PROOF, invite: "z".repeat(22) },
    });

    expect(response.status).toBe(201);
    expect(setCookieLine(response, "mem_owner")).toBeDefined();
    expect(await keysUnder("")).toEqual([STORAGE_KEYS.owner]);
  });

  it("別オリジンからの初期設定は 403 で、認証情報は作られない", async () => {
    const invited = await inviteMember(await setUpOwner());
    const before = await snapshotBucket();

    const response = await new TestClient(invited.base).post("/api/auth/setup", {
      json: { salt: MEMBER_SALT, proof: MEMBER_PROOF, invite: invited.invite },
      origin: "https://evil.example",
    });

    expect(response.status).toBe(403);
    expect((await errorOf(response)).code).toBe("bad_origin");
    expect(await snapshotBucket()).toEqual(before);
  });
});

describe("途中で止まった初期設定（認証情報は作られたが、台帳は「招待中」のまま）", () => {
  /** 初期設定が、認証情報を作ったあと・台帳を書く前に止まった状態を作る。 */
  async function arrangeHalfJoined() {
    const admin = await setUpOwner();
    const invited = await inviteMember(admin);
    const { epoch } = await storedSpace(invited.id);
    await createOwnerIn(authStoreOf(env.BUCKET, invited.id, epoch), { salt: MEMBER_SALT, proof: MEMBER_PROOF }, new Date());
    expect((await listSpaces(admin)).spaces[0]?.state).toBe("invited");
    return { admin, invited };
  }

  it("同じ招待コードをもう一度送ると 409 already_set_up で、台帳は「利用中」にそろい、招待コードは使用済みになる", async () => {
    const { admin, invited } = await arrangeHalfJoined();
    const client = new TestClient(invited.base);

    const response = await sendJoin(client, invited.invite);

    expect(response.status).toBe(409);
    expect((await errorOf(response)).code).toBe("already_set_up");
    expect(client.cookies.size).toBe(0);
    expect((await listSpaces(admin)).spaces[0]?.state).toBe("active");
    const stored = await storedSpace(invited.id);
    expect(stored.inviteHash).toBeNull();
    expect(stored.joinedAt).not.toBeNull();
    // 先に決まっていたパスワードでログインできる
    expect((await login(client, MEMBER_PROOF)).status).toBe(200);
  });

  it("初期設定の処理そのものが、台帳を「利用中」にそろえてから 409 を伝える（あとの後始末に頼らない）", async () => {
    const { invited } = await arrangeHalfJoined();
    const request = { salt: SECOND_MEMBER_SALT, proof: SECOND_MEMBER_PROOF, invite: invited.invite };
    const failures: unknown[] = [];

    await expect(
      joinSpace(env.BUCKET, invited.id, request, new Date("2026-02-03T04:05:06.000Z"), (cause) => failures.push(cause)),
    ).rejects.toMatchObject({ status: 409, code: "already_set_up" });

    const stored = await storedSpace(invited.id);
    expect(stored.inviteHash).toBeNull();
    expect(stored.joinedAt).toBe("2026-02-03T04:05:06.000Z");
    expect(failures).toEqual([]);
  });

  it("招待コードを送り直さなくても、その人がログインすれば、台帳は「利用中」にそろう（管理者が「まだ使われていない」と見まちがえない）", async () => {
    const { admin, invited } = await arrangeHalfJoined();

    expect((await login(new TestClient(invited.base), MEMBER_PROOF)).status).toBe(200);

    expect((await listSpaces(admin)).spaces[0]?.state).toBe("active");
    const stored = await storedSpace(invited.id);
    expect(stored.inviteHash).toBeNull();
    expect(stored.joinedAt).not.toBeNull();
    // 招待コードは、もう使えない（別の人がパスワードを決め直せない）
    const late = await sendJoin(new TestClient(invited.base), invited.invite, SECOND_MEMBER_PROOF, SECOND_MEMBER_SALT);
    expect(late.status).toBe(403);
    expect((await login(new TestClient(invited.base), MEMBER_PROOF)).status).toBe(200);
  });

  it("まだ誰もパスワードを決めていない招待は、何度開いても「招待中」のままで、台帳は書き換わらない", async () => {
    const admin = await setUpOwner();
    const invited = await inviteMember(admin);
    const before = await env.BUCKET.head(SPACES_REGISTRY_KEY);

    for (let turn = 0; turn < 2; turn += 1) {
      expect((await statusOf(new TestClient(invited.base))).setupDone).toBe(false);
    }

    expect((await env.BUCKET.head(SPACES_REGISTRY_KEY))?.etag).toBe(before?.etag);
    expect((await listSpaces(admin)).spaces[0]?.state).toBe("invited");
    // 招待コードは、そのまま使える
    await joinMember(invited);
  });
});

describe("メンバーのログイン・ログアウト", () => {
  it("決めたパスワードの導出値でログインでき、Cookie はそのスペースの Path に付く", async () => {
    const joined = await inviteAndJoin(await setUpOwner());
    const client = new TestClient(joined.base);

    const response = await login(client, MEMBER_PROOF);

    expect(response.status).toBe(200);
    expect((setCookieLine(response, "mem_s_owner") ?? "").split("; ")).toContain(`Path=${joined.base}`);
    expect((await client.get("/api/page")).status).toBe(200);
  });

  it("違う導出値・管理者の導出値ではログインできない", async () => {
    const joined = await inviteAndJoin(await setUpOwner());

    for (const proof of [WRONG_PROOF, TEST_PROOF]) {
      const client = new TestClient(joined.base);
      const response = await login(client, proof);
      expect(response.status).toBe(401);
      expect((await errorOf(response)).code).toBe("invalid_credentials");
      expect(client.cookies.size).toBe(0);
    }
  });

  it("メンバーの導出値では、管理者のスペースにログインできない", async () => {
    await inviteAndJoin(await setUpOwner());
    const response = await login(new TestClient(), MEMBER_PROOF);
    expect(response.status).toBe(401);
  });

  it("ログインの失敗は、スペースごとに数える（メンバーのスペースでの失敗は、管理者のログインを止めない）", async () => {
    const joined = await inviteAndJoin(await setUpOwner());
    const { epoch } = await storedSpace(joined.id);

    expect((await login(new TestClient(joined.base), WRONG_PROOF)).status).toBe(401);

    expect(await env.BUCKET.head(memberAuthKeys(joined.id, epoch).loginAttempts)).not.toBeNull();
    expect(await env.BUCKET.head(STORAGE_KEYS.loginAttempts)).toBeNull();
  });

  it("ログアウトは、そのスペースの編集者Cookieだけを消す", async () => {
    const admin = await setUpOwner();
    const joined = await inviteAndJoin(admin);
    const browser = admin.at(joined.base);
    expect((await login(browser, MEMBER_PROOF)).status).toBe(200);

    const response = await browser.post("/api/auth/logout");

    expect(response.status).toBe(204);
    const cleared = (setCookieLine(response, "mem_s_owner") ?? "").split("; ");
    expect(cleared).toContain("Max-Age=0");
    expect(cleared).toContain(`Path=${joined.base}`);
    expect(browser.cookies.has(cookieKey("mem_s_owner", joined.base))).toBe(false);
    // 同じブラウザの、管理者のスペースのログインは残る
    expect((await admin.get("/api/page")).status).toBe(200);
    expect((await browser.get("/api/page")).status).toBe(401);
  });
});

describe("無いスペース", () => {
  const UNKNOWN_IDS: [string, string][] = [
    ["形式は正しいが、台帳に無いID", "abcdefghij012345"],
    ["15字のID", "abcdefghij01234"],
    ["17字のID", "abcdefghij0123456"],
    ["大文字の入ったID", "Abcdefghij012345"],
    ["記号の入ったID", "abcdefghij01234."],
  ];

  it.each(UNKNOWN_IDS)("%s では、どの入口も 404 not_found で、何も作られない", async (_name, id) => {
    const admin = await setUpOwner();
    await inviteAndJoin(admin);
    const before = await snapshotBucket();
    const client = new TestClient(memberBase(id));

    const responses = [
      await client.get("/api/auth/status"),
      await sendJoin(client, "z".repeat(22)),
      await login(client, MEMBER_PROOF),
      await client.post("/api/auth/logout"),
      await client.get("/api/page"),
      await client.post("/api/view/open", { json: { slug: "a".repeat(22) } }),
      await client.post("/api/view/unlock", { json: { slug: "a".repeat(22), passphrase: "aikotoba" } }),
      await client.get("/api/view/content"),
      await client.get("/media/abcdefghij0123456789"),
    ];

    for (const response of responses) {
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ error: { code: "not_found", message: expect.any(String) } });
    }
    expect(client.cookies.size).toBe(0);
    expect(await snapshotBucket()).toEqual(before);
  });

  it("管理者の編集者セッションを持っていても、無いスペースは 404", async () => {
    const admin = await setUpOwner();
    const response = await admin.at(memberBase("abcdefghij012345")).get("/api/page");
    expect(response.status).toBe(404);
  });

  it("メンバーのスペースのAPIの応答は、成功でもエラーでもキャッシュさせない", async () => {
    const joined = await inviteAndJoin(await setUpOwner());
    const responses = [
      await joined.member.get("/api/auth/status"),
      await getPageResponse(joined.member),
      await new TestClient(joined.base).get("/api/page"),
      await new TestClient(memberBase("abcdefghij012345")).get("/api/auth/status"),
    ];
    expect(responses.map((response) => response.status)).toEqual([200, 200, 401, 404]);
    for (const response of responses) expect(response.headers.get("Cache-Control")).toBe("no-store");
  });

  it("別オリジンからの、メンバーのスペースへの POST / PUT / DELETE は 403 で、何も変わらない", async () => {
    const joined = await inviteAndJoin(await setUpOwner());
    const { revision, content } = await getPage(joined.member);
    const before = await snapshotBucket();
    const origin = "https://evil.example";

    const responses = [
      await joined.member.post("/api/auth/logout", { origin }),
      await joined.member.put("/api/page/content", { json: { baseRevision: revision, content }, origin }),
      await joined.member.put("/api/page/published", { json: { published: true }, origin }),
      await joined.member.delete("/api/answer", { origin }),
    ];

    for (const response of responses) {
      expect(response.status).toBe(403);
      expect((await errorOf(response)).code).toBe("bad_origin");
    }
    expect(await snapshotBucket()).toEqual(before);
    expect((await joined.member.get("/api/page")).status).toBe(200);
  });
});

function getPageResponse(client: TestClient): Promise<Response> {
  return client.get("/api/page");
}

import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import type { AuthStatus } from "../../src/shared/auth/auth-api";
import { KDF_ITERATIONS } from "../../src/shared/auth/password";
import { encodeBase64Url } from "../../src/shared/encoding/base64url";
import { OTHER_PROOF, OTHER_SALT, TEST_PROOF, TEST_SALT, WRONG_PROOF } from "../support/api-credentials";
import { errorOf, setCookieLine, snapshotBucket, TestClient, withTamperedSignature } from "./support/client";
import { setUpOwner } from "./support/scenario";
import { STORAGE_KEYS } from "./support/storage-keys";

async function statusOf(client: TestClient): Promise<AuthStatus> {
  const response = await client.get("/api/auth/status");
  expect(response.status).toBe(200);
  return response.json<AuthStatus>();
}

function login(client: TestClient, proof: string): Promise<Response> {
  return client.post("/api/auth/login", { json: { proof } });
}

describe("初期設定", () => {
  it("未設定のときの status は、setupDone:false・authenticated:false・kdf なし", async () => {
    expect(await statusOf(new TestClient())).toEqual({ setupDone: false, authenticated: false, kdf: null });
  });

  it("setup に成功すると編集者Cookieが付き、status が authenticated:true になる", async () => {
    const client = new TestClient();
    const response = await client.post("/api/auth/setup", { json: { salt: TEST_SALT, proof: TEST_PROOF } });

    expect(response.status).toBe(201);
    const cookie = setCookieLine(response, "mem_owner") ?? "";
    expect(cookie).toMatch(/^mem_owner=[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+;/);
    for (const attribute of ["HttpOnly", "Secure", "SameSite=Lax", "Path=/", `Max-Age=${30 * 24 * 60 * 60}`]) {
      expect(cookie.split("; ")).toContain(attribute);
    }
    expect(await statusOf(client)).toEqual({
      setupDone: true,
      authenticated: true,
      kdf: { salt: TEST_SALT, iterations: KDF_ITERATIONS },
    });
  });

  it("Cookie を持たない別のブラウザから見ると、設定済みだが未認証で、鍵導出の条件だけが分かる", async () => {
    await setUpOwner();
    expect(await statusOf(new TestClient())).toEqual({
      setupDone: true,
      authenticated: false,
      kdf: { salt: TEST_SALT, iterations: KDF_ITERATIONS },
    });
  });

  it("保存される認証情報に、送られた導出値そのものは含まれない", async () => {
    await setUpOwner();
    const stored = await (await env.BUCKET.get(STORAGE_KEYS.owner))?.text();
    expect(stored).toContain('"schemaVersion":1');
    expect(stored).not.toContain(TEST_PROOF);
  });

  it.each([
    ["proof が短い", { salt: TEST_SALT, proof: TEST_PROOF.slice(0, 42) }],
    ["proof に使えない文字がある", { salt: TEST_SALT, proof: `${TEST_PROOF.slice(0, 42)}+` }],
    ["salt が短い", { salt: "short", proof: TEST_PROOF }],
    ["proof がない", { salt: TEST_SALT }],
  ])("入力が不正（%s）なら 400 invalid_input で、未設定のまま", async (_label, body) => {
    const client = new TestClient();
    const response = await client.post("/api/auth/setup", { json: body });
    expect(response.status).toBe(400);
    expect((await errorOf(response)).code).toBe("invalid_input");
    expect(client.cookies.size).toBe(0);
    expect((await statusOf(client)).setupDone).toBe(false);
  });

  it("JSONとして読めない本文は 400 invalid_input", async () => {
    const client = new TestClient();
    const response = await client.post("/api/auth/setup", {
      body: "{ 壊れている",
      headers: { "Content-Type": "application/json" },
    });
    expect(response.status).toBe(400);
    expect((await errorOf(response)).code).toBe("invalid_input");
    expect(await snapshotBucket()).toEqual([]);
  });

  it("2回目の setup は 409 already_set_up で、最初のパスワードが有効なまま", async () => {
    await setUpOwner(TEST_PROOF, TEST_SALT);

    const second = new TestClient();
    const response = await second.post("/api/auth/setup", { json: { salt: OTHER_SALT, proof: OTHER_PROOF } });
    expect(response.status).toBe(409);
    expect((await errorOf(response)).code).toBe("already_set_up");
    expect(second.cookies.size).toBe(0);

    expect((await statusOf(second)).kdf?.salt).toBe(TEST_SALT);
    expect((await login(new TestClient(), OTHER_PROOF)).status).toBe(401);
    expect((await login(new TestClient(), TEST_PROOF)).status).toBe(200);
  });

  it("setup を2本並行しても、成功するのは1本だけで、勝った側の導出値だけでログインできる", async () => {
    const first = new TestClient();
    const second = new TestClient();
    const [a, b] = await Promise.all([
      first.post("/api/auth/setup", { json: { salt: TEST_SALT, proof: TEST_PROOF } }),
      second.post("/api/auth/setup", { json: { salt: OTHER_SALT, proof: OTHER_PROOF } }),
    ]);

    expect([a.status, b.status].sort()).toEqual([201, 409]);
    const [winnerProof, loserProof] = a.status === 201 ? [TEST_PROOF, OTHER_PROOF] : [OTHER_PROOF, TEST_PROOF];
    const [winner, loser] = a.status === 201 ? [first, second] : [second, first];
    expect(winner.cookies.has("mem_owner")).toBe(true);
    expect(loser.cookies.size).toBe(0);
    expect((await login(new TestClient(), loserProof)).status).toBe(401);
    expect((await login(new TestClient(), winnerProof)).status).toBe(200);
  });
});

describe("ログイン", () => {
  it("初期設定の前は 409 not_set_up", async () => {
    const response = await login(new TestClient(), TEST_PROOF);
    expect(response.status).toBe(409);
    expect((await errorOf(response)).code).toBe("not_set_up");
  });

  it("正しい導出値でログインでき、編集APIが使えるようになる", async () => {
    await setUpOwner();
    const client = new TestClient();
    expect((await client.get("/api/page")).status).toBe(401);

    const response = await login(client, TEST_PROOF);
    expect(response.status).toBe(200);
    expect(setCookieLine(response, "mem_owner")).toContain("HttpOnly");
    expect((await statusOf(client)).authenticated).toBe(true);
    expect((await client.get("/api/page")).status).toBe(200);
  });

  it("誤った導出値は 401 invalid_credentials で、Cookie は付かず、残り回数が1ずつ減る", async () => {
    await setUpOwner();
    const client = new TestClient();

    const first = await login(client, WRONG_PROOF);
    expect(first.status).toBe(401);
    expect(await errorOf(first)).toMatchObject({ code: "invalid_credentials", remainingAttempts: 9 });
    const second = await login(client, WRONG_PROOF);
    expect(await errorOf(second)).toMatchObject({ code: "invalid_credentials", remainingAttempts: 8 });

    expect(client.cookies.size).toBe(0);
    expect((await statusOf(client)).authenticated).toBe(false);
  });

  it("形式が不正な導出値は 400 invalid_input で、試行回数を消費しない", async () => {
    await setUpOwner();
    const client = new TestClient();
    const malformed = await client.post("/api/auth/login", { json: { proof: "short" } });
    expect(malformed.status).toBe(400);
    expect((await errorOf(malformed)).code).toBe("invalid_input");

    expect(await errorOf(await login(client, WRONG_PROOF))).toMatchObject({ remainingAttempts: 9 });
  });

  it("10回試した後は、正しい導出値でも 429 too_many_attempts", async () => {
    await setUpOwner();
    const client = new TestClient();
    for (let attempt = 1; attempt <= 10; attempt += 1) {
      const response = await login(client, WRONG_PROOF);
      expect(response.status).toBe(401);
      expect((await errorOf(response)).remainingAttempts).toBe(10 - attempt);
    }

    const blocked = await login(client, TEST_PROOF);
    expect(blocked.status).toBe(429);
    const error = await errorOf(blocked);
    expect(error.code).toBe("too_many_attempts");
    expect(error.retryAfterSec).toBeGreaterThan(0);
    expect(error.retryAfterSec).toBeLessThanOrEqual(300);
    expect(client.cookies.size).toBe(0);
  });

  it("誤った導出値を30本同時に送っても、照合に進めるのは高々10本で、残りは 429 になる", async () => {
    await setUpOwner();
    const responses = await Promise.all(Array.from({ length: 30 }, () => login(new TestClient(), WRONG_PROOF)));
    const statuses = responses.map((response) => response.status);

    const rejected = statuses.filter((status) => status === 401).length;
    expect(statuses.filter((status) => status === 200)).toHaveLength(0);
    expect(rejected).toBeGreaterThanOrEqual(1);
    expect(rejected).toBeLessThanOrEqual(10);
    expect(statuses.filter((status) => status === 429)).toHaveLength(30 - rejected);

    // 照合に進んだ試行は、もれなく数えられている
    const stored = await (await env.BUCKET.get(STORAGE_KEYS.loginAttempts))?.json<{ attempts: number }>();
    expect(stored?.attempts).toBe(rejected);
  });

  it("ログインが 429 で止められている間も、既存の編集者Cookieでの編集APIは通る", async () => {
    const owner = await setUpOwner();
    const attacker = new TestClient();
    for (let attempt = 0; attempt < 10; attempt += 1) await login(attacker, WRONG_PROOF);
    expect((await login(attacker, TEST_PROOF)).status).toBe(429);

    expect((await owner.get("/api/page")).status).toBe(200);
    expect((await owner.put("/api/page/published", { json: { published: true } })).status).toBe(200);
  });
});

describe("ログアウトとCookieの検証", () => {
  it("logout は 204 で編集者Cookieを消し、以後の編集APIは 401 になる", async () => {
    const owner = await setUpOwner();
    expect((await owner.get("/api/page")).status).toBe(200);

    const response = await owner.post("/api/auth/logout");
    expect(response.status).toBe(204);
    expect(setCookieLine(response, "mem_owner")).toMatch(/^mem_owner=;.*Max-Age=0/);
    expect(owner.cookies.has("mem_owner")).toBe(false);

    const after = await owner.get("/api/page");
    expect(after.status).toBe(401);
    expect((await errorOf(after)).code).toBe("unauthorized");
    expect((await statusOf(owner)).authenticated).toBe(false);
  });

  it("未ログインでも logout は 204", async () => {
    expect((await new TestClient().post("/api/auth/logout")).status).toBe(204);
  });

  it("改ざんした編集者Cookieは 401", async () => {
    const owner = await setUpOwner();
    const [body = "", signature = ""] = (owner.cookies.get("mem_owner") ?? "").split(".");
    expect(body).not.toBe("");
    expect(signature).not.toBe("");

    const farFuture = Date.now() + 365 * 24 * 60 * 60 * 1000;
    const forgedBody = encodeBase64Url(new TextEncoder().encode(JSON.stringify({ r: "owner", exp: farFuture })));
    const tampered = [
      withTamperedSignature(`${body}.${signature}`),
      `${forgedBody}.${signature}`,
      `${body}.`,
      body,
      "not-a-token",
    ];
    for (const value of tampered) {
      const client = new TestClient();
      client.cookies.set("mem_owner", value);
      const response = await client.get("/api/page");
      expect(response.status).toBe(401);
      expect((await statusOf(client)).authenticated).toBe(false);
    }
  });
});

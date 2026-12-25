import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { UploadedMedia } from "../../src/shared/media/media-api";
import type { EditorPage } from "../../src/shared/page/page-api";
import { SPACE_LIMITS } from "../../src/shared/spaces/space-rules";
import { uploadMedia } from "../../src/worker/features/media/media.service";
import { settleSpace } from "../../src/worker/features/spaces/spaces.service";
import { scopedStore } from "../../src/worker/lib/storage/object-store";
import {
  MEMBER_PROOF,
  MEMBER_SALT,
  OTHER_PASSPHRASE,
  SECOND_MEMBER_PROOF,
  SECOND_MEMBER_SALT,
  TEST_PASSPHRASE,
  WRONG_PASSPHRASE,
} from "../support/api-credentials";
import { sampleJpegBytes } from "../support/sample-media";
import { cookieKey, errorOf, TestClient } from "./support/client";
import { getPage, preparePage, preparePageFor, sendUpload, setUpOwner, uploadJpeg } from "./support/scenario";
import {
  inviteAndJoin,
  inviteMember,
  joinMember,
  keysUnder,
  listSpaces,
  memberBase,
  renewInvite,
  sendJoin,
  sendRemoval,
  sendRenew,
  snapshotOutside,
  storedSpace,
  storedSpaces,
} from "./support/spaces-scenario";
import { memberAuthKeys, memberContentKeys, spacePrefix, SPACES_REGISTRY_KEY, STORAGE_KEYS } from "./support/storage-keys";
import { openView, unlockView } from "./support/viewing-scenario";

/** 招待リンクの作り直し・メンバーの削除・写真と音楽の上限（docs/requirements/invited-members.md FR-106〜108）。 */

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

const login = (client: TestClient, proof: string) => client.post("/api/auth/login", { json: { proof } });

/** 台帳の、指定したスペースの値を直接書き換える（途中で止まった状態を作る）。 */
async function patchStoredSpace(spaceId: string, patch: Record<string, unknown>): Promise<void> {
  const doc = await (await env.BUCKET.get(SPACES_REGISTRY_KEY))?.json<{ schemaVersion: 1; spaces: { id: string }[] }>();
  if (doc === undefined) throw new Error("台帳が無い");
  const spaces = doc.spaces.map((space) => (space.id === spaceId ? { ...space, ...patch } : space));
  await env.BUCKET.put(SPACES_REGISTRY_KEY, JSON.stringify({ ...doc, spaces }));
}

/** 公開中のページ（写真つき）を持つメンバーと、合言葉を通した閲覧者を用意する。 */
async function arrangeActive(options: { passphrase?: string | null } = {}) {
  const admin = (await preparePage()).owner;
  const joined = await inviteAndJoin(admin);
  const page = await preparePageFor(joined.member, { ...options, content: { recipientName: "メンバーの宛名" } });
  const viewer = new TestClient(joined.base);
  const passphrase = options.passphrase === undefined ? TEST_PASSPHRASE : options.passphrase;
  const opened = passphrase === null ? await openView(viewer, page.slug) : await unlockView(viewer, page.slug, passphrase);
  expect(opened.status).toBe(200);
  expect((await viewer.get("/api/view/content")).status).toBe(200);
  return { admin, ...joined, page, viewer };
}

describe("招待リンクの作り直し", () => {
  it("まだ使われていない招待を作り直すと、新しいコードが返り、前のコードは使えない", async () => {
    const admin = await setUpOwner();
    const invited = await inviteMember(admin);

    const renewed = await renewInvite(admin, invited.id);

    expect(renewed.id).toBe(invited.id);
    expect(renewed.invite).toMatch(/^[a-z0-9]{22}$/);
    expect(renewed.invite).not.toBe(invited.invite);
    const rejected = await sendJoin(new TestClient(invited.base), invited.invite);
    expect(rejected.status).toBe(403);
    expect((await errorOf(rejected)).code).toBe("invalid_invite");
    expect((await sendJoin(new TestClient(invited.base), renewed.invite)).status).toBe(201);
  });

  it("利用中のスペースを作り直すと、招待中に戻り、認証の世代が替わる", async () => {
    const { admin, id } = await arrangeActive();
    const before = await storedSpace(id);

    const renewed = await renewInvite(admin, id);

    const after = await storedSpace(id);
    expect(after.epoch).not.toBe(before.epoch);
    expect(after.inviteHash).toBe(await sha256Hex(renewed.invite));
    expect(after.joinedAt).toBeNull();
    expect((await listSpaces(admin)).spaces).toEqual([expect.objectContaining({ id, state: "invited" })]);
  });

  it("作り直すと、前のパスワード・編集者セッション・閲覧の許可は、その場で無効になる", async () => {
    const { admin, id, base, member, viewer, page } = await arrangeActive();

    await renewInvite(admin, id);

    // 編集者: セッションもパスワードも通らない（未設定に戻る）
    expect((await member.get("/api/page")).status).toBe(401);
    const status = await (await new TestClient(base).get("/api/auth/status")).json();
    expect(status).toEqual({ setupDone: false, authenticated: false, kdf: null });
    const loggedIn = await login(new TestClient(base), MEMBER_PROOF);
    expect(loggedIn.status).toBe(409);
    expect((await errorOf(loggedIn)).code).toBe("not_set_up");

    // 閲覧者: 前の閲覧の許可では、内容もメディアも取れない
    const content = await viewer.get("/api/view/content");
    expect(content.status).toBe(401);
    const text = await content.text();
    expect(text).not.toContain("メンバーの宛名");
    expect((await viewer.get(`/media/${page.mediaId}`)).status).toBe(401);
    expect((await viewer.post("/api/view/answer", { json: { choice: 0 } })).status).toBe(401);
  });

  it.each([
    ["合言葉つき", TEST_PASSPHRASE],
    ["合言葉なし", null],
  ])("作り直したあと、%s の公開ページは 404（ロック画面もヒントも出ず、合言葉の正誤でも変わらない）", async (_name, passphrase) => {
    const { admin, id, base, page } = await arrangeActive({ passphrase });
    const attemptsBefore = await env.BUCKET.head(memberContentKeys(id).unlockAttempts);

    await renewInvite(admin, id);

    const client = new TestClient(base);
    const responses = [
      await openView(client, page.slug),
      await unlockView(client, page.slug, TEST_PASSPHRASE),
      await unlockView(client, page.slug, WRONG_PASSPHRASE),
    ];
    for (const response of responses) {
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ error: { code: "not_found", message: expect.any(String) } });
    }
    expect(client.cookies.size).toBe(0);
    // 合言葉の照合まで進んでいない（試行回数の記録が、作り直す前から変わっていない）
    const attemptsAfter = await env.BUCKET.head(memberContentKeys(id).unlockAttempts);
    expect(attemptsAfter?.etag).toBe(attemptsBefore?.etag);
  });

  it("新しいコードでパスワードを決め直すと、ページの内容は残っていて、公開ページもまた開ける", async () => {
    const { admin, id, base, member, viewer, page } = await arrangeActive();
    const before: EditorPage = await getPage(member);
    const renewed = await renewInvite(admin, id);

    const rejoined = await joinMember(renewed, SECOND_MEMBER_PROOF, SECOND_MEMBER_SALT);

    expect(await getPage(rejoined)).toEqual(before);
    expect((await listSpaces(admin)).spaces[0]?.state).toBe("active");
    // 前のパスワード・前のセッション・前の閲覧の許可は、決め直したあとも通らない
    expect((await login(new TestClient(base), MEMBER_PROOF)).status).toBe(401);
    expect((await member.get("/api/page")).status).toBe(401);
    expect((await viewer.get("/api/view/content")).status).toBe(401);
    // 新しく合言葉を通せば見られる
    const fresh = new TestClient(base);
    expect((await unlockView(fresh, page.slug, TEST_PASSPHRASE)).status).toBe(200);
    expect((await fresh.get("/api/view/content")).status).toBe(200);
  });

  it("前の世代の認証情報は消え、内容は消えない", async () => {
    const { admin, id, base } = await arrangeActive();
    const old = await storedSpace(id);
    // ログインの失敗を記録させて、世代の下に2つの保存物がある状態にする
    expect((await login(new TestClient(base), SECOND_MEMBER_PROOF)).status).toBe(401);
    const oldKeys = memberAuthKeys(id, old.epoch);
    expect(await keysUnder(`spaces/${id}/a/`)).toEqual([oldKeys.loginAttempts, oldKeys.owner]);
    const contentBefore = await keysUnder(`spaces/${id}/c/`);

    const renewed = await renewInvite(admin, id);

    expect(await keysUnder(`spaces/${id}/a/`)).toEqual([]);
    expect(await keysUnder(`spaces/${id}/c/`)).toEqual(contentBefore);
    await joinMember(renewed, SECOND_MEMBER_PROOF, SECOND_MEMBER_SALT);
    expect(await keysUnder(`spaces/${id}/a/`)).toEqual([memberAuthKeys(id, (await storedSpace(id)).epoch).owner]);
  });

  it("作り直しは、ほかのスペースと管理者の保存物を変えない", async () => {
    const { admin, id } = await arrangeActive();
    const other = await inviteAndJoin(admin, "別の人", SECOND_MEMBER_PROOF, SECOND_MEMBER_SALT);
    await preparePageFor(other.member);
    const outside = async () =>
      (await snapshotOutside(spacePrefix(id))).filter(
        (line) => !line.startsWith(SPACES_REGISTRY_KEY) && !line.startsWith(STORAGE_KEYS.confirmAttempts),
      );
    const before = await outside();

    await renewInvite(admin, id);

    expect(await outside()).toEqual(before);
    expect((await other.member.get("/api/page")).status).toBe(200);
  });

  it.each([
    ["台帳に無いID", "abcdefghij012345"],
    ["形式の違うID", "abc"],
  ])("%s の作り直しは 404", async (_name, id) => {
    const admin = await setUpOwner();
    const response = await sendRenew(admin, id);
    expect(response.status).toBe(404);
    expect((await errorOf(response)).code).toBe("not_found");
  });

  it("前の招待コードでの初期設定と、作り直しが同時に届いても、前のコードの持ち主は入れない", async () => {
    const admin = await setUpOwner();
    const invited = await inviteMember(admin);
    const intruder = new TestClient(invited.base);

    const [joined, renewedResponse] = await Promise.all([sendJoin(intruder, invited.invite), sendRenew(admin, invited.id)]);

    expect(renewedResponse.status).toBe(200);
    const renewed = (await renewedResponse.json<{ invite: string }>()).invite;
    expect([201, 403]).toContain(joined.status);
    // どちらが先でも、終わったあとは：前のコードで得たセッション・決めたパスワードは通らず、新しいコードは使える
    expect((await intruder.get("/api/page")).status).toBe(401);
    expect((await login(new TestClient(invited.base), MEMBER_PROOF)).status).toBe(409);
    expect((await storedSpace(invited.id)).inviteHash).toBe(await sha256Hex(renewed));
    const member = new TestClient(invited.base);
    expect((await sendJoin(member, renewed, SECOND_MEMBER_PROOF, SECOND_MEMBER_SALT)).status).toBe(201);
    expect((await member.get("/api/page")).status).toBe(200);
  });

  it("作り直しが同時に2つ届いても、台帳に残った側のコードで初期設定でき、その認証情報は消えない", async () => {
    const { admin, id, base } = await arrangeActive();

    const responses = await Promise.all([sendRenew(admin, id), sendRenew(admin, id)]);

    const invites: string[] = [];
    for (const response of responses) {
      expect(response.status).toBe(200);
      invites.push((await response.json<{ invite: string }>()).invite);
    }
    const stored = await storedSpace(id);
    const hashes = await Promise.all(invites.map(sha256Hex));
    const current = invites[hashes.indexOf(stored.inviteHash ?? "")];
    const stale = invites.find((invite) => invite !== current);
    if (current === undefined || stale === undefined) throw new Error("台帳のハッシュが、どちらの招待コードとも合わない");

    expect((await sendJoin(new TestClient(base), stale)).status).toBe(403);
    const member = new TestClient(base);
    expect((await sendJoin(member, current, SECOND_MEMBER_PROOF, SECOND_MEMBER_SALT)).status).toBe(201);
    expect(await keysUnder(`spaces/${id}/a/`)).toEqual([memberAuthKeys(id, stored.epoch).owner]);
    expect((await member.get("/api/page")).status).toBe(200);
    expect((await login(new TestClient(base), SECOND_MEMBER_PROOF)).status).toBe(200);
  });
});

describe("メンバーの削除", () => {
  it("保存物がすべて消え、台帳から外れ、どの入口も 404 になる", async () => {
    const { admin, id, base, member, viewer, page } = await arrangeActive();
    expect((await keysUnder(spacePrefix(id))).length).toBeGreaterThan(3);

    const response = await sendRemoval(admin, id);

    expect(response.status).toBe(204);
    expect(await keysUnder(spacePrefix(id))).toEqual([]);
    expect(await storedSpaces()).toEqual([]);
    expect((await listSpaces(admin)).spaces).toEqual([]);
    const responses = [
      await member.get("/api/page"),
      await new TestClient(base).get("/api/auth/status"),
      await login(new TestClient(base), MEMBER_PROOF),
      await openView(new TestClient(base), page.slug),
      await viewer.get("/api/view/content"),
      await viewer.get(`/media/${page.mediaId}`),
    ];
    for (const gone of responses) {
      expect(gone.status).toBe(404);
      expect((await errorOf(gone)).code).toBe("not_found");
    }
  });

  it("ほかのスペースと管理者の保存物は残り、そのまま使える", async () => {
    const rootPage = await preparePage({ content: { recipientName: "管理者の宛名" } });
    const admin = rootPage.owner;
    const removed = await inviteAndJoin(admin, "消す人");
    await preparePageFor(removed.member);
    const kept = await inviteAndJoin(admin, "残す人", SECOND_MEMBER_PROOF, SECOND_MEMBER_SALT);
    const keptPage = await preparePageFor(kept.member, { passphrase: OTHER_PASSPHRASE });
    const outside = async () =>
      (await snapshotOutside(spacePrefix(removed.id))).filter(
        (line) => !line.startsWith(SPACES_REGISTRY_KEY) && !line.startsWith(STORAGE_KEYS.confirmAttempts),
      );
    const before = await outside();

    expect((await sendRemoval(admin, removed.id)).status).toBe(204);

    expect(await outside()).toEqual(before);
    expect((await storedSpaces()).map((space) => space.id)).toEqual([kept.id]);
    expect((await getPage(admin)).content.recipientName).toBe("管理者の宛名");
    expect((await openView(new TestClient(), rootPage.slug)).status).toBe(200);
    expect((await kept.member.get("/api/page")).status).toBe(200);
    expect((await unlockView(new TestClient(kept.base), keptPage.slug, OTHER_PASSPHRASE)).status).toBe(200);
  });

  it("まだ使われていない招待も削除でき、その招待コードは使えなくなる", async () => {
    const admin = await setUpOwner();
    const invited = await inviteMember(admin);

    expect((await sendRemoval(admin, invited.id)).status).toBe(204);

    expect((await sendJoin(new TestClient(invited.base), invited.invite)).status).toBe(404);
    expect(await keysUnder(spacePrefix(invited.id))).toEqual([]);
  });

  it.each([
    ["台帳に無いID", "abcdefghij012345"],
    ["形式の違うID", "abc"],
  ])("%s の削除は 404", async (_name, id) => {
    const admin = await setUpOwner();
    const response = await sendRemoval(admin, id);
    expect(response.status).toBe(404);
    expect((await errorOf(response)).code).toBe("not_found");
  });

  it("同じ削除をもう一度送ると 404（すでに無い）で、ほかは変わらない", async () => {
    const admin = await setUpOwner();
    const kept = await inviteMember(admin, "残す人");
    const removed = await inviteMember(admin, "消す人");
    expect((await sendRemoval(admin, removed.id)).status).toBe(204);

    expect((await sendRemoval(admin, removed.id)).status).toBe(404);
    expect((await storedSpaces()).map((space) => space.id)).toEqual([kept.id]);
  });

  describe("途中で止まった削除（台帳は「削除中」、保存物が残っている）", () => {
    async function arrangeHalfRemoved() {
      const scenario = await arrangeActive();
      await patchStoredSpace(scenario.id, { removing: true, inviteHash: null });
      return scenario;
    }

    it("一覧には「削除中」と出て、どの入口も 404。保存物には触れない", async () => {
      const { admin, id, base, member, viewer, page } = await arrangeHalfRemoved();
      const keys = await keysUnder(spacePrefix(id));

      expect((await listSpaces(admin)).spaces).toEqual([expect.objectContaining({ id, state: "removing" })]);
      const responses = [
        await new TestClient(base).get("/api/auth/status"),
        await login(new TestClient(base), MEMBER_PROOF),
        await openView(new TestClient(base), page.slug),
        await viewer.get(`/media/${page.mediaId}`),
        await member.get("/api/page"),
      ];
      for (const response of responses) expect(response.status).toBe(404);
      expect(await keysUnder(spacePrefix(id))).toEqual(keys);
    });

    it("招待リンクは作り直せない（404）", async () => {
      const { admin, id } = await arrangeHalfRemoved();
      expect((await sendRenew(admin, id)).status).toBe(404);
      expect((await storedSpace(id)).removing).toBe(true);
    });

    it("もう一度の削除で、保存物を消し切り、台帳から外れる", async () => {
      const { admin, id } = await arrangeHalfRemoved();

      expect((await sendRemoval(admin, id)).status).toBe(204);

      expect(await keysUnder(spacePrefix(id))).toEqual([]);
      expect(await storedSpaces()).toEqual([]);
    });

    it("削除中のものも、招待できる人数に数える", async () => {
      const { admin, id } = await arrangeHalfRemoved();
      const doc = await (await env.BUCKET.get(SPACES_REGISTRY_KEY))?.json<{ schemaVersion: 1; spaces: object[] }>();
      const [removing] = doc?.spaces ?? [];
      const fillers = Array.from({ length: SPACE_LIMITS.spaces - 1 }, (_, index) => ({
        ...removing,
        id: `fill${String(index).padStart(12, "0")}`,
        removing: false,
      }));
      await env.BUCKET.put(SPACES_REGISTRY_KEY, JSON.stringify({ schemaVersion: 1, spaces: [removing, ...fillers] }));

      const response = await admin.post("/api/spaces", { json: { label: "もう1人" } });

      expect(response.status).toBe(409);
      expect((await errorOf(response)).code).toBe("spaces_full");
      expect((await storedSpace(id)).removing).toBe(true);
    });
  });

  describe("削除と入れ違いになった書き込み", () => {
    it("台帳に無いスペースに残った保存物は、後始末で消える（開いているスペース・管理者の保存物は消さない）", async () => {
      const { admin, id } = await arrangeActive();
      const open = await inviteAndJoin(admin, "開いている人", SECOND_MEMBER_PROOF, SECOND_MEMBER_SALT);
      await preparePageFor(open.member);
      expect((await sendRemoval(admin, id)).status).toBe(204);
      // 削除が済んだあとに届いた書き込み
      await env.BUCKET.put(memberContentKeys(id).pageDoc, "遅れて届いた書き込み");
      await env.BUCKET.put(memberContentKeys(id).media("late0000000000000001"), "遅れて届いた写真");
      const outside = await snapshotOutside(spacePrefix(id));

      expect(await settleSpace(env.BUCKET, id, new Date())).toBe("closed");
      expect(await keysUnder(spacePrefix(id))).toEqual([]);

      // 開いているスペースには何もしない
      expect(await settleSpace(env.BUCKET, open.id, new Date())).toBe("open");
      expect(await snapshotOutside(spacePrefix(id))).toEqual(outside);
    });

    it("台帳そのものが無いときは、何も消さない（台帳に載っていないことを、消してよい根拠にしない）", async () => {
      const { id } = await arrangeActive();
      await env.BUCKET.delete(SPACES_REGISTRY_KEY);
      const before = await snapshotOutside("なし/");

      expect(await settleSpace(env.BUCKET, id, new Date())).toBe("open");

      expect(await snapshotOutside("なし/")).toEqual(before);
      expect((await keysUnder(spacePrefix(id))).length).toBeGreaterThan(0);
    });

    it("アップロードの途中でスペースが削除されたら、応答は 404 で、写真は残らない", async () => {
      const { admin, id, member } = await arrangeActive();
      const bytes = sampleJpegBytes(4000);
      // 本文を少しずつ送る（保存が終わる前に、削除を済ませる）
      const { readable, writable } = new FixedLengthStream(bytes.byteLength);
      const writer = writable.getWriter();
      const uploading = member.post("/api/media?kind=image&width=1200&height=800", {
        body: readable,
        headers: { "Content-Type": "image/jpeg", "Content-Length": String(bytes.byteLength) },
      });
      const firstHalf = writer.write(bytes.slice(0, 1000));
      // アップロードが入口を通って保存を始めるまで、ほかのリクエストを挟んで進める
      for (let turn = 0; turn < 3; turn += 1) await listSpaces(admin);

      expect((await sendRemoval(admin, id)).status).toBe(204);
      const rest = writer.write(bytes.slice(1000)).then(() => writer.close());

      const response = await uploading;
      await Promise.allSettled([firstHalf, rest]);
      expect(response.status).toBe(404);
      expect(await keysUnder(spacePrefix(id))).toEqual([]);
    });
  });
});

describe("写真・音楽の上限（メンバーのスペース）", () => {
  /** メンバーのスペースに、小さな写真を count 個、直接置く。 */
  async function seedMedia(spaceId: string, count: number): Promise<void> {
    const keys = memberContentKeys(spaceId);
    for (let index = 0; index < count; index += 1) {
      await env.BUCKET.put(keys.media(`seed${String(index).padStart(16, "0")}`), "x");
    }
  }

  const mediaCount = async (spaceId: string) => (await keysUnder(`spaces/${spaceId}/c/media/`)).length;

  it("上限より1つ少なければ保存でき、上限の数に達していると 409 storage_full", async () => {
    const { member, id } = await inviteAndJoin(await setUpOwner());
    await seedMedia(id, SPACE_LIMITS.mediaObjects - 1);

    await uploadJpeg(member);
    expect(await mediaCount(id)).toBe(SPACE_LIMITS.mediaObjects);

    const response = await sendUpload(member, { width: 1200, height: 800 });
    expect(response.status).toBe(409);
    expect((await errorOf(response)).code).toBe("storage_full");
    expect(await mediaCount(id)).toBe(SPACE_LIMITS.mediaObjects);
  });

  it("上限の手前で同時に2つ送っても、上限を超えて残らない", async () => {
    const { member, id } = await inviteAndJoin(await setUpOwner());
    await seedMedia(id, SPACE_LIMITS.mediaObjects - 1);

    const responses = await Promise.all([
      sendUpload(member, { width: 1200, height: 800 }),
      sendUpload(member, { width: 1200, height: 800 }),
    ]);

    const saved = responses.filter((response) => response.status === 201).length;
    for (const response of responses) expect([201, 409]).toContain(response.status);
    expect(saved).toBeLessThanOrEqual(1);
    expect(await mediaCount(id)).toBe(SPACE_LIMITS.mediaObjects - 1 + saved);
  });

  it("管理者のスペースには上限が無い", async () => {
    const admin = await setUpOwner();
    for (let index = 0; index < SPACE_LIMITS.mediaObjects; index += 1) {
      await env.BUCKET.put(STORAGE_KEYS.media(`seed${String(index).padStart(16, "0")}`), "x");
    }

    await uploadJpeg(admin);

    expect((await keysUnder("media/")).length).toBe(SPACE_LIMITS.mediaObjects + 1);
  });

  it("メンバーのスペースの上限は、ほかのスペースの写真を数えない", async () => {
    const admin = await setUpOwner();
    const full = await inviteAndJoin(admin, "いっぱいの人");
    await seedMedia(full.id, SPACE_LIMITS.mediaObjects);
    const other = await inviteAndJoin(admin, "別の人", SECOND_MEMBER_PROOF, SECOND_MEMBER_SALT);

    await uploadJpeg(other.member);

    expect(await mediaCount(other.id)).toBe(1);
  });

  describe("大きさの合計（小さい上限を渡して、保存の処理を直接呼ぶ）", () => {
    const store = () => scopedStore(env.BUCKET, "spaces/quotatest0000000/c/");
    const params = (size: number) => ({ kind: "image" as const, contentType: "image/jpeg", size, width: 10, height: 10 });
    const bodyOf = (size: number) => new Blob([new Uint8Array(size)]).stream();
    const quota = { maxObjects: 100, maxBytes: 1000 };

    it("合計がちょうど上限になる大きさは保存できる", async () => {
      await uploadMedia(store(), params(600), bodyOf(600), quota, new Date());
      const saved = await uploadMedia(store(), params(400), bodyOf(400), quota, new Date());
      expect(saved.size).toBe(400);
      expect((await store().list({ prefix: "media/" })).objects).toHaveLength(2);
    });

    it("合計が上限を1バイトでも超えると 409 storage_full で、何も増えない", async () => {
      await uploadMedia(store(), params(600), bodyOf(600), quota, new Date());
      await expect(uploadMedia(store(), params(401), bodyOf(401), quota, new Date())).rejects.toMatchObject({
        status: 409,
        code: "storage_full",
      });
      expect((await store().list({ prefix: "media/" })).objects).toHaveLength(1);
    });

    it("上限を渡さなければ（管理者のスペース）、大きさの合計は見ない", async () => {
      await uploadMedia(store(), params(600), bodyOf(600), null, new Date());
      await uploadMedia(store(), params(600), bodyOf(600), null, new Date());
      expect((await store().list({ prefix: "media/" })).objects).toHaveLength(2);
    });
  });
});

describe("使われていない古い写真・音楽の片づけ（小さい上限を渡して、保存の処理を直接呼ぶ）", () => {
  const DAY_MS = 24 * 60 * 60 * 1000;
  const HOUR_MS = 60 * 60 * 1000;
  const params = (size: number) => ({ kind: "image" as const, contentType: "image/jpeg", size, width: 10, height: 10 });
  const bodyOf = (size: number) => new Blob([new Uint8Array(size)]).stream();
  const after = (ms: number) => new Date(Date.now() + ms);
  const contentStore = (spaceId: string) => scopedStore(env.BUCKET, `spaces/${spaceId}/c/`);
  const mediaIdsOf = async (prefix: string) => (await keysUnder(prefix)).map((key) => key.slice(prefix.length));

  /** ページが写真を1枚使っているメンバーのスペースに、ページで使っていない写真を2枚足す（合計3枚）。 */
  async function arrangeThree() {
    const { member, id } = await inviteAndJoin(await setUpOwner());
    const page = await preparePageFor(member);
    const unusedIds = [(await uploadJpeg(member)).id, (await uploadJpeg(member)).id];
    const prefix = `spaces/${id}/c/media/`;
    expect((await mediaIdsOf(prefix)).sort()).toEqual([page.mediaId, ...unusedIds].sort());
    return { member, store: contentStore(id), prefix, usedId: page.mediaId, unusedIds };
  }

  const FULL = { maxObjects: 3, maxBytes: 100_000_000 };

  it("上限に当たったとき、ページで使っておらず、保存から1日以上たったものを消して、空いた分に保存する", async () => {
    const { member, store, prefix, usedId } = await arrangeThree();

    const saved = await uploadMedia(store, params(100), bodyOf(100), FULL, after(DAY_MS + HOUR_MS));

    expect((await mediaIdsOf(prefix)).sort()).toEqual([usedId, saved.id].sort());
    // ページで使っている写真は、そのまま開ける
    expect((await member.get(`/media/${usedId}`)).status).toBe(200);
  });

  it("保存から1日たっていないものは、使っていなくても消さず、409 storage_full（送ったばかりで、まだページに保存していないもの）", async () => {
    const { store, prefix, usedId, unusedIds } = await arrangeThree();

    await expect(uploadMedia(store, params(100), bodyOf(100), FULL, after(DAY_MS - HOUR_MS))).rejects.toMatchObject({
      status: 409,
      code: "storage_full",
    });

    expect((await mediaIdsOf(prefix)).sort()).toEqual([usedId, ...unusedIds].sort());
  });

  it("ページで使っているものだけで上限に達していたら、どれだけ古くても消さず、409 storage_full", async () => {
    const { store, prefix, usedId, unusedIds } = await arrangeThree();
    const onlyUsed = { maxObjects: 1, maxBytes: 100_000_000 };

    await expect(uploadMedia(store, params(100), bodyOf(100), onlyUsed, after(30 * DAY_MS))).rejects.toMatchObject({
      status: 409,
      code: "storage_full",
    });

    // 使っていない古いものは片づくが、使っているものは残る
    expect(await mediaIdsOf(prefix)).toEqual([usedId]);
    expect(unusedIds).toHaveLength(2);
  });

  it("上限に当たっていなければ、使っていない古いものにも触れない", async () => {
    const { store, prefix, usedId, unusedIds } = await arrangeThree();
    const roomy = { maxObjects: 4, maxBytes: 100_000_000 };

    const saved = await uploadMedia(store, params(100), bodyOf(100), roomy, after(30 * DAY_MS));

    expect((await mediaIdsOf(prefix)).sort()).toEqual([usedId, ...unusedIds, saved.id].sort());
  });

  it("大きさの合計で上限に当たったときも、同じように片づける", async () => {
    const { store, prefix, usedId } = await arrangeThree();
    const usedSize = (await env.BUCKET.head(`${prefix}${usedId}`))?.size ?? 0;
    const tight = { maxObjects: 100, maxBytes: usedSize + 100 };

    const saved = await uploadMedia(store, params(100), bodyOf(100), tight, after(DAY_MS + HOUR_MS));

    expect((await mediaIdsOf(prefix)).sort()).toEqual([usedId, saved.id].sort());
  });

  it("ページがまだ無いスペースでは、古いものはすべて使っていないものとして片づける", async () => {
    const store = contentStore("quotatest0000000");
    const prefix = "spaces/quotatest0000000/c/media/";
    const two = { maxObjects: 2, maxBytes: 100_000_000 };
    await uploadMedia(store, params(100), bodyOf(100), two, new Date());
    await uploadMedia(store, params(100), bodyOf(100), two, new Date());

    const saved = await uploadMedia(store, params(100), bodyOf(100), two, after(DAY_MS + HOUR_MS));

    expect(await mediaIdsOf(prefix)).toEqual([saved.id]);
  });

  it("ページの文書が読めないときは、何も消さずに失敗する（使っているかどうか分からないものを消さない）", async () => {
    const { store, prefix, usedId, unusedIds } = await arrangeThree();
    await store.put("page/doc.json", "{ 壊れている");

    await expect(uploadMedia(store, params(100), bodyOf(100), FULL, after(30 * DAY_MS))).rejects.toThrow(
      "保存済みの文書を読めない",
    );

    expect((await mediaIdsOf(prefix)).sort()).toEqual([usedId, ...unusedIds].sort());
  });

  it("上限を渡さなければ（管理者のスペース）、使っていない古いものも消さない", async () => {
    const page = await preparePage();
    const unusedIds = [(await uploadJpeg(page.owner)).id, (await uploadJpeg(page.owner)).id];

    const saved = await uploadMedia(env.BUCKET, params(100), bodyOf(100), null, after(3650 * DAY_MS));

    expect((await mediaIdsOf("media/")).sort()).toEqual([page.mediaId, ...unusedIds, saved.id].sort());
  });
});

describe("接続が切れても最後まで走らせる処理（実行文脈の waitUntil に預ける）", () => {
  /** リクエストを送り、そのあいだにアプリが預けた処理の数を返す（預けた処理は、すべて終わるまで待つ）。 */
  async function keptBy(send: (waitUntil: (promise: Promise<unknown>) => void) => Promise<Response>, status: number) {
    const kept: Promise<unknown>[] = [];
    const response = await send((promise) => kept.push(promise));
    expect(response.status).toBe(status);
    await Promise.all(kept);
    return kept.length;
  }

  const upload = (client: TestClient, waitUntil: (promise: Promise<unknown>) => void) => {
    const bytes = sampleJpegBytes();
    return client.post("/api/media?kind=image&width=1200&height=800", {
      body: bytes,
      headers: { "Content-Type": "image/jpeg", "Content-Length": String(bytes.byteLength) },
      waitUntil,
    });
  };

  it("メンバーの初期設定は、初期設定そのものと、あとの後始末の2つを預ける", async () => {
    const invited = await inviteMember(await setUpOwner());
    const client = new TestClient(invited.base);

    const kept = await keptBy(
      (waitUntil) =>
        client.post("/api/auth/setup", { json: { salt: MEMBER_SALT, proof: MEMBER_PROOF, invite: invited.invite }, waitUntil }),
      201,
    );

    expect(kept).toBe(2);
  });

  it("メンバーのアップロードは、保存（上限の数え直しまで）と、あとの後始末の2つを預ける", async () => {
    const { member } = await inviteAndJoin(await setUpOwner());
    expect(await keptBy((waitUntil) => upload(member, waitUntil), 201)).toBe(2);
  });

  it("メンバーのそのほかのAPIは、あとの後始末だけを預ける", async () => {
    const { member } = await inviteAndJoin(await setUpOwner());
    expect(await keptBy((waitUntil) => member.get("/api/page", { waitUntil }), 200)).toBe(1);
  });

  it("管理者のスペースには後始末が無い（アップロードは保存だけを預け、そのほかは何も預けない）", async () => {
    const admin = await setUpOwner();
    expect(await keptBy((waitUntil) => upload(admin, waitUntil), 201)).toBe(1);
    expect(await keptBy((waitUntil) => admin.get("/api/page", { waitUntil }), 200)).toBe(0);
  });
});

describe("台帳が読めないとき", () => {
  it("管理者のページの編集と閲覧は動く（管理者の経路は台帳を読まない）。招待の機能だけが 500 になる", async () => {
    const page = await preparePage();
    await env.BUCKET.put(SPACES_REGISTRY_KEY, "{ 壊れている");
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    expect((await page.owner.get("/api/page")).status).toBe(200);
    expect((await unlockView(new TestClient(), page.slug, TEST_PASSPHRASE)).status).toBe(200);

    const list = await page.owner.get("/api/spaces");
    expect(list.status).toBe(500);
    expect((await errorOf(list)).code).toBe("internal_error");
    const memberStatus = await new TestClient(memberBase("abcdefghij012345")).get("/api/auth/status");
    expect(memberStatus.status).toBe(500);
  });
});

describe("招待まわりのログ", () => {
  type LogLine = { level: string; name: string; requestId: string } & Record<string, unknown>;
  let written: string[] = [];

  function capture(): void {
    written = [];
    for (const method of ["log", "info", "debug", "warn", "error"] as const) {
      vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
        written.push(args.map(String).join(" "));
      });
    }
  }

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("招待の作成・初期設定・作り直し・削除を info で記録し、スペースのID・名前・招待コードは書かない", async () => {
    const admin = await setUpOwner();
    capture();

    const invited = await inviteMember(admin, "ログに出ない名前");
    const first = await storedSpace(invited.id);
    const member = await joinMember(invited);
    const renewed = await renewInvite(admin, invited.id);
    const second = await storedSpace(invited.id);
    expect((await sendRemoval(admin, invited.id)).status).toBe(204);

    const lines = written.map((line) => JSON.parse(line) as LogLine);
    expect(lines.filter((line) => line.level === "info").map((line) => line.name)).toEqual([
      "spaces.created",
      "auth.setup.done",
      "spaces.invite.renewed",
      "spaces.removed",
    ]);
    expect(lines.filter((line) => line.level !== "info")).toEqual([]);
    const secrets = [
      invited.id,
      "ログに出ない名前",
      invited.invite,
      renewed.invite,
      first.inviteHash ?? "",
      second.inviteHash ?? "",
      first.epoch,
      second.epoch,
      member.cookies.get(cookieKey("mem_s_owner", invited.base)) ?? "",
      MEMBER_PROOF,
    ];
    for (const secret of secrets) {
      expect(secret).not.toBe("");
      for (const line of written) expect(line).not.toContain(secret);
    }
    for (const line of lines) expect(line.requestId).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("後始末で台帳を読めなくても、成功した保存は成功のまま返し、warn で記録する", async () => {
    const admin = await setUpOwner();
    const { id, member } = await inviteAndJoin(admin);
    const bytes = sampleJpegBytes(4000);
    // 本文を少しずつ送る（保存が終わる前に、台帳を読めなくする）
    const { readable, writable } = new FixedLengthStream(bytes.byteLength);
    const writer = writable.getWriter();
    capture();
    const uploading = member.post("/api/media?kind=image&width=1200&height=800", {
      body: readable,
      headers: { "Content-Type": "image/jpeg", "Content-Length": String(bytes.byteLength) },
    });
    const firstHalf = writer.write(bytes.slice(0, 1000));
    // アップロードが入口を通って保存を始めるまで、ほかのリクエストを挟んで進める
    for (let turn = 0; turn < 3; turn += 1) await listSpaces(admin);

    await env.BUCKET.put(SPACES_REGISTRY_KEY, "{ 壊れている");
    const rest = writer.write(bytes.slice(1000)).then(() => writer.close());

    const response = await uploading;
    await Promise.allSettled([firstHalf, rest]);
    expect(response.status).toBe(201);
    const saved = await response.json<UploadedMedia>();
    expect(await env.BUCKET.head(memberContentKeys(id).media(saved.id))).not.toBeNull();
    const lines = written.map((line) => JSON.parse(line) as LogLine);
    expect(lines.map((line) => `${line.level} ${line.name}`)).toEqual(["warn spaces.sweep.failed"]);
    for (const line of written) expect(line).not.toContain(id);
  });

  it("使えない招待コードでの初期設定は、拒否として記録する（コードそのものは書かない）", async () => {
    const invited = await inviteMember(await setUpOwner());
    capture();
    const wrong = "z".repeat(22);

    expect((await sendJoin(new TestClient(invited.base), wrong)).status).toBe(403);

    const lines = written.map((line) => JSON.parse(line) as LogLine);
    expect(lines).toEqual([
      { level: "warn", name: "http.rejected", requestId: expect.any(String), code: "invalid_invite" },
    ]);
    for (const line of written) {
      expect(line).not.toContain(wrong);
      expect(line).not.toContain(invited.id);
    }
  });
});

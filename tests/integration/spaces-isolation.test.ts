import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import type { EditorPage } from "../../src/shared/page/page-api";
import type { ViewContent, ViewInfo } from "../../src/shared/viewing/viewing-api";
import {
  MEMBER_PROOF,
  OTHER_PASSPHRASE,
  SECOND_MEMBER_PROOF,
  SECOND_MEMBER_SALT,
  TEST_HINT,
  TEST_PASSPHRASE,
  TEST_PROOF,
} from "../support/api-credentials";
import { sampleContent, sampleMoment } from "../support/sample-content";
import { sampleJpegBytes } from "../support/sample-media";
import { cookieKey, errorOf, setCookieLine, snapshotBucket, TestClient } from "./support/client";
import { OWNER_ONLY_ROUTES } from "./support/owner-only-routes";
import {
  getPage,
  preparePage,
  preparePageFor,
  regenerateSlug,
  saveContent,
  setAccess,
  setPublished,
  uploadJpeg,
  type PreparedPage,
} from "./support/scenario";
import { inviteAndJoin, keysUnder, snapshotOutside, storedSpace } from "./support/spaces-scenario";
import { memberAuthKeys, memberContentKeys, spacePrefix } from "./support/storage-keys";
import { openView, recordedAnswer, unlockView } from "./support/viewing-scenario";

/**
 * スペースの分離（docs/requirements/invited-members.md SC-102）。
 * Cookie の Path には頼らない：ほかのスペースのトークンを、相手側の Cookie の名前で直接付けて送る
 * （攻撃者は Path に従わず、Cookie ヘッダーを自分で組み立てられる）。
 */

type Side = {
  name: string;
  /** スペースの前置き（管理者は ""）。 */
  base: string;
  /** そのスペースの編集者のブラウザ。 */
  owner: TestClient;
  /** そのスペースの公開ページを、合言葉を通して見ている閲覧者のブラウザ。 */
  viewer: TestClient;
  page: PreparedPage;
  passphrase: string;
  spareMediaId: string;
};

const cookieNames = (base: string) =>
  base === "" ? { owner: "mem_owner", viewer: "mem_view" } : { owner: "mem_s_owner", viewer: "mem_s_view" };

/** そのスペースの Cookie のキー（Cookie 置き場の中での名前）。 */
const keysOf = (base: string) => ({
  owner: cookieKey(cookieNames(base).owner, base === "" ? "/" : base),
  viewer: cookieKey(cookieNames(base).viewer, base === "" ? "/" : base),
});

async function unlocked(base: string, slug: string, passphrase: string): Promise<TestClient> {
  const viewer = new TestClient(base);
  expect((await unlockView(viewer, slug, passphrase)).status).toBe(200);
  expect(viewer.cookies.has(keysOf(base).viewer)).toBe(true);
  return viewer;
}

async function sideOf(name: string, owner: TestClient, page: PreparedPage, passphrase: string): Promise<Side> {
  const spare = await uploadJpeg(owner, sampleJpegBytes(300));
  const viewer = await unlocked(owner.base, page.slug, passphrase);
  return { name, base: owner.base, owner, viewer, page, passphrase, spareMediaId: spare.id };
}

/** 管理者・メンバーA・メンバーBの3つのスペースに、それぞれ公開中・合言葉つき・写真つきのページを用意する。 */
async function arrange(): Promise<{ root: Side; a: Side; b: Side; aId: string; bId: string }> {
  const rootPage = await preparePage({ content: { recipientName: "管理者の宛名" } });
  const joinedA = await inviteAndJoin(rootPage.owner, "Aさん");
  const joinedB = await inviteAndJoin(rootPage.owner, "Bさん", SECOND_MEMBER_PROOF, SECOND_MEMBER_SALT);
  const pageA = await preparePageFor(joinedA.member, { content: { recipientName: "Aの宛名" } });
  const pageB = await preparePageFor(joinedB.member, {
    passphrase: OTHER_PASSPHRASE,
    content: { recipientName: "Bの宛名" },
  });
  return {
    root: await sideOf("管理者", rootPage.owner, rootPage, TEST_PASSPHRASE),
    a: await sideOf("メンバーA", joinedA.member, pageA, TEST_PASSPHRASE),
    b: await sideOf("メンバーB", joinedB.member, pageB, OTHER_PASSPHRASE),
    aId: joinedA.id,
    bId: joinedB.id,
  };
}

/**
 * from のスペースで得たトークンを、to のスペースの Cookie の名前で付けたブラウザを返す。
 * 編集者トークンと閲覧トークンを、それぞれ相手側の編集者Cookie・閲覧Cookieの名前に入れる。
 */
function intruder(from: Side, to: Side, swap = false): TestClient {
  const ownerToken = from.owner.cookies.get(keysOf(from.base).owner) ?? "";
  const viewerToken = from.viewer.cookies.get(keysOf(from.base).viewer) ?? "";
  expect(ownerToken).not.toBe("");
  expect(viewerToken).not.toBe("");
  const client = new TestClient(to.base);
  client.cookies.set(keysOf(to.base).owner, swap ? viewerToken : ownerToken);
  client.cookies.set(keysOf(to.base).viewer, swap ? ownerToken : viewerToken);
  return client;
}

type Pair = "メンバーA → メンバーB" | "メンバーA → 管理者" | "管理者 → メンバーA";
const PAIRS: Pair[] = ["メンバーA → メンバーB", "メンバーA → 管理者", "管理者 → メンバーA"];

function pairOf(pair: Pair, sides: { root: Side; a: Side; b: Side }): { from: Side; to: Side } {
  if (pair === "メンバーA → メンバーB") return { from: sides.a, to: sides.b };
  if (pair === "メンバーA → 管理者") return { from: sides.a, to: sides.root };
  return { from: sides.root, to: sides.a };
}

/** 応答に、相手のスペースの中身（URL・宛名・メディアのID）が入っていないこと。 */
function expectNoContentOf(side: Side, text: string): void {
  expect(text).not.toContain(side.page.slug);
  expect(text).not.toContain(side.page.content.recipientName);
  expect(text).not.toContain(side.page.mediaId);
}

describe("スペースの分離：ほかのスペースのトークンでは何もできない", () => {
  describe.each(PAIRS)("%s", (pair) => {
    it.each(OWNER_ONLY_ROUTES)("$name は 401 で、状態は何も変わらず、中身も返らない", async (route) => {
      const sides = await arrange();
      const { from, to } = pairOf(pair, sides);
      const { revision } = await getPage(to.owner);
      const target = { spareMediaId: to.spareMediaId, revision };
      const before = await snapshotBucket();

      for (const client of [intruder(from, to), intruder(from, to, true)]) {
        const response = await client.send(route.method, route.path(target), route.options?.(target));

        expect(response.status).toBe(401);
        const text = await response.text();
        expect(JSON.parse(text)).toEqual({ error: { code: "unauthorized", message: expect.any(String) } });
        expectNoContentOf(to, text);
      }
      expect(await snapshotBucket()).toEqual(before);
    });

    it("ページの内容・回答・メディアは取れない", async () => {
      const sides = await arrange();
      const { from, to } = pairOf(pair, sides);
      const before = await snapshotBucket();

      for (const client of [intruder(from, to), intruder(from, to, true)]) {
        const content = await client.get("/api/view/content");
        expect(content.status).toBe(401);
        const contentText = await content.text();
        expect((JSON.parse(contentText) as { error: { code: string } }).error.code).toBe("locked");
        expectNoContentOf(to, contentText);

        const answer = await client.post("/api/view/answer", { json: { choice: 0 } });
        expect(answer.status).toBe(401);
        expect((await errorOf(answer)).code).toBe("locked");

        for (const mediaId of [to.page.mediaId, to.spareMediaId]) {
          const media = await client.get(`/media/${mediaId}`);
          expect(media.status).toBe(401);
          expect(media.headers.get("Content-Type")).toContain("application/json");
          expect((await errorOf(media)).code).toBe("unauthorized");
        }
      }
      expect(await snapshotBucket()).toEqual(before);
      expect(await recordedAnswer(to.owner)).toBeNull();
    });

    it("自分のスペースの公開URL・合言葉は、相手のスペースでは通らない", async () => {
      const sides = await arrange();
      const { from, to } = pairOf(pair, sides);
      const client = new TestClient(to.base);

      // 自分の公開URLを、相手のスペースで開く
      const opened = await openView(client, from.page.slug);
      expect(opened.status).toBe(404);
      expect((await errorOf(opened)).code).toBe("not_found");
      const unlockedWithOwnSlug = await unlockView(client, from.page.slug, from.passphrase);
      expect(unlockedWithOwnSlug.status).toBe(404);
      expect(client.cookies.size).toBe(0);

      // 自分のスペースのメディアのIDは、相手のスペースには無い（相手の編集者でも取れない）
      const media = await to.owner.get(`/media/${from.page.mediaId}`);
      expect(media.status).toBe(404);
    });
  });

  it("相手の公開URLに、自分のスペースの合言葉を入れても通らない（合言葉がちがうとき）", async () => {
    const { a, b } = await arrange();
    const client = new TestClient(b.base);

    const response = await unlockView(client, b.page.slug, a.passphrase);

    expect(response.status).toBe(401);
    expect((await errorOf(response)).code).toBe("wrong_passphrase");
    expect(client.cookies.size).toBe(0);
  });

  it("自分のスペースのトークンは、自分のスペースでは通る（上の拒否が、トークンの壊れによるものではない）", async () => {
    const sides = await arrange();
    for (const side of [sides.root, sides.a, sides.b]) {
      expect((await side.owner.get("/api/page")).status).toBe(200);
      const content = await side.viewer.get("/api/view/content");
      expect(content.status).toBe(200);
      expect((await content.json<ViewContent>()).content.recipientName).toBe(side.page.content.recipientName);
      const media = await side.viewer.get(`/media/${side.page.mediaId}`);
      expect(media.status).toBe(200);
      expect(new Uint8Array(await media.arrayBuffer())).toEqual(side.page.mediaBytes);
    }
  });
});

describe("スペースの分離：正規の操作は、自分のスペースの外を変えない", () => {
  /** 編集者と閲覧者の、変更を伴う操作を一通り行う。 */
  async function exercise(owner: TestClient, mediaId: string): Promise<void> {
    await saveContent(owner, sampleContent({ recipientName: "書き換えた宛名", moments: [sampleMoment({ mediaId })] }));
    await setAccess(owner, { passphrase: OTHER_PASSPHRASE, hint: TEST_HINT });
    await setPublished(owner, false);
    await setPublished(owner, true);
    const slug = await regenerateSlug(owner);
    const spare = await uploadJpeg(owner, sampleJpegBytes(500));
    expect((await owner.delete(`/api/media/${spare.id}`)).status).toBe(204);

    const viewer = new TestClient(owner.base);
    expect((await openView(viewer, slug)).status).toBe(200);
    expect((await unlockView(viewer, slug, "chigau-aikotoba")).status).toBe(401);
    expect((await unlockView(viewer, slug, OTHER_PASSPHRASE)).status).toBe(200);
    expect((await viewer.get("/api/view/content")).status).toBe(200);
    expect((await viewer.get(`/media/${mediaId}`)).status).toBe(200);
    expect((await viewer.post("/api/view/answer", { json: { choice: 0 } })).status).toBe(200);
    expect(await recordedAnswer(owner)).not.toBeNull();
    expect((await owner.delete("/api/answer")).status).toBe(204);

    expect((await owner.post("/api/auth/logout")).status).toBe(204);
  }

  it("メンバーの操作は、そのスペースの前置きの外のキーを1つも変えない", async () => {
    const { a, aId } = await arrange();
    const before = await snapshotOutside(spacePrefix(aId));

    await exercise(a.owner, a.page.mediaId);
    expect((await a.owner.post("/api/auth/login", { json: { proof: MEMBER_PROOF } })).status).toBe(200);

    expect(await snapshotOutside(spacePrefix(aId))).toEqual(before);
  });

  it("メンバーのスペースの保存物は、内容の前置きと、いまの世代の認証の前置きの下だけにある", async () => {
    const { a, aId } = await arrange();
    await exercise(a.owner, a.page.mediaId);
    const { epoch } = await storedSpace(aId);

    const content = memberContentKeys(aId);
    const auth = memberAuthKeys(aId, epoch);
    const keys = await keysUnder(spacePrefix(aId));
    expect(keys).toContain(content.pageDoc);
    expect(keys).toContain(content.unlockAttempts);
    expect(keys).toContain(content.media(a.page.mediaId));
    expect(keys).toContain(auth.owner);
    for (const key of keys) {
      expect(key.startsWith(`spaces/${aId}/c/`) || key.startsWith(`spaces/${aId}/a/${epoch}/`)).toBe(true);
    }
  });

  it("管理者の操作は、メンバーのスペースと台帳を1つも変えない", async () => {
    const { root } = await arrange();
    const snapshot = async () =>
      (await env.BUCKET.list()).objects
        .filter((object) => object.key.startsWith("spaces/") || object.key.startsWith("admin/"))
        .map((object) => `${object.key} ${object.etag}`)
        .sort();
    const before = await snapshot();

    await exercise(root.owner, root.page.mediaId);
    expect((await root.owner.post("/api/auth/login", { json: { proof: TEST_PROOF } })).status).toBe(200);

    expect(await snapshot()).toEqual(before);
  });
});

describe("1つのブラウザで複数のスペースを開く", () => {
  it("管理者・メンバーA・メンバーBに同じブラウザでログインしても、それぞれ自分のページが開く", async () => {
    const { root, a, b } = await arrange();
    const browser = new TestClient();
    expect((await browser.post("/api/auth/login", { json: { proof: TEST_PROOF } })).status).toBe(200);
    expect((await browser.at(a.base).post("/api/auth/login", { json: { proof: MEMBER_PROOF } })).status).toBe(200);
    expect((await browser.at(b.base).post("/api/auth/login", { json: { proof: SECOND_MEMBER_PROOF } })).status).toBe(200);

    expect([...browser.cookies.keys()].sort()).toEqual([keysOf("").owner, keysOf(a.base).owner, keysOf(b.base).owner].sort());
    for (const side of [root, a, b]) {
      const page = await getPage(browser.at(side.base));
      expect(page.content.recipientName).toBe(side.page.content.recipientName);
      expect(page.slug).toBe(side.page.slug);
    }
  });

  it("メンバーAからログアウトしても、管理者とメンバーBのログインは残る", async () => {
    const { a, b } = await arrange();
    const browser = new TestClient();
    await browser.post("/api/auth/login", { json: { proof: TEST_PROOF } });
    await browser.at(a.base).post("/api/auth/login", { json: { proof: MEMBER_PROOF } });
    await browser.at(b.base).post("/api/auth/login", { json: { proof: SECOND_MEMBER_PROOF } });

    expect((await browser.at(a.base).post("/api/auth/logout")).status).toBe(204);

    expect((await browser.at(a.base).get("/api/page")).status).toBe(401);
    expect((await browser.get("/api/page")).status).toBe(200);
    expect((await browser.at(b.base).get("/api/page")).status).toBe(200);
  });
});

describe("メンバーのスペースの一連の流れ", () => {
  it("内容の保存 → プレビュー → 公開 → URLの作り直し → 閲覧 → 回答 → 回答の確認", async () => {
    const admin = (await preparePage()).owner;
    const { member, base } = await inviteAndJoin(admin);
    const media = await uploadJpeg(member);
    const content = sampleContent({ recipientName: "メンバーの宛名", moments: [sampleMoment({ mediaId: media.id })] });
    await saveContent(member, content);
    await setAccess(member, { passphrase: TEST_PASSPHRASE, hint: TEST_HINT });
    const firstSlug = (await getPage(member)).slug;

    // 公開前：編集者のプレビューだけ開ける
    const preview = await openView(member, firstSlug, true);
    expect(preview.status).toBe(200);
    expect(await preview.json<ViewInfo>()).toEqual({ state: "open", preview: true });
    expect((await member.get("/api/view/content")).status).toBe(200);
    expect((await openView(new TestClient(base), firstSlug)).status).toBe(404);

    // 公開して、URLを作り直す
    await setPublished(member, true);
    const slug = await regenerateSlug(member);
    expect(slug).not.toBe(firstSlug);
    expect((await openView(new TestClient(base), firstSlug)).status).toBe(404);

    // 閲覧者：合言葉 → 内容 → 写真 → 回答
    const viewer = new TestClient(base);
    const opened = await openView(viewer, slug);
    expect(await opened.json<ViewInfo>()).toEqual({ state: "locked", hint: TEST_HINT });
    const unlockedResponse = await unlockView(viewer, slug, TEST_PASSPHRASE);
    expect(unlockedResponse.status).toBe(200);
    const viewCookie = (setCookieLine(unlockedResponse, "mem_s_view") ?? "").split("; ");
    for (const attribute of ["HttpOnly", "Secure", "SameSite=Lax", `Path=${base}`]) expect(viewCookie).toContain(attribute);
    expect(setCookieLine(unlockedResponse, "mem_view")).toBeUndefined();

    const viewed = await viewer.get("/api/view/content");
    expect(viewed.status).toBe(200);
    expect(await viewed.json<ViewContent>()).toEqual({ content, answer: null });
    const photo = await viewer.get(`/media/${media.id}`);
    expect(photo.status).toBe(200);
    expect(new Uint8Array(await photo.arrayBuffer())).toEqual(sampleJpegBytes());
    expect((await viewer.post("/api/view/answer", { json: { choice: 1 } })).status).toBe(200);

    // 編集者：回答を確認できる。管理者のスペースには記録されていない
    expect(await recordedAnswer(member)).toMatchObject({ choice: 1, label: "いいえ" });
    expect(await recordedAnswer(admin)).toBeNull();
  });

  it("合言葉なしのページは、公開URLを開いただけで、そのスペースの閲覧Cookieが出る", async () => {
    const admin = (await preparePage()).owner;
    const { member, base } = await inviteAndJoin(admin);
    const page = await preparePageFor(member, { passphrase: null });
    const viewer = new TestClient(base);

    const opened = await openView(viewer, page.slug);

    expect(opened.status).toBe(200);
    expect(await opened.json<ViewInfo>()).toEqual({ state: "open", preview: false });
    expect((setCookieLine(opened, "mem_s_view") ?? "").split("; ")).toContain(`Path=${base}`);
    expect((await viewer.get("/api/view/content")).status).toBe(200);
  });

  it("メンバーのページを作っても、管理者のページの内容・公開URLは変わらない", async () => {
    const rootPage = await preparePage({ content: { recipientName: "管理者の宛名" } });
    const before: EditorPage = await getPage(rootPage.owner);
    const { member } = await inviteAndJoin(rootPage.owner);
    await preparePageFor(member, { content: { recipientName: "メンバーの宛名" } });

    expect(await getPage(rootPage.owner)).toEqual(before);
    expect((await openView(new TestClient(), rootPage.slug)).status).toBe(200);
  });
});

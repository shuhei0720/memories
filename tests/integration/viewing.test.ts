import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import type { AnswerResponse, ViewContent, ViewInfo } from "../../src/shared/viewing/viewing-api";
import {
  OTHER_PASSPHRASE,
  TEST_HINT,
  TEST_PASSPHRASE,
  TEST_PASSPHRASE_VARIANT,
  WRONG_PASSPHRASE,
} from "../support/api-credentials";
import { errorOf, snapshotBucket, TestClient } from "./support/client";
import { preparePage, regenerateSlug, setAccess, setPublished } from "./support/scenario";
import { openView, recordedAnswer, unlockedViewer, unlockView } from "./support/viewing-scenario";
import { STORAGE_KEYS } from "./support/storage-keys";

const UNKNOWN_SLUG = "unknownslug00000000000";

const getContent = (client: TestClient) => client.get("/api/view/content");
const postAnswer = (client: TestClient, choice: unknown) => client.post("/api/view/answer", { json: { choice } });

describe("閲覧URLを開く（POST /api/view/open）", () => {
  it("合言葉つきの公開ページは locked とヒントだけを返し、内容・宛名・メディアIDを含めない", async () => {
    const page = await preparePage();
    const visitor = new TestClient();

    const response = await openView(visitor, page.slug);

    expect(response.status).toBe(200);
    const text = await response.clone().text();
    expect(await response.json<ViewInfo>()).toEqual({ state: "locked", hint: TEST_HINT });
    expect(text).not.toContain(page.content.recipientName);
    expect(text).not.toContain(page.mediaId);
    expect(visitor.cookies.has("mem_view")).toBe(false);
  });

  it("合言葉なしの公開ページは open を返して閲覧Cookieを発行し、内容が取れるようになる", async () => {
    const page = await preparePage({ passphrase: null });
    const visitor = new TestClient();

    const response = await openView(visitor, page.slug);

    expect(response.status).toBe(200);
    expect(await response.json<ViewInfo>()).toEqual({ state: "open", preview: false });
    expect(visitor.cookies.has("mem_view")).toBe(true);
    expect((await getContent(visitor)).status).toBe(200);
  });

  it("有効な閲覧Cookieがあれば、合言葉つきでも open を返す", async () => {
    const page = await preparePage();
    const viewer = await unlockedViewer(page.slug);

    const response = await openView(viewer, page.slug);

    expect(await response.json<ViewInfo>()).toEqual({ state: "open", preview: false });
  });

  it("存在しない slug と非公開ページは、どちらも同じ 404 を返す", async () => {
    const page = await preparePage({ published: false });
    const visitor = new TestClient();

    const unknown = await openView(visitor, UNKNOWN_SLUG);
    const unpublished = await openView(visitor, page.slug);

    expect(unknown.status).toBe(404);
    expect(unpublished.status).toBe(404);
    expect(await errorOf(unpublished)).toEqual(await errorOf(unknown));
  });

  it("ページがまだ1つも無くても 404 を返す", async () => {
    expect((await openView(new TestClient(), UNKNOWN_SLUG)).status).toBe(404);
  });

  it("編集者がプレビューを指定すると、非公開でも open・preview:true を返し、閲覧Cookieは発行しない", async () => {
    const page = await preparePage({ published: false });

    const response = await openView(page.owner, page.slug, true);

    expect(response.status).toBe(200);
    expect(await response.json<ViewInfo>()).toEqual({ state: "open", preview: true });
    expect(page.owner.cookies.has("mem_view")).toBe(false);
  });

  it("編集者でも、プレビューを指定しなければ通常の閲覧者として扱う（非公開は404、合言葉つきは locked）", async () => {
    const unpublished = await preparePage({ published: false });
    expect((await openView(unpublished.owner, unpublished.slug)).status).toBe(404);
  });

  it("編集者でも、プレビューを指定しなければ合言葉つきの公開ページは locked になる", async () => {
    const page = await preparePage();
    expect(await (await openView(page.owner, page.slug)).json<ViewInfo>()).toEqual({ state: "locked", hint: TEST_HINT });
  });

  it("編集者でない人がプレビューを指定しても、通常の閲覧者として扱う", async () => {
    const unpublished = await preparePage({ published: false });
    expect((await openView(new TestClient(), unpublished.slug, true)).status).toBe(404);
  });

  it("編集者でない人がプレビューを指定しても、合言葉つきの公開ページは locked のまま", async () => {
    const page = await preparePage();
    const response = await openView(new TestClient(), page.slug, true);
    expect(await response.json<ViewInfo>()).toEqual({ state: "locked", hint: TEST_HINT });
  });

  it("編集者のプレビューでも、slug が違えば 404", async () => {
    const page = await preparePage();
    expect((await openView(page.owner, UNKNOWN_SLUG, true)).status).toBe(404);
  });

  it("slug のない本文・形式の違う本文は 400", async () => {
    await preparePage();
    const visitor = new TestClient();
    expect((await visitor.post("/api/view/open", { json: {} })).status).toBe(400);
    expect((await visitor.post("/api/view/open", { json: { slug: 123 } })).status).toBe(400);
  });

  it("自サイト以外の Origin からは 403", async () => {
    const page = await preparePage({ passphrase: null });
    const response = await new TestClient().post("/api/view/open", { json: { slug: page.slug }, origin: "https://evil.example" });
    expect(response.status).toBe(403);
  });
});

describe("合言葉で開く（POST /api/view/unlock）", () => {
  it("正しい合言葉で open を返し、HttpOnly・Secure・SameSite=Lax の閲覧Cookieを発行する", async () => {
    const page = await preparePage();
    const visitor = new TestClient();

    const response = await unlockView(visitor, page.slug, TEST_PASSPHRASE);

    expect(response.status).toBe(200);
    expect(await response.json<ViewInfo>()).toEqual({ state: "open", preview: false });
    const cookie = response.headers.getSetCookie().find((line) => line.startsWith("mem_view=")) ?? "";
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("Secure");
    expect(cookie).toContain("SameSite=Lax");
    expect(cookie).toContain("Path=/");
  });

  it("全角・大文字・空白のちがいは区別しない", async () => {
    const page = await preparePage();
    expect((await unlockView(new TestClient(), page.slug, TEST_PASSPHRASE_VARIANT)).status).toBe(200);
  });

  it("誤った合言葉は 401 で、残りの回数を返し、閲覧Cookieを発行しない", async () => {
    const page = await preparePage();
    const visitor = new TestClient();

    const response = await unlockView(visitor, page.slug, WRONG_PASSPHRASE);

    expect(response.status).toBe(401);
    expect(await errorOf(response)).toMatchObject({ code: "wrong_passphrase", remainingAttempts: 9 });
    expect(visitor.cookies.has("mem_view")).toBe(false);
    expect((await getContent(visitor)).status).toBe(401);
  });

  it("空文字・空白だけの合言葉では開かない", async () => {
    const page = await preparePage();
    for (const passphrase of ["", "   ", "　"]) {
      const response = await unlockView(new TestClient(), page.slug, passphrase);
      expect(response.status).not.toBe(200);
    }
  });

  it("10回試すと、11回目は正しい合言葉でも 429 になり、待ち時間を返す", async () => {
    const page = await preparePage();
    const visitor = new TestClient();
    for (let attempt = 0; attempt < 10; attempt += 1) {
      expect((await unlockView(visitor, page.slug, WRONG_PASSPHRASE)).status).toBe(401);
    }

    const response = await unlockView(visitor, page.slug, TEST_PASSPHRASE);

    expect(response.status).toBe(429);
    const error = await errorOf(response);
    expect(error.code).toBe("too_many_attempts");
    expect(error.retryAfterSec).toBeGreaterThan(0);
    expect(error.retryAfterSec).toBeLessThanOrEqual(300);
  });

  it("上限に達した後に合言葉を変更すると、新しい合言葉ですぐ開ける", async () => {
    const page = await preparePage();
    const visitor = new TestClient();
    for (let attempt = 0; attempt < 10; attempt += 1) await unlockView(visitor, page.slug, WRONG_PASSPHRASE);
    expect((await unlockView(visitor, page.slug, TEST_PASSPHRASE)).status).toBe(429);

    await setAccess(page.owner, { passphrase: OTHER_PASSPHRASE, hint: "" });

    expect((await unlockView(visitor, page.slug, OTHER_PASSPHRASE)).status).toBe(200);
  });

  it("誤った合言葉を30本同時に送っても、照合まで進むのは高々10本で、残りは 429 になる", async () => {
    const page = await preparePage();

    const responses = await Promise.all(
      Array.from({ length: 30 }, () => unlockView(new TestClient(), page.slug, WRONG_PASSPHRASE)),
    );

    const statuses = responses.map((response) => response.status);
    expect(statuses.filter((status) => status === 200)).toHaveLength(0);
    expect(statuses.filter((status) => status === 401).length).toBeLessThanOrEqual(10);
    expect(statuses.every((status) => status === 401 || status === 429)).toBe(true);
  });

  it("存在しない slug と非公開ページは 404 で、試行回数を数えない", async () => {
    const page = await preparePage({ published: false });
    const before = await snapshotBucket();

    expect((await unlockView(new TestClient(), UNKNOWN_SLUG, TEST_PASSPHRASE)).status).toBe(404);
    expect((await unlockView(new TestClient(), page.slug, TEST_PASSPHRASE)).status).toBe(404);
    expect(await snapshotBucket()).toEqual(before);
  });

  it("合言葉なしのページは、どんな合言葉でも open になる（試行回数を数えない）", async () => {
    const page = await preparePage({ passphrase: null });
    const visitor = new TestClient();

    const response = await unlockView(visitor, page.slug, "anything");

    expect(response.status).toBe(200);
    expect(visitor.cookies.has("mem_view")).toBe(true);
    expect(await env.BUCKET.head(STORAGE_KEYS.unlockAttempts)).toBeNull();
  });
});

describe("内容の取得（GET /api/view/content）", () => {
  it("合言葉を通った閲覧者は、内容と回答の状態を取得できる", async () => {
    const page = await preparePage();
    const viewer = await unlockedViewer(page.slug);

    const response = await getContent(viewer);

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toContain("no-store");
    expect(await response.json<ViewContent>()).toEqual({ content: page.content, answer: null });
  });

  it("Cookieなしは 401 locked で、本文に内容・宛名・メディアIDを含めない", async () => {
    const page = await preparePage();

    const response = await getContent(new TestClient());

    expect(response.status).toBe(401);
    const text = await response.clone().text();
    expect((await errorOf(response)).code).toBe("locked");
    expect(text).not.toContain(page.content.recipientName);
    expect(text).not.toContain(page.mediaId);
  });

  it("非公開ページは、閲覧Cookieがあっても 404", async () => {
    const page = await preparePage();
    const viewer = await unlockedViewer(page.slug);
    await setPublished(page.owner, false);

    expect((await getContent(viewer)).status).toBe(404);
  });

  it("編集者は、非公開でも合言葉つきでも内容を取得できる（プレビュー用）", async () => {
    const page = await preparePage({ published: false });
    expect((await getContent(page.owner)).status).toBe(200);
  });

  it("合言葉を変更すると、発行済みの閲覧Cookieでは 401 になり、新しい合言葉で開き直せば取れる", async () => {
    const page = await preparePage();
    const viewer = await unlockedViewer(page.slug);

    await setAccess(page.owner, { passphrase: OTHER_PASSPHRASE, hint: "" });

    expect((await getContent(viewer)).status).toBe(401);
    expect((await unlockView(viewer, page.slug, OTHER_PASSPHRASE)).status).toBe(200);
    expect((await getContent(viewer)).status).toBe(200);
  });

  it("合言葉をなくして付け直しても、以前の閲覧Cookieでは 401 になる", async () => {
    const page = await preparePage();
    const viewer = await unlockedViewer(page.slug);

    await setAccess(page.owner, { passphrase: null, hint: "" });
    await setAccess(page.owner, { passphrase: TEST_PASSPHRASE, hint: "" });

    expect((await getContent(viewer)).status).toBe(401);
  });

  it("URLを作り直すと、発行済みの閲覧Cookieでは 401 になる", async () => {
    const page = await preparePage();
    const viewer = await unlockedViewer(page.slug);

    const newSlug = await regenerateSlug(page.owner);

    expect((await getContent(viewer)).status).toBe(401);
    expect((await openView(viewer, page.slug)).status).toBe(404);
    expect((await unlockView(viewer, newSlug, TEST_PASSPHRASE)).status).toBe(200);
    expect((await getContent(viewer)).status).toBe(200);
  });

  it("ヒントだけを変えても、発行済みの閲覧Cookieは有効なまま", async () => {
    const page = await preparePage();
    const viewer = await unlockedViewer(page.slug);

    await setAccess(page.owner, { hint: "あたらしいヒント" });

    expect((await getContent(viewer)).status).toBe(200);
  });

  it("閲覧トークンを編集者Cookieの名前で送っても、編集者としては扱わない", async () => {
    const page = await preparePage();
    const viewer = await unlockedViewer(page.slug);
    await setPublished(page.owner, false);
    const forged = new TestClient();
    forged.cookies.set("mem_owner", viewer.cookies.get("mem_view") ?? "");

    expect((await getContent(forged)).status).toBe(404);
    expect((await forged.get("/api/answer")).status).toBe(401);
  });
});

describe("回答（POST /api/view/answer）", () => {
  it("閲覧者の回答が、選んだ番号・その時点の文言・日時つきで記録される", async () => {
    const page = await preparePage();
    const viewer = await unlockedViewer(page.slug);

    const response = await postAnswer(viewer, 1);

    expect(response.status).toBe(200);
    const { answer } = await response.json<AnswerResponse>();
    expect(answer).toEqual({ choice: 1, label: page.content.question.answers[1], answeredAt: expect.any(String) });
    expect(Number.isNaN(Date.parse(answer.answeredAt))).toBe(false);
    expect(await recordedAnswer(page.owner)).toEqual(answer);
    expect((await (await getContent(viewer)).json<ViewContent>()).answer).toEqual(answer);
  });

  it("2回目以降の回答は記録を変えず、最初の記録を返す", async () => {
    const page = await preparePage();
    const viewer = await unlockedViewer(page.slug);
    const first = (await (await postAnswer(viewer, 0)).json<AnswerResponse>()).answer;

    const second = await postAnswer(viewer, 1);

    expect(second.status).toBe(200);
    expect((await second.json<AnswerResponse>()).answer).toEqual(first);
    expect(await recordedAnswer(page.owner)).toEqual(first);
  });

  it("異なる回答を2本同時に送っても、記録は1件で、どちらにも同じ記録を返す", async () => {
    const page = await preparePage();
    const viewer = await unlockedViewer(page.slug);

    const [a, b] = await Promise.all([postAnswer(viewer, 0), postAnswer(viewer, 1)]);

    expect([a.status, b.status]).toEqual([200, 200]);
    const first = (await a.json<AnswerResponse>()).answer;
    expect((await b.json<AnswerResponse>()).answer).toEqual(first);
    expect(await recordedAnswer(page.owner)).toEqual(first);
  });

  it("範囲外・整数でない・欠けている choice は 400 で、記録されない", async () => {
    const page = await preparePage();
    const viewer = await unlockedViewer(page.slug);

    for (const choice of [2, -1, 0.5, "0", null, undefined]) {
      const response = await postAnswer(viewer, choice);
      expect(response.status).toBe(400);
      expect((await errorOf(response)).code).toBe("invalid_choice");
    }
    expect(await recordedAnswer(page.owner)).toBeNull();
  });

  it("合言葉を通っていなければ 401 で、記録されない", async () => {
    const page = await preparePage();

    const response = await postAnswer(new TestClient(), 0);

    expect(response.status).toBe(401);
    expect((await errorOf(response)).code).toBe("locked");
    expect(await recordedAnswer(page.owner)).toBeNull();
  });

  it("編集者セッションだけでは 401 で、記録されない（プレビューの回答を記録しない）", async () => {
    const page = await preparePage();

    const response = await postAnswer(page.owner, 0);

    expect(response.status).toBe(401);
    expect(await recordedAnswer(page.owner)).toBeNull();
  });

  it("編集者の端末でも、合言葉を通って閲覧Cookieを得ていれば記録される", async () => {
    const page = await preparePage();
    expect((await unlockView(page.owner, page.slug, TEST_PASSPHRASE)).status).toBe(200);

    expect((await postAnswer(page.owner, 0)).status).toBe(200);
    expect(await recordedAnswer(page.owner)).toMatchObject({ choice: 0 });
  });

  it("非公開ページでは、閲覧Cookieがあっても編集者でも 404 で、記録されない", async () => {
    const page = await preparePage();
    const viewer = await unlockedViewer(page.slug);
    await setPublished(page.owner, false);

    expect((await postAnswer(viewer, 0)).status).toBe(404);
    expect((await postAnswer(page.owner, 0)).status).toBe(404);
    expect(await recordedAnswer(page.owner)).toBeNull();
  });

  it("問いかけのないページでは、どの choice も 400", async () => {
    const page = await preparePage({ content: { question: { lead: "", text: "", answers: [] } } });
    const viewer = await unlockedViewer(page.slug);
    expect((await postAnswer(viewer, 0)).status).toBe(400);
  });

  it("合言葉やURLを変えても、記録済みの回答は消えない", async () => {
    const page = await preparePage();
    const viewer = await unlockedViewer(page.slug);
    const first = (await (await postAnswer(viewer, 0)).json<AnswerResponse>()).answer;

    await setAccess(page.owner, { passphrase: OTHER_PASSPHRASE, hint: "" });
    await regenerateSlug(page.owner);

    expect(await recordedAnswer(page.owner)).toEqual(first);
  });
});

describe("回答の確認と消去（GET / DELETE /api/answer）", () => {
  it("回答がなければ null を返す", async () => {
    const page = await preparePage();
    expect(await recordedAnswer(page.owner)).toBeNull();
  });

  it("記録を消すと未回答に戻り、次の回答が新しく記録される", async () => {
    const page = await preparePage();
    const viewer = await unlockedViewer(page.slug);
    await postAnswer(viewer, 0);

    const response = await page.owner.delete("/api/answer");

    expect(response.status).toBe(204);
    expect(await recordedAnswer(page.owner)).toBeNull();
    expect((await (await postAnswer(viewer, 1)).json<AnswerResponse>()).answer.choice).toBe(1);
  });

  it("記録がなくても、消去は 204 を返す", async () => {
    const page = await preparePage();
    expect((await page.owner.delete("/api/answer")).status).toBe(204);
  });

  it("編集者でなければ、確認も消去も 401 で、記録は残る", async () => {
    const page = await preparePage();
    const viewer = await unlockedViewer(page.slug);
    await postAnswer(viewer, 0);

    expect((await viewer.get("/api/answer")).status).toBe(401);
    expect((await viewer.delete("/api/answer")).status).toBe(401);
    expect((await new TestClient().delete("/api/answer")).status).toBe(401);
    expect(await recordedAnswer(page.owner)).toMatchObject({ choice: 0 });
  });
});

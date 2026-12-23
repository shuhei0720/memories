import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import type { AnswerResponse, ViewContent, ViewInfo } from "../../src/shared/viewing/viewing-api";
import { OTHER_PASSPHRASE, TEST_HINT, TEST_PASSPHRASE } from "../support/api-credentials";
import { sampleJpegBytes } from "../support/sample-media";
import { setCookieLine, TestClient } from "./support/client";
import { preparePage, setAccess, setPublished, uploadJpeg, type PreparedPage } from "./support/scenario";
import { STORAGE_KEYS } from "./support/storage-keys";
import { openView, recordedAnswer, unlockedViewer } from "./support/viewing-scenario";

/**
 * 「ページの状態 × 主体ごとの応答」の表（プラン 3.4）を、マスごとに確かめる。
 * 拒否のマスでは、状態コードに加えて「内容が応答に含まれない」「回答が記録されない」ことまで見る。
 */

type PageState = "非公開" | "公開・合言葉なし" | "公開・合言葉あり";

/**
 * 閲覧Cookie / 有効な閲覧Cookie: 公開中に発行され、現在のページに結び付いているもの
 * 失効した閲覧Cookie: 発行後に合言葉が変更されたもの
 */
type Principal = "Cookieなし" | "閲覧Cookie" | "失効した閲覧Cookie" | "有効な閲覧Cookie" | "編集者Cookieのみ";

type OpenOutcome = "404" | "locked" | "open" | "open（閲覧Cookie発行）" | "open・preview:true";

type Row = {
  open: OpenOutcome;
  "open（preview指定）": OpenOutcome;
  content: "404" | "401" | "200";
  answer: "404" | "401（記録しない）" | "200（記録）";
  media: "401" | "200" | "200（参照中のみ）";
};

const OPERATIONS = ["open", "open（preview指定）", "content", "answer", "media"] as const;

const HIDDEN: Row = { open: "404", "open（preview指定）": "404", content: "404", answer: "404", media: "401" };
const LOCKED: Row = {
  open: "locked",
  "open（preview指定）": "locked",
  content: "401",
  answer: "401（記録しない）",
  media: "401",
};
const VIEWABLE: Row = {
  open: "open",
  "open（preview指定）": "open",
  content: "200",
  answer: "200（記録）",
  media: "200（参照中のみ）",
};

const MATRIX: [PageState, Principal, Row][] = [
  ["非公開", "Cookieなし", HIDDEN],
  ["非公開", "閲覧Cookie", HIDDEN],
  [
    "非公開",
    "編集者Cookieのみ",
    { open: "404", "open（preview指定）": "open・preview:true", content: "200", answer: "404", media: "200" },
  ],
  [
    "公開・合言葉なし",
    "Cookieなし",
    {
      open: "open（閲覧Cookie発行）",
      "open（preview指定）": "open（閲覧Cookie発行）",
      content: "401",
      answer: "401（記録しない）",
      media: "401",
    },
  ],
  ["公開・合言葉あり", "Cookieなし", LOCKED],
  ["公開・合言葉あり", "失効した閲覧Cookie", LOCKED],
  ["公開・合言葉なし", "有効な閲覧Cookie", VIEWABLE],
  ["公開・合言葉あり", "有効な閲覧Cookie", VIEWABLE],
  [
    "公開・合言葉あり",
    "編集者Cookieのみ",
    {
      open: "locked",
      "open（preview指定）": "open・preview:true",
      content: "200",
      answer: "401（記録しない）",
      media: "200",
    },
  ],
];

type Scene = {
  page: PreparedPage;
  /** 表の「主体」にあたるブラウザ。 */
  actor: TestClient;
  /** アップロード済みだが、ページが参照していないメディア。 */
  spareMediaId: string;
};

const SPARE_BYTES = sampleJpegBytes(321);

/** 公開中のページを通常の手順で開いて、閲覧Cookieを得たブラウザ。 */
async function viewerOf(page: PreparedPage, state: PageState): Promise<TestClient> {
  if (state !== "公開・合言葉なし") return unlockedViewer(page.slug);
  const viewer = new TestClient();
  expect((await openView(viewer, page.slug)).status).toBe(200);
  expect(viewer.cookies.has("mem_view")).toBe(true);
  return viewer;
}

async function actorOf(principal: Principal, page: PreparedPage, state: PageState): Promise<TestClient> {
  switch (principal) {
    case "Cookieなし":
      return new TestClient();
    case "閲覧Cookie":
    case "有効な閲覧Cookie":
      return viewerOf(page, state);
    case "失効した閲覧Cookie": {
      const viewer = await viewerOf(page, state);
      // 合言葉を変えると、発行済みの閲覧Cookieは現在のページに結び付かなくなる
      await setAccess(page.owner, { passphrase: OTHER_PASSPHRASE, hint: TEST_HINT });
      return viewer;
    }
    case "編集者Cookieのみ": {
      const ownerOnly = new TestClient();
      ownerOnly.cookies.set("mem_owner", page.owner.cookies.get("mem_owner") ?? "");
      return ownerOnly;
    }
  }
}

/** 表の1行分の状況を作る。閲覧Cookieは公開中にしか得られないので、主体を用意してから非公開にする。 */
async function arrange(state: PageState, principal: Principal): Promise<Scene> {
  const page = await preparePage({ passphrase: state === "公開・合言葉なし" ? null : TEST_PASSPHRASE });
  const spare = await uploadJpeg(page.owner, SPARE_BYTES);
  const actor = await actorOf(principal, page, state);
  if (state === "非公開") await setPublished(page.owner, false);
  return { page, actor, spareMediaId: spare.id };
}

/** ページの内容・宛名・メディアIDなど、通していない相手への応答に現れてはならない文字列。 */
function contentMarkers({ page, spareMediaId }: Scene): string[] {
  const { content } = page;
  return [
    content.recipientName,
    content.senderName,
    content.opening.title,
    content.letter.signature,
    content.question.text,
    content.finale.title,
    page.mediaId,
    spareMediaId,
  ];
}

async function expectNoAnswerRecorded(): Promise<void> {
  expect(await env.BUCKET.head(STORAGE_KEYS.answer)).toBeNull();
}

/** 拒否の応答: 共通形式のエラーだけで、内容もヒントも含まず、閲覧Cookieも発行しない。 */
async function expectDenied(response: Response, status: number, code: string, scene: Scene): Promise<void> {
  expect(response.status).toBe(status);
  const text = await response.text();
  expect(JSON.parse(text)).toEqual({ error: { code, message: expect.any(String) } });
  for (const marker of [...contentMarkers(scene), TEST_HINT]) expect(text).not.toContain(marker);
  expect(setCookieLine(response, "mem_view")).toBeUndefined();
}

async function verifyOpen(scene: Scene, expected: OpenOutcome, preview: boolean): Promise<void> {
  const response = await openView(scene.actor, scene.page.slug, preview ? true : undefined);
  if (expected === "404") {
    await expectDenied(response, 404, "not_found", scene);
    return;
  }

  expect(response.status).toBe(200);
  const text = await response.text();
  const info = JSON.parse(text) as ViewInfo;
  // open も locked も状態を返すだけで、内容は含めない
  for (const marker of contentMarkers(scene)) expect(text).not.toContain(marker);
  switch (expected) {
    case "locked":
      expect(info).toEqual({ state: "locked", hint: TEST_HINT });
      expect(setCookieLine(response, "mem_view")).toBeUndefined();
      // 閲覧できるようにはなっていない
      expect((await new TestClient().get("/api/view/content")).status).toBe(401);
      return;
    case "open":
      expect(info).toEqual({ state: "open", preview: false });
      return;
    case "open（閲覧Cookie発行）":
      expect(info).toEqual({ state: "open", preview: false });
      expect(setCookieLine(response, "mem_view")).toBeDefined();
      expect((await scene.actor.get("/api/view/content")).status).toBe(200);
      return;
    case "open・preview:true":
      expect(info).toEqual({ state: "open", preview: true });
      expect(setCookieLine(response, "mem_view")).toBeUndefined();
      return;
  }
}

async function verifyContent(scene: Scene, expected: Row["content"]): Promise<void> {
  const response = await scene.actor.get("/api/view/content");
  switch (expected) {
    case "404":
      return expectDenied(response, 404, "not_found", scene);
    case "401":
      return expectDenied(response, 401, "locked", scene);
    case "200":
      expect(response.status).toBe(200);
      expect(await response.json<ViewContent>()).toEqual({ content: scene.page.content, answer: null });
      return;
  }
}

async function verifyAnswer(scene: Scene, expected: Row["answer"]): Promise<void> {
  const response = await scene.actor.post("/api/view/answer", { json: { choice: 0 } });
  switch (expected) {
    case "404":
      return expectDenied(response, 404, "not_found", scene);
    case "401（記録しない）":
      return expectDenied(response, 401, "locked", scene);
    case "200（記録）": {
      expect(response.status).toBe(200);
      const { answer } = await response.json<AnswerResponse>();
      expect(answer).toEqual({
        choice: 0,
        label: scene.page.content.question.answers[0],
        answeredAt: expect.any(String),
      });
      expect(await recordedAnswer(scene.page.owner)).toEqual(answer);
      return;
    }
  }
}

async function verifyMedia(scene: Scene, expected: Row["media"]): Promise<void> {
  const referenced = await scene.actor.get(`/media/${scene.page.mediaId}`);
  const spare = await scene.actor.get(`/media/${scene.spareMediaId}`);
  if (expected === "401") {
    await expectDenied(referenced, 401, "unauthorized", scene);
    await expectDenied(spare, 401, "unauthorized", scene);
    return;
  }

  expect(referenced.status).toBe(200);
  expect(new Uint8Array(await referenced.arrayBuffer())).toEqual(scene.page.mediaBytes);
  if (expected === "200（参照中のみ）") {
    await expectDenied(spare, 404, "not_found", scene);
    return;
  }
  expect(spare.status).toBe(200);
  expect(new Uint8Array(await spare.arrayBuffer())).toEqual(SPARE_BYTES);
}

describe.each(MATRIX)("%s × %s", (state, principal, row) => {
  it.each(OPERATIONS.map((operation) => [operation, row[operation]] as const))("%s → %s", async (operation) => {
    const scene = await arrange(state, principal);

    switch (operation) {
      case "open":
        await verifyOpen(scene, row.open, false);
        break;
      case "open（preview指定）":
        await verifyOpen(scene, row["open（preview指定）"], true);
        break;
      case "content":
        await verifyContent(scene, row.content);
        break;
      case "answer":
        await verifyAnswer(scene, row.answer);
        break;
      case "media":
        await verifyMedia(scene, row.media);
        break;
    }

    // 回答が残るのは「200（記録）」のマスだけ
    if (!(operation === "answer" && row.answer === "200（記録）")) await expectNoAnswerRecorded();
  });
});

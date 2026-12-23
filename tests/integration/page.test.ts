import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import type { EditorPage, SaveContentResponse } from "../../src/shared/page/page-api";
import { emptyPageContent } from "../../src/shared/page/page-content";
import {
  OTHER_PASSPHRASE,
  TEST_HINT,
  TEST_PASSPHRASE,
  TEST_PASSPHRASE_VARIANT,
} from "../support/api-credentials";
import { sampleContent, sampleMoment } from "../support/sample-content";
import { errorOf, snapshotBucket } from "./support/client";
import {
  currentGateId,
  getPage,
  regenerateSlug,
  saveContent,
  setAccess,
  setPublished,
  setUpOwner,
} from "./support/scenario";
import { STORAGE_KEYS } from "./support/storage-keys";

const SLUG_FORMAT = /^[a-z0-9]{22}$/;

async function storedPageDocText(): Promise<string> {
  const object = await env.BUCKET.get(STORAGE_KEYS.pageDoc);
  if (object === null) throw new Error("ページ文書が保存されていない");
  return object.text();
}

describe("ページの取得と初回作成", () => {
  it("初回の取得で、空・非公開・合言葉なしのページができ、slug が形式どおりになる", async () => {
    const owner = await setUpOwner();
    const page = await getPage(owner);

    expect(page).toEqual({
      revision: 0,
      slug: expect.stringMatching(SLUG_FORMAT),
      published: false,
      passphraseSet: false,
      passphraseHint: "",
      content: emptyPageContent(),
      updatedAt: expect.any(String),
    });
    expect(Number.isNaN(Date.parse(page.updatedAt))).toBe(false);
  });

  it("2回目の取得でも同じ slug が返り、文書は書き換わらない", async () => {
    const owner = await setUpOwner();
    const first = await getPage(owner);
    const before = await snapshotBucket();

    expect(await getPage(owner)).toEqual(first);
    expect(await snapshotBucket()).toEqual(before);
  });

  it("初回の取得を2本並行しても、同じ slug が返る", async () => {
    const owner = await setUpOwner();
    const [a, b] = await Promise.all([owner.get("/api/page"), owner.get("/api/page")]);
    expect([a.status, b.status]).toEqual([200, 200]);
    const [first, second] = [await a.json<EditorPage>(), await b.json<EditorPage>()];

    expect(first.slug).toMatch(SLUG_FORMAT);
    expect(second.slug).toBe(first.slug);
    expect((await getPage(owner)).slug).toBe(first.slug);
  });

  it("保存済みの文書が壊れているときは 500 にし、空のページで作り直さない", async () => {
    const owner = await setUpOwner();
    const broken = JSON.stringify({ schemaVersion: 1, slug: "x" });
    await env.BUCKET.put(STORAGE_KEYS.pageDoc, broken);

    const response = await owner.get("/api/page");
    expect(response.status).toBe(500);
    expect((await errorOf(response)).code).toBe("internal_error");
    const save = await owner.put("/api/page/content", { json: { baseRevision: 0, content: sampleContent({ moments: [] }) } });
    expect(save.status).toBe(500);
    expect(await storedPageDocText()).toBe(broken);
  });
});

describe("内容の保存", () => {
  it("保存すると revision が1増え、再取得で同じ内容が返る", async () => {
    const owner = await setUpOwner();
    const content = sampleContent();

    const response = await owner.put("/api/page/content", { json: { baseRevision: 0, content } });
    expect(response.status).toBe(200);
    const saved = await response.json<SaveContentResponse>();
    expect(saved).toEqual({ revision: 1, updatedAt: expect.any(String) });

    const page = await getPage(owner);
    expect(page.revision).toBe(1);
    expect(page.content).toEqual(content);
    expect(page.updatedAt).toBe(saved.updatedAt);

    const next = await saveContent(owner, sampleContent({ recipientName: "テスト宛名2" }));
    expect(next.revision).toBe(2);
    expect((await getPage(owner)).content.recipientName).toBe("テスト宛名2");
  });

  it("古い baseRevision は 409 revision_conflict で、現在の revision が分かり、内容は変わらない", async () => {
    const owner = await setUpOwner();
    await saveContent(owner, sampleContent({ recipientName: "先に保存した宛名" }));
    await saveContent(owner, sampleContent({ recipientName: "次に保存した宛名" }));
    const before = await snapshotBucket();

    const response = await owner.put("/api/page/content", {
      json: { baseRevision: 0, content: sampleContent({ recipientName: "古い画面からの宛名" }) },
    });
    expect(response.status).toBe(409);
    expect(await errorOf(response)).toMatchObject({ code: "revision_conflict", currentRevision: 2 });

    expect(await snapshotBucket()).toEqual(before);
    expect((await getPage(owner)).content.recipientName).toBe("次に保存した宛名");
  });

  it("応答だけが失われた保存の再送（同じ baseRevision・同じ内容）は成功として扱い、revision は増えない", async () => {
    const owner = await setUpOwner();
    const content = sampleContent();
    const first = await owner.put("/api/page/content", { json: { baseRevision: 0, content } });
    expect(first.status).toBe(200);
    const saved = await first.json<SaveContentResponse>();
    const before = await snapshotBucket();

    const resent = await owner.put("/api/page/content", { json: { baseRevision: 0, content } });
    expect(resent.status).toBe(200);
    expect(await resent.json()).toEqual(saved);
    expect(await snapshotBucket()).toEqual(before);
    expect((await getPage(owner)).revision).toBe(1);
  });

  it("同じ baseRevision でも内容が違う再送は 409", async () => {
    const owner = await setUpOwner();
    await owner.put("/api/page/content", { json: { baseRevision: 0, content: sampleContent() } });

    const response = await owner.put("/api/page/content", {
      json: { baseRevision: 0, content: sampleContent({ recipientName: "別の宛名" }) },
    });
    expect(response.status).toBe(409);
    expect(await errorOf(response)).toMatchObject({ code: "revision_conflict", currentRevision: 1 });
    expect((await getPage(owner)).content.recipientName).toBe("テスト宛名");
  });

  it.each([
    ["caption が141字", { baseRevision: 0, content: sampleContent({ moments: [sampleMoment({ caption: "あ".repeat(141) })] }) }],
    ["mediaId の形式違反", { baseRevision: 0, content: sampleContent({ moments: [sampleMoment({ mediaId: "../auth/owner.json" })] }) }],
    ["答えが3件", { baseRevision: 0, content: sampleContent({ question: { lead: "", text: "テスト", answers: ["一", "二", "三"] } }) }],
    ["content がない", { baseRevision: 0 }],
    ["baseRevision がない", { content: sampleContent() }],
  ])("上限超過・形式違反（%s）は 400 invalid_content で、保存されない", async (_label, body) => {
    const owner = await setUpOwner();
    await getPage(owner);
    const before = await snapshotBucket();

    const response = await owner.put("/api/page/content", { json: body });
    expect(response.status).toBe(400);
    expect((await errorOf(response)).code).toBe("invalid_content");
    expect(await snapshotBucket()).toEqual(before);
  });

  it("caption 140字ちょうどは保存できる", async () => {
    const owner = await setUpOwner();
    const content = sampleContent({ moments: [sampleMoment({ caption: "あ".repeat(140) })] });
    const response = await owner.put("/api/page/content", { json: { baseRevision: 0, content } });
    expect(response.status).toBe(200);
    expect((await getPage(owner)).content).toEqual(content);
  });
});

describe("合言葉とヒント", () => {
  it("合言葉を設定しても、応答・編集画面向けの取得・保存文書のどこにも合言葉そのものが含まれない", async () => {
    const owner = await setUpOwner();
    const response = await owner.put("/api/page/access", { json: { passphrase: TEST_PASSPHRASE_VARIANT, hint: TEST_HINT } });

    expect(response.status).toBe(200);
    const responseText = await response.text();
    expect(JSON.parse(responseText)).toEqual({ passphraseSet: true, passphraseHint: TEST_HINT });

    const pageText = await (await owner.get("/api/page")).text();
    const storedText = await storedPageDocText();
    // 入力そのもの（表記ゆれ込み）も、正規化した後の合言葉も残っていない
    for (const text of [responseText, pageText, storedText]) {
      expect(text).not.toContain(TEST_PASSPHRASE_VARIANT);
      expect(text).not.toContain(TEST_PASSPHRASE_VARIANT.trim());
      expect(text.toLowerCase()).not.toContain(TEST_PASSPHRASE);
    }
    expect(JSON.parse(pageText)).toMatchObject({ passphraseSet: true, passphraseHint: TEST_HINT });
    expect(JSON.parse(pageText)).not.toHaveProperty("passphrase");
    expect(JSON.parse(pageText)).not.toHaveProperty("gateId");
  });

  it.each([
    ["空文字", ""],
    ["半角空白だけ", "   "],
    ["全角空白だけ", "　　"],
  ])("%s の合言葉は 400 invalid_input で、設定は変わらない", async (_label, passphrase) => {
    const owner = await setUpOwner();
    await setAccess(owner, { passphrase: TEST_PASSPHRASE, hint: TEST_HINT });
    const before = await snapshotBucket();

    const response = await owner.put("/api/page/access", { json: { passphrase, hint: "別のヒント" } });
    expect(response.status).toBe(400);
    expect((await errorOf(response)).code).toBe("invalid_input");
    expect(await snapshotBucket()).toEqual(before);
  });

  it("ヒントは60字まで保存でき、61字は 400 invalid_input", async () => {
    const owner = await setUpOwner();
    const sixty = "ひ".repeat(60);
    expect(await setAccess(owner, { hint: sixty })).toEqual({ passphraseSet: false, passphraseHint: sixty });

    const response = await owner.put("/api/page/access", { json: { hint: "ひ".repeat(61) } });
    expect(response.status).toBe(400);
    expect((await errorOf(response)).code).toBe("invalid_input");
    expect((await getPage(owner)).passphraseHint).toBe(sixty);
  });

  it("合言葉は64字まで設定でき、65字は 400 invalid_input", async () => {
    const owner = await setUpOwner();
    expect((await setAccess(owner, { passphrase: "a".repeat(64), hint: "" })).passphraseSet).toBe(true);

    const response = await owner.put("/api/page/access", { json: { passphrase: "a".repeat(65), hint: "" } });
    expect(response.status).toBe(400);
    expect((await errorOf(response)).code).toBe("invalid_input");
  });

  it("passphrase を省略するとヒントだけが変わり、null で合言葉なしに戻る", async () => {
    const owner = await setUpOwner();
    await setAccess(owner, { passphrase: TEST_PASSPHRASE, hint: TEST_HINT });

    expect(await setAccess(owner, { hint: "新しいヒント" })).toEqual({ passphraseSet: true, passphraseHint: "新しいヒント" });
    expect((await getPage(owner)).passphraseSet).toBe(true);

    expect(await setAccess(owner, { passphrase: null, hint: "" })).toEqual({ passphraseSet: false, passphraseHint: "" });
    expect((await getPage(owner)).passphraseSet).toBe(false);
  });

  it("合言葉の設定・変更・解除では gateId が変わり、ヒントだけの変更や公開状態の切り替えでは変わらない", async () => {
    const owner = await setUpOwner();
    await getPage(owner);
    const initial = await currentGateId();

    await setAccess(owner, { passphrase: TEST_PASSPHRASE, hint: TEST_HINT });
    const afterSet = await currentGateId();
    expect(afterSet).not.toBe(initial);

    await setAccess(owner, { hint: "別のヒント" });
    await setPublished(owner, true);
    await setPublished(owner, false);
    expect(await currentGateId()).toBe(afterSet);

    await setAccess(owner, { passphrase: OTHER_PASSPHRASE, hint: TEST_HINT });
    const afterChange = await currentGateId();
    expect(afterChange).not.toBe(afterSet);

    await setAccess(owner, { passphrase: null, hint: "" });
    expect(await currentGateId()).not.toBe(afterChange);
  });

  it("合言葉やヒントを変えても、内容と revision は変わらない", async () => {
    const owner = await setUpOwner();
    await saveContent(owner, sampleContent());
    await setAccess(owner, { passphrase: TEST_PASSPHRASE, hint: TEST_HINT });
    await setAccess(owner, { passphrase: OTHER_PASSPHRASE, hint: TEST_HINT });

    const page = await getPage(owner);
    expect(page.revision).toBe(1);
    expect(page.content).toEqual(sampleContent());
  });
});

describe("公開状態と slug", () => {
  it("公開状態の切り替えが、取得に反映される", async () => {
    const owner = await setUpOwner();
    const response = await owner.put("/api/page/published", { json: { published: true } });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ published: true });
    expect((await getPage(owner)).published).toBe(true);

    await setPublished(owner, false);
    expect((await getPage(owner)).published).toBe(false);
  });

  it("published が真偽値でなければ 400 invalid_input", async () => {
    const owner = await setUpOwner();
    const response = await owner.put("/api/page/published", { json: { published: "yes" } });
    expect(response.status).toBe(400);
    expect((await errorOf(response)).code).toBe("invalid_input");
  });

  it("slug を再生成すると、形式どおりの別の値になって保存され、gateId も変わる（発行済みの閲覧トークンが無効になる）", async () => {
    const owner = await setUpOwner();
    const { slug: oldSlug } = await getPage(owner);
    const oldGateId = await currentGateId();

    const newSlug = await regenerateSlug(owner);
    expect(newSlug).toMatch(SLUG_FORMAT);
    expect(newSlug).not.toBe(oldSlug);
    expect((await getPage(owner)).slug).toBe(newSlug);
    expect(await storedPageDocText()).not.toContain(oldSlug);

    const newGateId = await currentGateId();
    expect(newGateId).toMatch(/^[a-z0-9]{20}$/);
    expect(newGateId).not.toBe(oldGateId);
  });

  it("slug を再生成しても、内容・公開状態・合言葉の設定は残る", async () => {
    const owner = await setUpOwner();
    await saveContent(owner, sampleContent({ moments: [] }));
    await setAccess(owner, { passphrase: TEST_PASSPHRASE, hint: TEST_HINT });
    await setPublished(owner, true);
    const before = await getPage(owner);

    const slug = await regenerateSlug(owner);
    expect(await getPage(owner)).toEqual({ ...before, slug, updatedAt: expect.any(String) });
  });
});

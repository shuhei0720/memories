import { describe, expect, it } from "vitest";
import { emptyPageContent } from "../../../../../src/shared/page/page-content";
import {
  applyAccessChange,
  applyContentSave,
  applyPublished,
  applySlugRegeneration,
  createPageDoc,
  toEditorPage,
} from "../../../../../src/worker/features/page/page-doc";
import { sampleContent, sampleMoment } from "../../../../support/sample-content";

const SLUG = "slug000000000000000001";
const NEW_SLUG = "slug000000000000000002";
const GATE = "gate0000000000000001";
const NEW_GATE = "gate0000000000000002";
const CREATED_AT = new Date("2026-01-01T00:00:00.000Z");
const LATER = new Date("2026-01-02T03:04:05.000Z");
const PASSPHRASE_RECORD = { salt: "testsalt", hash: "a".repeat(64) };

const newDoc = () => createPageDoc({ slug: SLUG, gateId: GATE, now: CREATED_AT });

describe("ページ文書の状態遷移", () => {
  it("新しい文書は、非公開・合言葉なし・空の内容・revision 0 で始まる", () => {
    expect(newDoc()).toEqual({
      schemaVersion: 1,
      revision: 0,
      slug: SLUG,
      gateId: GATE,
      published: false,
      passphrase: null,
      passphraseHint: "",
      content: emptyPageContent(),
      updatedAt: "2026-01-01T00:00:00.000Z",
    });
  });

  describe("内容保存", () => {
    it("revision が1増え、内容と更新日時が入れ替わる。slug・gateId・公開状態は変わらない", () => {
      const result = applyContentSave(newDoc(), { baseRevision: 0, content: sampleContent() }, LATER);
      expect(result).toEqual({
        kind: "saved",
        doc: { ...newDoc(), revision: 1, content: sampleContent(), updatedAt: "2026-01-02T03:04:05.000Z" },
      });
    });

    it("baseRevision が保存済みより古ければ、現在の revision つきで衝突を返す", () => {
      const first = applyContentSave(newDoc(), { baseRevision: 0, content: sampleContent() }, LATER);
      if (first.kind !== "saved") throw new Error("準備に失敗");
      const second = applyContentSave(first.doc, { baseRevision: 1, content: sampleContent({ recipientName: "テスト宛名2" }) }, LATER);
      if (second.kind !== "saved") throw new Error("準備に失敗");

      expect(applyContentSave(second.doc, { baseRevision: 0, content: sampleContent() }, LATER)).toEqual({
        kind: "conflict",
        currentRevision: 2,
      });
    });

    it("baseRevision が保存済みより新しくても衝突を返す", () => {
      expect(applyContentSave(newDoc(), { baseRevision: 3, content: sampleContent() }, LATER)).toEqual({
        kind: "conflict",
        currentRevision: 0,
      });
    });

    it("同じ内容の再送（保存済みが baseRevision+1 で内容が一致）は、書き換えずに保存済みとして扱う", () => {
      const saved = applyContentSave(newDoc(), { baseRevision: 0, content: sampleContent() }, CREATED_AT);
      if (saved.kind !== "saved") throw new Error("準備に失敗");

      const resent = applyContentSave(saved.doc, { baseRevision: 0, content: sampleContent() }, LATER);
      expect(resent).toEqual({ kind: "already_saved", doc: saved.doc });
    });

    it("baseRevision+1 でも内容が違えば衝突を返す", () => {
      const saved = applyContentSave(newDoc(), { baseRevision: 0, content: sampleContent() }, CREATED_AT);
      if (saved.kind !== "saved") throw new Error("準備に失敗");

      const other = sampleContent({ moments: [sampleMoment({ caption: "別の一言" })] });
      expect(applyContentSave(saved.doc, { baseRevision: 0, content: other }, LATER)).toEqual({
        kind: "conflict",
        currentRevision: 1,
      });
    });
  });

  describe("合言葉とヒント", () => {
    it("合言葉を設定すると gateId が変わる", () => {
      const doc = applyAccessChange(newDoc(), { passphrase: PASSPHRASE_RECORD, hint: "テストのヒント" }, NEW_GATE, LATER);
      expect(doc).toEqual({
        ...newDoc(),
        gateId: NEW_GATE,
        passphrase: PASSPHRASE_RECORD,
        passphraseHint: "テストのヒント",
        updatedAt: "2026-01-02T03:04:05.000Z",
      });
    });

    it("合言葉を解除すると gateId が変わる", () => {
      const locked = applyAccessChange(newDoc(), { passphrase: PASSPHRASE_RECORD, hint: "" }, GATE, CREATED_AT);
      const cleared = applyAccessChange(locked, { passphrase: null, hint: "" }, NEW_GATE, LATER);
      expect(cleared.passphrase).toBeNull();
      expect(cleared.gateId).toBe(NEW_GATE);
    });

    it("ヒントだけの変更（passphrase 省略）では合言葉も gateId も変わらない", () => {
      const locked = applyAccessChange(newDoc(), { passphrase: PASSPHRASE_RECORD, hint: "前のヒント" }, GATE, CREATED_AT);
      const changed = applyAccessChange(locked, { hint: "新しいヒント" }, NEW_GATE, LATER);
      expect(changed.gateId).toBe(GATE);
      expect(changed.passphrase).toEqual(PASSPHRASE_RECORD);
      expect(changed.passphraseHint).toBe("新しいヒント");
    });

    it("もともと合言葉なしのページで解除を指定しても gateId は変わらない", () => {
      const doc = applyAccessChange(newDoc(), { passphrase: null, hint: "" }, NEW_GATE, LATER);
      expect(doc.gateId).toBe(GATE);
      expect(doc.passphrase).toBeNull();
    });

    it("revision は変わらない（内容保存の楽観ロックに影響しない）", () => {
      const doc = applyAccessChange(newDoc(), { passphrase: PASSPHRASE_RECORD, hint: "" }, NEW_GATE, LATER);
      expect(doc.revision).toBe(0);
    });
  });

  it("slug を再生成すると slug と gateId が変わり、内容・合言葉・revision は残る", () => {
    const saved = applyContentSave(newDoc(), { baseRevision: 0, content: sampleContent() }, CREATED_AT);
    if (saved.kind !== "saved") throw new Error("準備に失敗");
    const locked = applyAccessChange(saved.doc, { passphrase: PASSPHRASE_RECORD, hint: "" }, GATE, CREATED_AT);

    expect(applySlugRegeneration(locked, { slug: NEW_SLUG, gateId: NEW_GATE }, LATER)).toEqual({
      ...locked,
      slug: NEW_SLUG,
      gateId: NEW_GATE,
      updatedAt: "2026-01-02T03:04:05.000Z",
    });
  });

  it("公開状態の切り替えは published だけを変え、gateId と revision は変わらない", () => {
    const published = applyPublished(newDoc(), true, LATER);
    expect(published).toEqual({ ...newDoc(), published: true, updatedAt: "2026-01-02T03:04:05.000Z" });
    expect(applyPublished(published, false, LATER).published).toBe(false);
  });

  it("編集画面向けの形には、合言葉のハッシュ・salt・gateId を含めない", () => {
    const locked = applyAccessChange(newDoc(), { passphrase: PASSPHRASE_RECORD, hint: "テストのヒント" }, NEW_GATE, LATER);
    expect(toEditorPage(locked)).toEqual({
      revision: 0,
      slug: SLUG,
      published: false,
      passphraseSet: true,
      passphraseHint: "テストのヒント",
      content: emptyPageContent(),
      updatedAt: "2026-01-02T03:04:05.000Z",
    });
    expect(toEditorPage(newDoc()).passphraseSet).toBe(false);
  });
});

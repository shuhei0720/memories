import { describe, expect, it } from "vitest";
import { IMAGE_MAX_DIMENSION } from "../../../../src/shared/media/media-rules";
import { emptyPageContent, PAGE_LIMITS, pageContentSchema } from "../../../../src/shared/page/page-content";
import { sampleContent, sampleMoment } from "../../../support/sample-content";

const parse = (value: unknown) => pageContentSchema.safeParse(value);

describe("ページ内容のスキーマ", () => {
  it("空の初期値は妥当で、どのセクションも空", () => {
    const empty = emptyPageContent();
    expect(parse(empty).success).toBe(true);
    expect(empty.moments).toEqual([]);
    expect(empty.question.answers).toEqual([]);
    expect(empty.bgmMediaId).toBeNull();
  });

  it("サンプルの内容をそのまま受け入れる", () => {
    const result = parse(sampleContent());
    expect(result.success).toBe(true);
    expect(result.data).toEqual(sampleContent());
  });

  it("一言は上限ちょうどまで可、1文字超えると不可", () => {
    const at = sampleContent({ moments: [sampleMoment({ caption: "あ".repeat(PAGE_LIMITS.momentCaption) })] });
    const over = sampleContent({ moments: [sampleMoment({ caption: "あ".repeat(PAGE_LIMITS.momentCaption + 1) })] });
    expect(parse(at).success).toBe(true);
    expect(parse(over).success).toBe(false);
  });

  it("手紙は上限ちょうどまで可、1文字超えると不可", () => {
    const at = sampleContent({ letter: { body: "あ".repeat(PAGE_LIMITS.letterBody), signature: "" } });
    const over = sampleContent({ letter: { body: "あ".repeat(PAGE_LIMITS.letterBody + 1), signature: "" } });
    expect(parse(at).success).toBe(true);
    expect(parse(over).success).toBe(false);
  });

  it("写真は上限件数ちょうどまで可、1件超えると不可", () => {
    const many = (count: number) =>
      Array.from({ length: count }, (_, i) => sampleMoment({ id: `moment${String(i).padStart(12, "0")}` }));
    expect(parse(sampleContent({ moments: many(PAGE_LIMITS.moments) })).success).toBe(true);
    expect(parse(sampleContent({ moments: many(PAGE_LIMITS.moments + 1) })).success).toBe(false);
  });

  it("答えは2件まで可、3件は不可。空白だけの答えは不可", () => {
    const withAnswers = (answers: string[]) => sampleContent({ question: { lead: "", text: "問い", answers } });
    expect(parse(withAnswers([])).success).toBe(true);
    expect(parse(withAnswers(["はい", "いいえ"])).success).toBe(true);
    expect(parse(withAnswers(["はい", "いいえ", "わからない"])).success).toBe(false);
    expect(parse(withAnswers(["  "])).success).toBe(false);
  });

  it("形式に合わないメディアID（パス区切りや大文字を含む）は不可", () => {
    const withMediaId = (mediaId: string) => sampleContent({ moments: [sampleMoment({ mediaId })] });
    expect(parse(withMediaId("../auth/owner.json")).success).toBe(false);
    expect(parse(withMediaId("MEDIA0000000000000001")).success).toBe(false);
    expect(parse(withMediaId("short")).success).toBe(false);
    expect(parse(sampleContent({ bgmMediaId: "a/b" })).success).toBe(false);
  });

  it("寸法が0以下・小数の写真は不可", () => {
    expect(parse(sampleContent({ moments: [sampleMoment({ width: 0 })] })).success).toBe(false);
    expect(parse(sampleContent({ moments: [sampleMoment({ height: 10.5 })] })).success).toBe(false);
  });

  it("写真の件数の上限は 60 件（60件は可、61件は不可）", () => {
    const many = (count: number) =>
      Array.from({ length: count }, (_, i) => sampleMoment({ id: `moment${String(i).padStart(12, "0")}` }));
    expect(PAGE_LIMITS.moments).toBe(60);
    expect(parse(sampleContent({ moments: many(60) })).success).toBe(true);
    expect(parse(sampleContent({ moments: many(61) })).success).toBe(false);
  });

  it("写真の寸法の上限は、アップロードの受け入れと同じ（上限ちょうどは可、1超えると不可）", () => {
    const withSize = (width: number, height: number) => sampleContent({ moments: [sampleMoment({ width, height })] });
    expect(parse(withSize(IMAGE_MAX_DIMENSION, IMAGE_MAX_DIMENSION)).success).toBe(true);
    expect(parse(withSize(IMAGE_MAX_DIMENSION + 1, 800)).success).toBe(false);
    expect(parse(withSize(1200, IMAGE_MAX_DIMENSION + 1)).success).toBe(false);
  });

  it("写真の id が重複していたら不可", () => {
    expect(parse(sampleContent({ moments: [sampleMoment(), sampleMoment()] })).success).toBe(false);
  });

  it("未知のキーは落とす", () => {
    const result = parse({ ...sampleContent(), injected: "x" });
    expect(result.success).toBe(true);
    expect(result.data).not.toHaveProperty("injected");
  });

  it("必須のセクションが欠けていたら不可", () => {
    const { letter: _letter, ...withoutLetter } = sampleContent();
    expect(parse(withoutLetter).success).toBe(false);
  });
});

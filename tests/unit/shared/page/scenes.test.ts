import { describe, expect, it } from "vitest";
import { emptyPageContent } from "../../../../src/shared/page/page-content";
import { buildScenes } from "../../../../src/shared/page/scenes";
import { sampleContent } from "../../../support/sample-content";

const kinds = (content: Parameters<typeof buildScenes>[0]) => buildScenes(content).map((scene) => scene.kind);

describe("場面の組み立て", () => {
  it("すべて空なら場面はない", () => {
    expect(buildScenes(emptyPageContent())).toEqual([]);
  });

  it("全セクションがあれば opening → moments → letter → question → finale の順", () => {
    expect(kinds(sampleContent())).toEqual(["opening", "moments", "letter", "question", "finale"]);
  });

  it("手紙が空（空白だけ）なら手紙を飛ばす", () => {
    expect(kinds(sampleContent({ letter: { body: " \n ", signature: "署名だけ" } }))).toEqual([
      "opening",
      "moments",
      "question",
      "finale",
    ]);
  });

  it("写真が0件ならムービーを飛ばす", () => {
    expect(kinds(sampleContent({ moments: [] }))).toEqual(["opening", "letter", "question", "finale"]);
  });

  it("問いかけ文があっても答えが0件なら問いかけを含めない", () => {
    expect(kinds(sampleContent({ question: { lead: "", text: "問い", answers: [] } }))).not.toContain("question");
  });

  it("答えがあっても問いかけ文が空なら問いかけを含めない", () => {
    expect(kinds(sampleContent({ question: { lead: "前置き", text: "", answers: ["はい"] } }))).not.toContain("question");
  });

  it("結びだけ内容があれば結びだけを含める", () => {
    const content = { ...emptyPageContent(), finale: { title: "", message: "結びの言葉" } };
    expect(kinds(content)).toEqual(["finale"]);
  });

  it("宛名だけでもオープニングを含め、場面に内容を写す", () => {
    const content = { ...emptyPageContent(), recipientName: "テスト宛名" };
    expect(buildScenes(content)).toEqual([
      { kind: "opening", recipientName: "テスト宛名", senderName: "", title: "", subtitle: "" },
    ]);
  });
});

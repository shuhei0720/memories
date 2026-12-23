import type { Moment, PageContent } from "../../src/shared/page/page-content";

/** テスト共通の合成データ。実在の人物・文面は使わない（docs/rules/testing.md）。 */

export const SAMPLE_MEDIA_ID = "media0000000000000001";
export const SAMPLE_BGM_ID = "media0000000000000bgm";

export function sampleMoment(overrides: Partial<Moment> = {}): Moment {
  return {
    id: "moment000000000001",
    mediaId: SAMPLE_MEDIA_ID,
    width: 1200,
    height: 800,
    label: "テストの日",
    caption: "テストの一言",
    ...overrides,
  };
}

export function sampleContent(overrides: Partial<PageContent> = {}): PageContent {
  return {
    recipientName: "テスト宛名",
    senderName: "テスト差出人",
    opening: { title: "テストの題", subtitle: "テストの副題" },
    moments: [sampleMoment()],
    letter: { body: "テストの手紙。\n\n二段落目。", signature: "テスト署名" },
    question: { lead: "テストの前置き", text: "テストの問いかけ", answers: ["はい", "いいえ"] },
    finale: { title: "テストの結び", message: "テストの結びの言葉" },
    bgmMediaId: null,
    ...overrides,
  };
}

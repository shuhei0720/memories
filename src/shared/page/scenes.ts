import type { Moment, PageContent } from "./page-content";

/** 閲覧ページが順に再生する場面。 */
export type Scene =
  | { kind: "opening"; recipientName: string; senderName: string; title: string; subtitle: string }
  | { kind: "moments"; moments: Moment[] }
  | { kind: "letter"; body: string; signature: string }
  | { kind: "question"; lead: string; text: string; answers: string[] }
  | { kind: "finale"; title: string; message: string };

const hasText = (...values: string[]) => values.some((value) => value.trim().length > 0);

/** 内容から場面の列を組み立てる。中身が空のセクションは飛ばす。 */
export function buildScenes(content: PageContent): Scene[] {
  const scenes: Scene[] = [];
  const { opening, moments, letter, question, finale } = content;

  if (hasText(content.recipientName, opening.title, opening.subtitle)) {
    scenes.push({
      kind: "opening",
      recipientName: content.recipientName,
      senderName: content.senderName,
      title: opening.title,
      subtitle: opening.subtitle,
    });
  }
  if (moments.length > 0) scenes.push({ kind: "moments", moments });
  if (hasText(letter.body)) scenes.push({ kind: "letter", body: letter.body, signature: letter.signature });
  // 問いかけは、文と答えの両方がそろって初めて成立する
  if (hasText(question.text) && question.answers.length > 0) {
    scenes.push({ kind: "question", lead: question.lead, text: question.text, answers: question.answers });
  }
  if (hasText(finale.title, finale.message)) {
    scenes.push({ kind: "finale", title: finale.title, message: finale.message });
  }
  return scenes;
}

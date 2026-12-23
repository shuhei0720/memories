import { useState } from "react";
import { PAGE_LIMITS, type PageContent } from "../../../shared/page/page-content";
import { TextArea, TextField } from "./field";

type Props = {
  content: PageContent;
  update: (change: (content: PageContent) => PageContent) => void;
};

/** はじまり（宛名・差出人・オープニングの言葉）。 */
export function OpeningSection({ content, update }: Props) {
  return (
    <section className="card" aria-labelledby="section-opening">
      <h2 id="section-opening" className="card__title">
        <span className="card__step">1</span>はじまり
      </h2>
      <p className="card__lead">ページを開いて最初に出る画面です。</p>
      <TextField
        label="宛名"
        value={content.recipientName}
        maxLength={PAGE_LIMITS.recipientName}
        placeholder="相手の名前"
        hint="封筒の宛名のように、縦書きで大きく「○○ へ」と表示されます。"
        onChange={(recipientName) => update((current) => ({ ...current, recipientName }))}
      />
      <TextField
        label="差出人"
        value={content.senderName}
        maxLength={PAGE_LIMITS.senderName}
        placeholder="あなたの名前"
        onChange={(senderName) => update((current) => ({ ...current, senderName }))}
      />
      <TextField
        label="タイトル"
        value={content.opening.title}
        maxLength={PAGE_LIMITS.openingTitle}
        placeholder="例：ふたりのこれまで"
        onChange={(title) => update((current) => ({ ...current, opening: { ...current.opening, title } }))}
      />
      <TextArea
        label="サブタイトル"
        value={content.opening.subtitle}
        maxLength={PAGE_LIMITS.openingSubtitle}
        rows={2}
        onChange={(subtitle) => update((current) => ({ ...current, opening: { ...current.opening, subtitle } }))}
      />
    </section>
  );
}

/** 手紙。空行で段落を分けると、段落ごとに順に現れる。 */
export function LetterSection({ content, update }: Props) {
  return (
    <section className="card" aria-labelledby="section-letter">
      <h2 id="section-letter" className="card__title">
        <span className="card__step">4</span>手紙
      </h2>
      <p className="card__lead">写真のあとに表示されます。空のままなら、この画面は出ません。</p>
      <TextArea
        label="本文"
        value={content.letter.body}
        maxLength={PAGE_LIMITS.letterBody}
        rows={10}
        hint="空行をはさむと段落が分かれ、ひとつずつ順に現れます。"
        onChange={(body) => update((current) => ({ ...current, letter: { ...current.letter, body } }))}
      />
      <TextField
        label="署名"
        value={content.letter.signature}
        maxLength={PAGE_LIMITS.letterSignature}
        placeholder="例：○○より"
        onChange={(signature) => update((current) => ({ ...current, letter: { ...current.letter, signature } }))}
      />
    </section>
  );
}

/** 問いかけと、相手が押す答えのボタン（1〜2個）。 */
export function QuestionSection({ content, update }: Props) {
  // 入力欄の位置を保つため、欄ごとの文字は手元に持ち、空の欄を除いたものを内容に反映する
  const [labels, setLabels] = useState<[string, string]>([content.question.answers[0] ?? "", content.question.answers[1] ?? ""]);

  const setLabel = (position: 0 | 1, value: string) => {
    const next: [string, string] = position === 0 ? [value, labels[1]] : [labels[0], value];
    setLabels(next);
    const answers = next.filter((label) => label.trim().length > 0);
    update((current) => ({ ...current, question: { ...current.question, answers } }));
  };

  const incomplete = content.question.text.trim().length > 0 !== content.question.answers.length > 0;

  return (
    <section className="card" aria-labelledby="section-question">
      <h2 id="section-question" className="card__title">
        <span className="card__step">5</span>問いかけ
      </h2>
      <p className="card__lead">前置き → 問いかけ → 答えのボタン、の順にゆっくり現れます。</p>
      <TextArea
        label="前置き"
        value={content.question.lead}
        maxLength={PAGE_LIMITS.questionLead}
        rows={2}
        onChange={(lead) => update((current) => ({ ...current, question: { ...current.question, lead } }))}
      />
      <TextArea
        label="問いかけ"
        value={content.question.text}
        maxLength={PAGE_LIMITS.questionText}
        rows={2}
        onChange={(text) => update((current) => ({ ...current, question: { ...current.question, text } }))}
      />
      <TextField
        label="答えのボタン 1"
        value={labels[0]}
        maxLength={PAGE_LIMITS.answerLabel}
        placeholder="例：はい"
        onChange={(value) => setLabel(0, value)}
      />
      <TextField
        label="答えのボタン 2（なくてもよい）"
        value={labels[1]}
        maxLength={PAGE_LIMITS.answerLabel}
        onChange={(value) => setLabel(1, value)}
      />
      {incomplete && (
        <p className="note note--warn" role="status">
          問いかけの文と、答えのボタン（1つ以上）の両方を入れると表示されます。
        </p>
      )}
    </section>
  );
}

/** 結び（答えたあとに出る画面）。 */
export function FinaleSection({ content, update }: Props) {
  return (
    <section className="card" aria-labelledby="section-finale">
      <h2 id="section-finale" className="card__title">
        <span className="card__step">6</span>結び
      </h2>
      <p className="card__lead">答えのボタンを押したあとに表示されます。答えと日時も一緒に残ります。</p>
      <TextField
        label="タイトル"
        value={content.finale.title}
        maxLength={PAGE_LIMITS.finaleTitle}
        placeholder="例：ありがとう"
        onChange={(title) => update((current) => ({ ...current, finale: { ...current.finale, title } }))}
      />
      <TextArea
        label="メッセージ"
        value={content.finale.message}
        maxLength={PAGE_LIMITS.finaleMessage}
        rows={4}
        onChange={(message) => update((current) => ({ ...current, finale: { ...current.finale, message } }))}
      />
    </section>
  );
}

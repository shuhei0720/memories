import type { CSSProperties } from "react";

type Props = { body: string; signature: string; onDone: (() => void) | null };

/** 段落が現れる間隔の上限（長い手紙でも、最後の段落を待たせすぎない）。 */
const MAX_STAGGER = 12;

const delay = (index: number) => ({ "--i": Math.min(index, MAX_STAGGER) }) as CSSProperties;

/** 手紙。罫線のある便箋に、段落ごとに順に現れる。読み終えたら自分で次へ進む。 */
export function LetterScene({ body, signature, onDone }: Props) {
  const paragraphs = body
    .split(/\n{2,}/)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph.length > 0);

  return (
    <div className="letter">
      <div className="sheet letter__paper">
        {paragraphs.map((paragraph, index) => (
          <p key={index} className="letter__paragraph" style={delay(index)}>
            {paragraph}
          </p>
        ))}
        {signature && (
          <p className="letter__signature" style={delay(paragraphs.length)}>
            {signature}
          </p>
        )}
      </div>
      {onDone && (
        <div className="letter__next" style={delay(paragraphs.length + 1)}>
          <button type="button" className="ink-button" onClick={onDone}>
            つぎへ
          </button>
        </div>
      )}
    </div>
  );
}

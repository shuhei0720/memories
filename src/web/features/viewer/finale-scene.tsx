import type { AnswerRecord } from "../../../shared/viewing/viewing-api";
import { formatDateTime } from "../../lib/format-date-time";
import { CelebrationCanvas } from "./celebration-canvas";

type Props = {
  title: string;
  message: string;
  answer: AnswerRecord | null;
  /** いま答えた直後なら true（紙吹雪の演出を流す）。 */
  celebrating: boolean;
};

/** 結び。答えた直後は紙吹雪の演出を重ね、答えと日時を表示する。 */
export function FinaleScene({ title, message, answer, celebrating }: Props) {
  return (
    <div className="finale">
      {celebrating && <CelebrationCanvas />}
      <div className="finale__body">
        {title && <h1 className="finale__title">{title}</h1>}
        {message && <p className="finale__message">{message}</p>}
        {answer && (
          <>
            <div className="ornament" aria-hidden="true" />
            <p className="finale__record" data-testid="finale-record">
              <span className="finale__answer">「{answer.label}」</span>
              <time dateTime={answer.answeredAt}>{formatDateTime(answer.answeredAt)}</time>
            </p>
          </>
        )}
      </div>
    </div>
  );
}

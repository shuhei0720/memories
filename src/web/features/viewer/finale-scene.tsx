import type { AnswerRecord } from "../../../shared/viewing/viewing-api";
import { formatDateTime } from "../../lib/format-date-time";
import { CelebrationCanvas } from "./celebration-canvas";
import type { Delivery } from "./use-answer";

type Props = {
  title: string;
  message: string;
  answer: AnswerRecord | null;
  /** 回答の記録の状態。送れていない間だけ、小さく知らせる。 */
  delivery: Delivery;
  /** いま答えた直後なら true（紙吹雪の演出を流す）。 */
  celebrating: boolean;
};

/** 結び。答えた直後は紙吹雪の演出を重ね、答えと日時を表示する。 */
export function FinaleScene({ title, message, answer, delivery, celebrating }: Props) {
  return (
    <div className="finale">
      {celebrating && <CelebrationCanvas />}
      <div className="finale__body">
        {title && <h1 className="finale__title">{title}</h1>}
        {message && <p className="finale__message">{message}</p>}
        {answer && (
          <>
            <div className="ornament" aria-hidden="true" />
            <p className="finale__record" data-testid="finale-record" data-delivery={delivery}>
              <span className="finale__answer">「{answer.label}」</span>
              <time dateTime={answer.answeredAt}>{formatDateTime(answer.answeredAt)}</time>
            </p>
            {delivery === "waiting" && (
              <p className="finale__note" role="status">
                電波がつながりしだい、この答えを記録します。このページを開いたままにしてください。
              </p>
            )}
            {delivery === "rejected" && (
              <p className="finale__note" role="status">
                この答えは記録できませんでした。
              </p>
            )}
          </>
        )}
      </div>
    </div>
  );
}

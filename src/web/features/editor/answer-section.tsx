import { useEffect, useState } from "react";
import type { AnswerRecord } from "../../../shared/viewing/viewing-api";
import { ConfirmButton } from "./confirm-button";
import { formatDateTime } from "../../lib/format-date-time";
import { clearPendingAnswer, hasPendingAnswer, pendingAnswerStorage } from "../../lib/pending-answer";
import { getAnswer, resetAnswer } from "./editor-api";

type Loaded = { kind: "loading" } | { kind: "failed" } | { kind: "ready"; answer: AnswerRecord | null };

function hasLeftover(): boolean {
  const storage = pendingAnswerStorage();
  return storage !== null && hasPendingAnswer(storage);
}

/** 回答の確認。記録は最初の一回だけなので、リハーサルの記録が残っていないかをここで確かめる。 */
export function AnswerSection() {
  const [state, setState] = useState<Loaded>({ kind: "loading" });
  const [reloads, setReloads] = useState(0);
  /** この端末に、送れないまま残っている答えの控えがあるか（この端末で通常のURLを開いて答えたときに残ることがある）。 */
  const [leftover, setLeftover] = useState(hasLeftover);

  const clearLeftover = () => {
    const storage = pendingAnswerStorage();
    if (storage) clearPendingAnswer(storage);
    setLeftover(false);
  };

  useEffect(() => {
    let cancelled = false;
    getAnswer().then(
      (status) => {
        if (!cancelled) setState({ kind: "ready", answer: status.answer });
      },
      () => {
        if (!cancelled) setState({ kind: "failed" });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [reloads]);

  const reload = () => {
    setLeftover(hasLeftover());
    setState({ kind: "loading" });
    setReloads((count) => count + 1);
  };

  const reset = () => {
    resetAnswer().then(
      () => {
        // この端末に残っている控えも消す（残っていると、次にページを開いたときに同じ答えが送られてしまう）
        clearLeftover();
        reload();
      },
      () => setState({ kind: "failed" }),
    );
  };

  return (
    <section className="card" aria-labelledby="section-answer">
      <h2 id="section-answer" className="card__title">
        <span className="card__step">8</span>回答
      </h2>
      <p className="card__lead">相手が答えのボタンを押すと、最初の一回だけがここに記録されます。</p>

      {state.kind === "loading" && <p className="note">確認しています…</p>}
      {state.kind === "failed" && (
        <p className="note note--warn" role="alert">
          回答の状態を確認できませんでした。
        </p>
      )}
      {state.kind === "ready" && state.answer === null && (
        <p className="answer answer--none" data-testid="answer-state">
          まだ回答はありません
        </p>
      )}
      {state.kind === "ready" && state.answer !== null && (
        <>
          <p className="answer" data-testid="answer-state">
            <span className="answer__label">「{state.answer.label}」</span>
            <time dateTime={state.answer.answeredAt}>{formatDateTime(state.answer.answeredAt)}</time>
          </p>
          <p className="note note--warn" role="status">
            回答が記録されています。リハーサルで自分が押したものなら、本番の前に消してください
            （記録が残っていると、本番の回答は記録されません）。
          </p>
          <ConfirmButton label="回答の記録を消す" confirmLabel="消す" onConfirm={reset} />
        </>
      )}

      {leftover && (
        <div className="banner" role="status" data-testid="answer-leftover">
          <p>
            この端末に、まだ送れていない答えが残っています。リハーサルのものなら消してください
            （残っていると、次にこの端末でページを開いたときに送られます）。
          </p>
          <button type="button" className="button button--quiet" onClick={clearLeftover}>
            この端末に残った答えを消す
          </button>
        </div>
      )}

      <div className="button-row">
        <button type="button" className="button button--quiet" onClick={reload} disabled={state.kind === "loading"}>
          最新の状態を確認
        </button>
      </div>
    </section>
  );
}

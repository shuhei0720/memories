import { useCallback, useEffect, useState } from "react";
import type { AnswerRecord, ViewContent } from "../../../shared/viewing/viewing-api";
import { deliverAnswer } from "./deliver-answer";
import { clearPendingAnswer, loadPendingAnswer, type PendingAnswer, savePendingAnswer } from "./pending-answer";
import { sendAnswer } from "./viewer-api";

/**
 * 回答の記録の状態。
 * none: 送るものがない / sending: 送信中 / waiting: 送れず、送り直しを待っている /
 * recorded: サーバーに記録された / rejected: サーバーが受け付けなかった
 */
export type Delivery = "none" | "sending" | "waiting" | "recorded" | "rejected";

export type Answering = {
  answer: AnswerRecord | null;
  delivery: Delivery;
  /** 答えを選ぶ。すでに答えがあるときは何も変えない（最初の一回だけ）。 */
  choose: (choice: number, label: string) => void;
};

function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** 次に送り直すまで待つ。電波が戻った・画面に戻ってきたときは、待ちを切り上げてすぐ送る。 */
function waitOrWake(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      removeEventListener("online", finish);
      document.removeEventListener("visibilitychange", onVisible);
      signal.removeEventListener("abort", finish);
      resolve();
    };
    const onVisible = () => {
      if (!document.hidden) finish();
    };
    const timer = setTimeout(finish, ms);
    addEventListener("online", finish);
    document.addEventListener("visibilitychange", onVisible);
    signal.addEventListener("abort", finish);
  });
}

/**
 * 回答の状態と、サーバーへの記録を受け持つ。
 * 選んだ答えは端末に控えを残してから送り、記録できるまで送り直す。画面を閉じても、次に開いたときに続きを送る。
 * プレビューでは何も送らず、控えも残さない。
 */
export function useAnswer(view: ViewContent, preview: boolean): Answering {
  const answers = view.content.question.answers;
  const [outbox, setOutbox] = useState<PendingAnswer | null>(() => {
    if (preview || view.answer !== null) return null;
    const store = storage();
    return store ? loadPendingAnswer(store, answers) : null;
  });
  const [answer, setAnswer] = useState<AnswerRecord | null>(view.answer ?? outbox);
  const [delivery, setDelivery] = useState<Delivery>(
    view.answer !== null ? "recorded" : outbox !== null ? "sending" : "none",
  );

  useEffect(() => {
    // すでに記録があるなら、古い控えは要らない
    const store = storage();
    if (!preview && view.answer !== null && store) clearPendingAnswer(store);
  }, [preview, view.answer]);

  useEffect(() => {
    if (outbox === null) return;
    const controller = new AbortController();
    void deliverAnswer(outbox.choice, {
      send: sendAnswer,
      wait: (ms) => waitOrWake(ms, controller.signal),
      isCancelled: () => controller.signal.aborted,
      onRetry: () => setDelivery("waiting"),
    }).then((result) => {
      if (result.status === "cancelled" || controller.signal.aborted) return;
      const store = storage();
      if (result.status === "recorded") {
        setAnswer(result.answer);
        setDelivery("recorded");
        if (store) clearPendingAnswer(store);
      } else {
        setDelivery("rejected");
        // 選択肢そのものが無効なら、控えを残しても次も受け付けられない
        if (result.httpStatus === 400 && store) clearPendingAnswer(store);
      }
      setOutbox(null);
    });
    return () => controller.abort();
  }, [outbox]);

  const choose = useCallback(
    (choice: number, label: string) => {
      if (answer !== null) return;
      const pending: PendingAnswer = { choice, label, answeredAt: new Date().toISOString() };
      setAnswer(pending);
      if (preview) return;
      const store = storage();
      if (store) savePendingAnswer(store, pending);
      setDelivery("sending");
      setOutbox(pending);
    },
    [answer, preview],
  );

  return { answer, delivery, choose };
}

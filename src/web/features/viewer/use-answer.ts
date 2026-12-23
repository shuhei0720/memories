import { useCallback, useEffect, useRef, useState } from "react";
import type { AnswerRecord, ViewContent } from "../../../shared/viewing/viewing-api";
import {
  clearPendingAnswer,
  isPendingAnswerFresh,
  loadPendingAnswer,
  type PendingAnswer,
  pendingAnswerStorage,
  savePendingAnswer,
} from "../../lib/pending-answer";
import { deliverAnswer } from "./deliver-answer";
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
    const store = pendingAnswerStorage();
    return store ? loadPendingAnswer(store, answers, new Date()) : null;
  });
  const [answer, setAnswer] = useState<AnswerRecord | null>(view.answer ?? outbox);
  const [delivery, setDelivery] = useState<Delivery>(
    view.answer !== null ? "recorded" : outbox !== null ? "sending" : "none",
  );

  useEffect(() => {
    // すでに記録があるなら、古い控えは要らない
    const store = pendingAnswerStorage();
    if (!preview && view.answer !== null && store) clearPendingAnswer(store);
  }, [preview, view.answer]);

  /** いまの控えが、この画面で選んだものではなく、前に開いたときの残りかどうか。 */
  const restoredRef = useRef(outbox !== null);

  useEffect(() => {
    if (outbox === null) return;
    const controller = new AbortController();
    void deliverAnswer(outbox.choice, {
      send: sendAnswer,
      wait: (ms) => waitOrWake(ms, controller.signal),
      // 開いたままのタブでも、古くなった控えは送らない
      isCancelled: () => controller.signal.aborted || !isPendingAnswerFresh(outbox, new Date()),
      onRetry: () => setDelivery("waiting"),
    }).then((result) => {
      if (controller.signal.aborted) return;
      const store = pendingAnswerStorage();
      if (result.status === "recorded") {
        setAnswer(result.answer);
        setDelivery("recorded");
        if (store) clearPendingAnswer(store);
      } else {
        // 合言葉の入れ直しで通れるようになる場合（locked）だけ、控えを残して次に開いたときに送る
        const keep = result.status === "rejected" && result.code === "locked";
        if (!keep && store) clearPendingAnswer(store);
        if (restoredRef.current) {
          // 前に開いたときの残りが送れなかっただけなら、なかったことにして、あらためて答えを選べるようにする
          setAnswer(null);
          setDelivery("none");
        } else {
          setDelivery("rejected");
        }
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
      restoredRef.current = false;
      const store = pendingAnswerStorage();
      if (store) savePendingAnswer(store, pending);
      setDelivery("sending");
      setOutbox(pending);
    },
    [answer, preview],
  );

  return { answer, delivery, choose };
}

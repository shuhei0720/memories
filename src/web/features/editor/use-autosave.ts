import { useCallback, useEffect, useRef, useState } from "react";
import { referencedMediaIds, unreferencedMediaIds } from "../../../shared/page/media-refs";
import type { PageContent } from "../../../shared/page/page-content";
import { ApiError } from "../../lib/api/http";
import { deleteMedia, saveContent } from "./editor-api";

/** 入力が止まってから保存を送るまでの待ち時間（R2 は同じ文書への連続書き込みを制限することがある）。 */
const DEBOUNCE_MS = 1500;
/** 通信に失敗したときに再試行するまでの時間。 */
const RETRY_MS = 4000;

/**
 * saved: すべて保存済み / pending: 未保存の変更があり、まもなく送る / saving: 送信中 /
 * retrying: 通信に失敗し、再試行を待っている / conflict: ほかの端末の保存と衝突した（利用者の選択待ち） /
 * signedOut: ログインが切れた / rejected: 内容が受け付けられなかった / gone: ページが無くなった（スペースごと削除された）
 */
export type SaveState = "saved" | "pending" | "saving" | "retrying" | "conflict" | "signedOut" | "rejected" | "gone";

export type Autosave = {
  content: PageContent;
  state: SaveState;
  /** 内容を書き換える。保存は自動で行う。 */
  update: (change: (content: PageContent) => PageContent) => void;
  /** 待ち時間を飛ばして、いますぐ保存する。保存済みになったら true。 */
  flush: () => Promise<boolean>;
  /** 衝突したとき、この端末の内容で上書きする。 */
  overwrite: () => void;
};

/**
 * 編集内容の自動保存。保存は同時に1本だけ送り、送信中の変更は次の1回にまとめる。
 * 保存に成功したら、どこからも使われなくなったメディアを削除する。
 *
 * 応答が届かなかった保存は、サーバーに届いたかどうか分からない。次はまず同じ内容を同じ版番号で送り直す
 * （届いていれば「保存済み」、届いていなければ「保存」になる）。こうしないと、届いていた場合に、
 * 続きの変更が自分自身の保存と衝突したように見えてしまう。
 */
export function useAutosave(initial: { content: PageContent; revision: number }): Autosave {
  const [content, setContent] = useState(initial.content);
  const [state, setState] = useState<SaveState>("saved");

  const contentRef = useRef(initial.content);
  const revisionRef = useRef(initial.revision);
  const conflictRevisionRef = useRef<number | null>(null);
  const dirtyRef = useRef(false);
  /** ページが無くなった（スペースごと削除された）。保存できる見込みが無い。 */
  const goneRef = useRef(false);
  const stoppedRef = useRef(false);
  /** 送ったが、保存されたかどうか分からない内容。 */
  const unconfirmedRef = useRef<PageContent | null>(null);
  const inFlightRef = useRef<Promise<void> | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  /** この画面で見たことのあるメディアID。参照が外れたら保存後に削除する候補になる。 */
  const knownMediaRef = useRef(new Set(referencedMediaIds(initial.content)));
  const runRef = useRef<() => Promise<void>>(async () => undefined);

  const schedule = useCallback((delayMs: number) => {
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => void runRef.current(), delayMs);
  }, []);

  const run = useCallback(async () => {
    clearTimeout(timerRef.current);
    if (inFlightRef.current) {
      await inFlightRef.current;
      return;
    }
    if (!dirtyRef.current || stoppedRef.current) return;

    const snapshot = unconfirmedRef.current ?? contentRef.current;
    // 分からなかった内容を送り直す間に入った変更は、このあとの1回で送る
    dirtyRef.current = contentRef.current !== snapshot;
    setState("saving");

    const attempt = (async () => {
      try {
        const saved = await saveContent(revisionRef.current, snapshot);
        revisionRef.current = saved.revision;
        unconfirmedRef.current = null;
        // 保存済みの内容からも、編集中の内容からも使われていないメディアだけを消す
        const unused = unreferencedMediaIds(knownMediaRef.current, [snapshot, contentRef.current]);
        for (const id of unused) {
          knownMediaRef.current.delete(id);
          void deleteMedia(id).catch(() => undefined);
        }
        setState(dirtyRef.current ? "pending" : "saved");
        if (dirtyRef.current) schedule(DEBOUNCE_MS);
      } catch (cause) {
        dirtyRef.current = true;
        if (cause instanceof ApiError && cause.code === "revision_conflict") {
          conflictRevisionRef.current = cause.detail.currentRevision ?? null;
          stoppedRef.current = true;
          setState("conflict");
        } else if (cause instanceof ApiError && cause.status === 401) {
          stoppedRef.current = true;
          setState("signedOut");
        } else if (cause instanceof ApiError && cause.status === 404) {
          // 送り直しても変わらないので、再試行しない
          stoppedRef.current = true;
          goneRef.current = true;
          setState("gone");
        } else if (cause instanceof ApiError && cause.status === 400) {
          // 次に内容を書き換えたときに、もう一度送る
          unconfirmedRef.current = null;
          setState("rejected");
        } else {
          unconfirmedRef.current = snapshot;
          setState("retrying");
          schedule(RETRY_MS);
        }
      }
    })();
    inFlightRef.current = attempt;
    await attempt;
    inFlightRef.current = null;
  }, [schedule]);

  useEffect(() => {
    runRef.current = run;
  }, [run]);

  const update = useCallback(
    (change: (content: PageContent) => PageContent) => {
      const next = change(contentRef.current);
      contentRef.current = next;
      for (const id of referencedMediaIds(next)) knownMediaRef.current.add(id);
      dirtyRef.current = true;
      setContent(next);
      if (stoppedRef.current) return;
      setState((current) => (current === "saving" ? current : "pending"));
      schedule(DEBOUNCE_MS);
    },
    [schedule],
  );

  const flush = useCallback(async () => {
    await run();
    // 送信中に入った変更があれば、それも送ってから結果を返す
    if (dirtyRef.current && !stoppedRef.current) await run();
    return !dirtyRef.current;
  }, [run]);

  const overwrite = useCallback(() => {
    if (conflictRevisionRef.current === null) return;
    revisionRef.current = conflictRevisionRef.current;
    conflictRevisionRef.current = null;
    unconfirmedRef.current = null;
    stoppedRef.current = false;
    dirtyRef.current = true;
    void run();
  }, [run]);

  useEffect(() => {
    // 画面を離れる・アプリを切り替えるときは、待たずに保存を送る
    const onHide = () => {
      if (document.hidden) void runRef.current();
    };
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      // ページごと無くなっていたら、待っても保存できない。引き止めない
      if (goneRef.current) return;
      if (dirtyRef.current || inFlightRef.current) event.preventDefault();
    };
    document.addEventListener("visibilitychange", onHide);
    addEventListener("beforeunload", onBeforeUnload);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      removeEventListener("beforeunload", onBeforeUnload);
      clearTimeout(timerRef.current);
    };
  }, []);

  return { content, state, update, flush, overwrite };
}

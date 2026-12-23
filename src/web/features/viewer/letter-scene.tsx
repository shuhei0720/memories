import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { followScroll, letterLayout, letterWaits, readerIsAway, revealedByScroll, seenCount } from "./letter-pace";

type Props = { body: string; signature: string; onDone: (() => void) | null };

/** 書いているところの下に残す余白（px）。次の行の罫線が見えて、続きがあることが分かる。 */
const FOLLOW_MARGIN = 56;
/** 読む人が自分で送ったとき、頭がこの深さ（px）まで画面に入った字を出す。 */
const REVEAL_PEEK = 30;
/** 読む人が下へこれだけ（px）送ったら、先を読みたいとみなす（指が触れてすこし動いただけでは、文面を出さない）。 */
const REVEAL_AFTER = 24;
/** 送りが止まったとみなすまでの時間（ms）。指を離したあとの惰性の送りが終わるのを待つ。 */
const SETTLE_MS = 200;

/** 画面に見えている範囲と、その中での要素の位置（どちらも、送る枠の中身の上端から測る）。 */
const view = (box: HTMLElement) => ({ top: box.scrollTop, height: box.clientHeight });
const place = (box: HTMLElement, element: HTMLElement) => {
  const origin = box.getBoundingClientRect().top - box.scrollTop;
  const rect = element.getBoundingClientRect();
  return { top: rect.top - origin, bottom: rect.bottom - origin };
};

type PieceProps = { chars: string[]; shown: number; still: number };

/**
 * ひとまとまりの字。shown 字めまでを出す（書いているまとまりだけを描き直すために、まとまりごとに分けている）。
 * still 字めまでは、読む人が自分で送って出した字。にじませずに、そのまま出す。
 */
const Piece = memo(function Piece({ chars, shown, still }: PieceProps) {
  return (
    <>
      {chars.map((char, index) => (
        <span key={index} className="letter__char" data-shown={index < shown} data-still={index < still || undefined}>
          {char}
        </span>
      ))}
    </>
  );
});

/**
 * 手紙。罫線のある便箋に、文面が手で書いているように1字ずつ現れる。
 * 書いているところが画面の下に切れるときは、自動で送る。読む人が自分で先へ送れば、そこまではすぐに出す。
 * 書き終えると「つぎへ」が出て、読み終えたら自分で次へ進む。
 */
export function LetterScene({ body, signature, onDone }: Props) {
  const layout = useMemo(() => letterLayout(body, signature), [body, signature]);
  // 出す順は「本文の字 → 署名の字 → つぎへ」。waits は、それぞれを出す前に待つ時間
  const waits = useMemo(
    () => letterWaits(layout.paragraphs.map((paragraph) => paragraph.pieces.flatMap((piece) => piece.chars))),
    [layout],
  );
  const total = waits.length;
  const hasNext = onDone !== null;
  const [shown, setShown] = useState(0);
  /** 読む人が自分で送って出したのは、ここまで。 */
  const [still, setStill] = useState(0);

  const frame = useRef<HTMLDivElement>(null);
  /** 出す順に並べた要素（字、最後に「つぎへ」）。 */
  const items = useRef<HTMLElement[]>([]);
  const shownNow = useRef(0);
  /** 出ているもののうち、ここまでは下の端まで画面に入った。 */
  const seen = useRef(0);
  /** 次を出す時刻が来ている（いま出ているものが画面に入るのを待っている）。 */
  const due = useRef(false);
  /** 指が触れている。 */
  const touching = useRef(false);
  /** 読む人が自分で送りはじめたときの位置（指を離したあとの惰性の送りが止まるまで持つ。自分で送っていなければ null）。 */
  const manualFrom = useRef<number | null>(null);
  /** 読む人が上へ戻して読んでいる（読む人が自分で送ったあとにだけ見直す。画面の大きさが変わっただけでは変えない）。 */
  const away = useRef(false);
  const settleTimer = useRef<number | undefined>(undefined);

  useEffect(() => {
    items.current = Array.from(frame.current?.querySelectorAll<HTMLElement>(".letter__char, .letter__next") ?? []);
  }, [layout, hasNext]);

  /** 画面に入ったところを数え直す。出ているものがすべて画面に入っていれば true。 */
  const markSeen = useCallback((box: HTMLElement) => {
    const bottomOf = (at: number) => {
      const element = items.current[at];
      return element ? place(box, element).bottom : -Infinity;
    };
    seen.current = seenCount(view(box), bottomOf, seen.current, shownNow.current);
    return seen.current >= shownNow.current;
  }, []);

  /** 次を出す時刻が来ていれば、出す。 */
  const release = useCallback(() => {
    if (!due.current) return;
    due.current = false;
    const next = Math.min(total, shownNow.current + 1);
    setShown((now) => Math.max(now, next));
  }, [total]);

  /**
   * 書いているところが画面の下に切れていれば、送る。まだ画面に入っていないものの頭が、上に切れないところまで。
   * 読む人が自分で送っている最中と、上へ戻して読んでいるとき（最後に画面に入った字が、画面の下に外れているとき）は送らない。
   */
  const follow = useCallback((box: HTMLElement) => {
    if (touching.current || manualFrom.current !== null || away.current) return;
    const first = items.current[seen.current];
    const newest = items.current[shownNow.current - 1];
    if (!first || !newest) return;
    const top = followScroll(view(box), { top: place(box, first).top, bottom: place(box, newest).bottom }, FOLLOW_MARGIN);
    if (top === null) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    box.scrollTo({ top, behavior: reduced ? "auto" : "smooth" });
  }, []);

  /** 出ているものがすべて画面に入っていれば次を出し、切れていれば送る。 */
  const catchUp = useCallback(() => {
    const box = frame.current;
    if (!box) return;
    if (markSeen(box)) release();
    else follow(box);
  }, [markSeen, release, follow]);

  // 出したものが画面の下に切れていれば送る。間をおいて、画面に入っていれば次を出す
  // （入っていなければ、入るまで待つ。読む人を置いて先へ進まないように）
  useEffect(() => {
    shownNow.current = shown;
    due.current = false;
    const box = frame.current;
    if (box && !markSeen(box)) follow(box);
    if (shown >= total) return;
    const timer = window.setTimeout(() => {
      due.current = true;
      catchUp();
    }, waits[shown] ?? 0);
    return () => window.clearTimeout(timer);
  }, [shown, total, waits, markSeen, follow, catchUp]);

  /** 送りが止まるのを待ってから、続きを進める（指が触れているあいだは、離すまで待つ）。 */
  const settle = useCallback(() => {
    window.clearTimeout(settleTimer.current);
    settleTimer.current = window.setTimeout(() => {
      if (touching.current) return;
      const box = frame.current;
      // 読む人が自分で送ったあとは、上へ戻して読んでいるかを見直す
      if (box && manualFrom.current !== null) {
        markSeen(box);
        const lastSeen = items.current[seen.current - 1];
        away.current = lastSeen !== undefined && readerIsAway(view(box), place(box, lastSeen).bottom);
      }
      manualFrom.current = null;
      catchUp();
    }, SETTLE_MS);
  }, [catchUp, markSeen]);

  useEffect(() => () => window.clearTimeout(settleTimer.current), []);

  // 画面の大きさが変わったとき（向きを変えたときなど）も、書いているところを追い直す
  useEffect(() => {
    const box = frame.current;
    if (!box || typeof ResizeObserver !== "function") return;
    const observer = new ResizeObserver(() => catchUp());
    observer.observe(box);
    return () => observer.disconnect();
  }, [catchUp]);

  const beginManual = () => {
    const box = frame.current;
    if (box && manualFrom.current === null) manualFrom.current = Math.max(0, box.scrollTop);
    settle();
  };

  const onScroll = () => {
    const box = frame.current;
    if (!box) return;
    const from = manualFrom.current;
    // 読む人が自分で下へ送ったら、画面に入ったところまでは待たずに出す
    if (from !== null && Math.max(0, box.scrollTop) - from >= REVEAL_AFTER && shownNow.current < total) {
      const topOf = (at: number) => {
        const element = items.current[at];
        return element ? place(box, element).top : Infinity;
      };
      const next = revealedByScroll(view(box), topOf, shownNow.current, total, REVEAL_PEEK);
      if (next > shownNow.current) {
        setShown((now) => Math.max(now, next));
        setStill((now) => Math.max(now, next));
      }
    }
    if (markSeen(box)) release();
    settle();
  };

  return (
    <div
      className="letter"
      ref={frame}
      onScroll={onScroll}
      onWheel={beginManual}
      onTouchStart={() => (touching.current = true)}
      onTouchMove={beginManual}
      onTouchEnd={() => {
        touching.current = false;
        settle();
      }}
      onTouchCancel={() => {
        touching.current = false;
        settle();
      }}
    >
      <div className="sheet letter__paper">
        {layout.paragraphs.map((paragraph) => (
          <p
            key={paragraph.start}
            className={paragraph.signature ? "letter__signature" : "letter__paragraph"}
            data-shown={shown > paragraph.start}
          >
            {paragraph.pieces.map((piece) => (
              <Piece
                key={piece.start}
                chars={piece.chars}
                shown={Math.max(0, Math.min(piece.chars.length, shown - piece.start))}
                still={Math.max(0, Math.min(piece.chars.length, still - piece.start))}
              />
            ))}
          </p>
        ))}
      </div>
      {onDone && (
        <div className="letter__next" data-shown={shown >= total}>
          <button type="button" className="ink-button" onClick={onDone}>
            つぎへ
          </button>
        </div>
      )}
    </div>
  );
}

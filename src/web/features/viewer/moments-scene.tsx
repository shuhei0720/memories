import { type CSSProperties, type PointerEvent, useEffect, useReducer, useRef, useState } from "react";
import { mediaUrl } from "../../../shared/media/media-api";
import { momentDurationMs } from "../../../shared/page/moment-duration";
import type { Moment } from "../../../shared/page/page-content";
import { initialMomentsState, type LoadState, loadTimeoutMs, reduceMoments } from "./moments-playback";
import { usePrefetchImages } from "./use-prefetch-images";

type Props = { moments: Moment[]; onDone: (() => void) | null };

/** 読み込みに失敗した写真を、取り直すまでの間隔（一瞬の圏外で写真を飛ばさないため、時間切れまで取り直す）。 */
const RELOAD_MS = 1200;
/** 画面に載せる前後1枚のさらに先を、何枚ぶん先に取り寄せておくか。 */
const PREFETCH_AHEAD = 3;
/** これより長く押していたら「止めて見ていた」とみなし、離しても写真を送らない。 */
const HOLD_MS = 350;
/** 画面の左側のこの割合をタップすると前の写真へ戻る。 */
const BACK_ZONE = 0.3;
const TICK_MS = 100;
/** 一言がこの字数・行数を超えたら、小さい字で組む（写真の場所を取りすぎないように）。 */
const LONG_CAPTION = { chars: 60, lines: 3 };
/** 写真が切り替わる重なりの時間。ゆっくり動かすアニメーションはこの分だけ長く続ける。 */
const CROSSFADE_MS = 1600;

function isLongCaption(caption: string): boolean {
  return Array.from(caption).length > LONG_CAPTION.chars || caption.split("\n").length > LONG_CAPTION.lines;
}

/**
 * 写真のムービー。1枚ずつ自動で進み、タップで前後に送れ、押している間は止まる。
 * 進行は CSS アニメーションの終了ではなくタイマーで数える（動きを減らす設定でも同じ時間で進むように）。
 */
export function MomentsScene({ moments, onDone }: Props) {
  const [state, dispatch] = useReducer(reduceMoments, moments.length, initialMomentsState);
  const [held, setHeld] = useState(false);
  /** 写真ごとの取り直しの回数。増やすと、その写真の <img> を作り直して取り直す。 */
  const [reloads, setReloads] = useState<Record<number, number>>({});
  const reloadTimers = useRef(new Set<ReturnType<typeof setTimeout>>());
  const pressedAt = useRef(0);

  const { index, elapsedMs, done } = state.playback;
  const current = moments[index];
  const currentLoad: LoadState = state.loads[index] ?? "loading";
  const durationMs = current ? momentDurationMs(current.caption) : 0;
  const playing = currentLoad === "ready" && !held && !done;
  const timeoutMs = loadTimeoutMs(state);

  // 表示時間を数える。写真が出るまで・押している間・画面が隠れている間は数えない
  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => {
      if (!document.hidden) dispatch({ type: "tick", ms: TICK_MS, durationMs });
    }, TICK_MS);
    return () => clearInterval(timer);
  }, [playing, durationMs, index]);

  // 読み込みが終わらない写真で止まらない
  useEffect(() => {
    if (currentLoad !== "loading") return;
    const timer = setTimeout(() => dispatch({ type: "timedOut", index }), timeoutMs);
    return () => clearTimeout(timer);
  }, [currentLoad, index, timeoutMs]);

  useEffect(() => {
    const timers = reloadTimers.current;
    return () => {
      for (const timer of timers) clearTimeout(timer);
    };
  }, []);

  // 少し先の写真まで取り寄せておく（電波が一瞬切れても、次の写真はもう手元にある）
  usePrefetchImages(moments.slice(index + 2, index + 2 + PREFETCH_AHEAD).map((moment) => mediaUrl(moment.mediaId)));

  // 読み込みの失敗は、すぐには「読めない写真」と決めず、間隔をあけて取り直す。飛ばすのは時間切れのときだけ
  const reloadLater = (position: number) => {
    const timer = setTimeout(() => {
      reloadTimers.current.delete(timer);
      setReloads((counts) => ({ ...counts, [position]: (counts[position] ?? 0) + 1 }));
    }, RELOAD_MS);
    reloadTimers.current.add(timer);
  };

  useEffect(() => {
    if (done) onDone?.();
  }, [done, onDone]);

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    pressedAt.current = performance.now();
    setHeld(true);
  };

  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    if (!held) return;
    setHeld(false);
    if (performance.now() - pressedAt.current > HOLD_MS) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const back = event.clientX - bounds.left < bounds.width * BACK_ZONE;
    dispatch({ type: back ? "backward" : "forward" });
  };

  if (!current) return null;

  // 表示中と前後1枚だけを画面に載せる（枚数が多くてもメモリを使いすぎない。次の1枚の先読みも兼ねる）
  const mounted = moments
    .map((moment, position) => ({ moment, position }))
    .filter(({ position }) => Math.abs(position - index) <= 1);

  return (
    <div
      className="moments"
      data-held={held}
      data-testid="moments"
      data-index={index}
      onPointerDown={onPointerDown}
      onPointerUp={onPointerUp}
      onPointerCancel={() => setHeld(false)}
      onPointerLeave={() => setHeld(false)}
      onContextMenu={(event) => event.preventDefault()}
    >
      {mounted.map(({ moment, position }) => {
        const reload = reloads[position] ?? 0;
        // 取り直すときは、失敗した取得の結果が使い回されないようにアドレスを変える
        const url = reload === 0 ? mediaUrl(moment.mediaId) : `${mediaUrl(moment.mediaId)}?retry=${reload}`;
        const style = {
          "--duration": `${momentDurationMs(moment.caption) + CROSSFADE_MS}ms`,
          "--ratio": moment.width / moment.height,
        } as CSSProperties;
        return (
          <div
            key={moment.id}
            className="moment"
            data-active={position === index && state.loads[position] === "ready"}
            data-drift={position % 4}
            style={style}
          >
            {/* 白いふちのついた、写真のプリント */}
            <div className="moment__print">
              <div className="moment__crop">
                <img
                  key={reload}
                  className="moment__photo"
                  src={url}
                  alt=""
                  width={moment.width}
                  height={moment.height}
                  draggable={false}
                  decoding="async"
                  onLoad={() => dispatch({ type: "loaded", index: position })}
                  onError={() => reloadLater(position)}
                />
              </div>
            </div>
          </div>
        );
      })}

      <ol className="moments__progress" aria-hidden="true">
        {moments.map((moment, position) => {
          const filled = position < index ? 1 : position > index ? 0 : Math.min(1, elapsedMs / durationMs);
          return (
            <li key={moment.id}>
              <span style={{ transform: `scaleX(${filled})` }} />
            </li>
          );
        })}
      </ol>

      {currentLoad === "loading" && (
        <p className="moments__loading">
          読み込んでいます…
          {state.timeouts > 0 && <span>画面の右側をタップすると、次へ進めます</span>}
        </p>
      )}

      {/* 写真の下の余白。言葉がない写真でも高さを保ち、短い一言なら写真の大きさが1枚ごとに変わらないようにする */}
      <div className="moments__foot" data-long={isLongCaption(current.caption)}>
        {(current.label || current.caption) && currentLoad === "ready" && (
          <div className="moments__words" key={current.id}>
            {current.label && <p className="moments__label">{current.label}</p>}
            {current.caption && <p className="moments__caption">{current.caption}</p>}
          </div>
        )}
      </div>

      <p className="visually-hidden" aria-live="polite">
        {index + 1} / {moments.length}
        {current.label ? ` ${current.label}` : ""}
        {current.caption ? ` ${current.caption}` : ""}
      </p>
    </div>
  );
}

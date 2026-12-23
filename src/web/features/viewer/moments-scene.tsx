import { type CSSProperties, type PointerEvent, useEffect, useReducer, useRef, useState } from "react";
import { mediaUrl } from "../../../shared/media/media-api";
import { momentDurationMs } from "../../../shared/page/moment-duration";
import type { Moment } from "../../../shared/page/page-content";
import { backward, forward, INITIAL_PLAYBACK, type Playback, tick } from "./moments-playback";

type Props = { moments: Moment[]; onDone: (() => void) | null };

/** 写真が読み込めないまま待つ上限。過ぎたらその写真を飛ばす。 */
const LOAD_TIMEOUT_MS = 6000;
/** これより長く押していたら「止めて見ていた」とみなし、離しても写真を送らない。 */
const HOLD_MS = 350;
/** 画面の左側のこの割合をタップすると前の写真へ戻る。 */
const BACK_ZONE = 0.3;
const TICK_MS = 100;
/** 写真が切り替わる重なりの時間。ゆっくり動かすアニメーションはこの分だけ長く続ける。 */
const CROSSFADE_MS = 1600;

type LoadState = "loading" | "ready" | "failed";
type State = { playback: Playback; loads: Record<number, LoadState>; count: number };
type Action =
  | { type: "tick"; durationMs: number }
  | { type: "forward" }
  | { type: "backward" }
  | { type: "loaded"; index: number }
  | { type: "failed"; index: number };

function reduce(state: State, action: Action): State {
  const isUnavailable = (index: number) => state.loads[index] === "failed";
  switch (action.type) {
    case "tick":
      return { ...state, playback: tick(state.playback, TICK_MS, action.durationMs, state.count, isUnavailable) };
    case "forward":
      return { ...state, playback: forward(state.playback, state.count, isUnavailable) };
    case "backward":
      return { ...state, playback: backward(state.playback, isUnavailable) };
    case "loaded":
      // 時間切れで飛ばした写真が後から届いても、飛ばした扱いのままにする
      if (state.loads[action.index] !== undefined) return state;
      return { ...state, loads: { ...state.loads, [action.index]: "ready" } };
    case "failed": {
      if (state.loads[action.index] === "failed") return state;
      const loads: Record<number, LoadState> = { ...state.loads, [action.index]: "failed" };
      // 表示中の写真が読み込めなければ、止まらずに次へ進む（NFR-004）
      const playback =
        action.index === state.playback.index
          ? forward(state.playback, state.count, (index) => loads[index] === "failed")
          : state.playback;
      return { ...state, loads, playback };
    }
  }
}

/**
 * 写真のムービー。1枚ずつ自動で進み、タップで前後に送れ、押している間は止まる。
 * 進行は CSS アニメーションの終了ではなくタイマーで数える（動きを減らす設定でも同じ時間で進むように）。
 */
export function MomentsScene({ moments, onDone }: Props) {
  const [state, dispatch] = useReducer(reduce, { playback: INITIAL_PLAYBACK, loads: {}, count: moments.length });
  const [held, setHeld] = useState(false);
  const pressedAt = useRef(0);

  const { index, elapsedMs, done } = state.playback;
  const current = moments[index];
  const currentLoad: LoadState = state.loads[index] ?? "loading";
  const durationMs = current ? momentDurationMs(current.caption) : 0;
  const playing = currentLoad === "ready" && !held && !done;

  // 表示時間を数える。写真が出るまで・押している間・画面が隠れている間は数えない
  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => {
      if (!document.hidden) dispatch({ type: "tick", durationMs });
    }, TICK_MS);
    return () => clearInterval(timer);
  }, [playing, durationMs, index]);

  // 読み込みが終わらない写真で止まらない
  useEffect(() => {
    if (currentLoad !== "loading") return;
    const timer = setTimeout(() => dispatch({ type: "failed", index }), LOAD_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [currentLoad, index]);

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
        const url = mediaUrl(moment.mediaId);
        const style = { "--duration": `${momentDurationMs(moment.caption) + CROSSFADE_MS}ms` } as CSSProperties;
        return (
          <div
            key={moment.id}
            className="moment"
            data-active={position === index && state.loads[position] === "ready"}
            data-drift={position % 4}
            style={style}
          >
            <div className="moment__backdrop" style={{ backgroundImage: `url("${url}")` }} />
            <img
              className="moment__photo"
              src={url}
              alt=""
              width={moment.width}
              height={moment.height}
              draggable={false}
              decoding="async"
              onLoad={() => dispatch({ type: "loaded", index: position })}
              onError={() => dispatch({ type: "failed", index: position })}
            />
          </div>
        );
      })}

      <div className="moments__shade" aria-hidden="true" />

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

      {currentLoad === "loading" && <p className="moments__loading">読み込んでいます…</p>}

      {(current.label || current.caption) && currentLoad === "ready" && (
        <div className="moments__words" key={current.id}>
          {current.label && <p className="moments__label">{current.label}</p>}
          {current.caption && <p className="moments__caption">{current.caption}</p>}
        </div>
      )}

      <p className="visually-hidden" aria-live="polite">
        {index + 1} / {moments.length}
        {current.label ? ` ${current.label}` : ""}
        {current.caption ? ` ${current.caption}` : ""}
      </p>
    </div>
  );
}

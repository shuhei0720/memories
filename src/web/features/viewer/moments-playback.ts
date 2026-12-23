/** 写真ムービーの再生位置。done は最後の写真まで見終えたことを表す。 */
export type Playback = { index: number; elapsedMs: number; done: boolean };

export const INITIAL_PLAYBACK: Playback = { index: 0, elapsedMs: 0, done: false };

/** その番号の写真が表示できない（読み込めなかった）かどうか。 */
export type IsUnavailable = (index: number) => boolean;

/** 次の表示できる写真へ進む。残りがなければ、いまの位置のまま done にする。 */
export function forward(playback: Playback, count: number, isUnavailable: IsUnavailable): Playback {
  if (playback.done) return playback;
  for (let index = playback.index + 1; index < count; index++) {
    if (!isUnavailable(index)) return { index, elapsedMs: 0, done: false };
  }
  return { ...playback, done: true };
}

/** 前の表示できる写真へ戻る。前がなければ、いまの写真を最初から見せ直す。 */
export function backward(playback: Playback, isUnavailable: IsUnavailable): Playback {
  if (!playback.done) {
    for (let index = playback.index - 1; index >= 0; index--) {
      if (!isUnavailable(index)) return { index, elapsedMs: 0, done: false };
    }
  }
  return { index: playback.index, elapsedMs: 0, done: false };
}

/** 時間を進める。表示時間を使い切ったら次の写真へ進む。 */
export function tick(
  playback: Playback,
  ms: number,
  durationMs: number,
  count: number,
  isUnavailable: IsUnavailable,
): Playback {
  if (playback.done) return playback;
  const elapsedMs = playback.elapsedMs + ms;
  if (elapsedMs < durationMs) return { ...playback, elapsedMs };
  return forward({ ...playback, elapsedMs }, count, isUnavailable);
}

/** 写真1枚の読み込みの状態。failed は、待っても届かずに飛ばしたことを表す。 */
export type LoadState = "loading" | "ready" | "failed";

/** 写真ムービー全体の状態。loads に無い番号は、まだ読み込み中。 */
export type MomentsState = { playback: Playback; loads: Record<number, LoadState>; count: number };

export type MomentsAction =
  | { type: "tick"; ms: number; durationMs: number }
  | { type: "forward" }
  | { type: "backward" }
  | { type: "loaded"; index: number }
  /** 待つ上限を過ぎても読み込めなかった。 */
  | { type: "timedOut"; index: number };

export function initialMomentsState(count: number): MomentsState {
  return { playback: INITIAL_PLAYBACK, loads: {}, count };
}

export function reduceMoments(state: MomentsState, action: MomentsAction): MomentsState {
  const isUnavailable = (index: number) => state.loads[index] === "failed";
  switch (action.type) {
    case "tick":
      return { ...state, playback: tick(state.playback, action.ms, action.durationMs, state.count, isUnavailable) };
    case "forward":
      return { ...state, playback: forward(state.playback, state.count, isUnavailable) };
    case "backward":
      return { ...state, playback: backward(state.playback, isUnavailable) };
    case "loaded":
      // 飛ばした写真でも、あとから届けば表示できる（戻って見られる）
      if (state.loads[action.index] === "ready") return state;
      return { ...state, loads: { ...state.loads, [action.index]: "ready" } };
    case "timedOut": {
      if (state.loads[action.index] !== undefined) return state;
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

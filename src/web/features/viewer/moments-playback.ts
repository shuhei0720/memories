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

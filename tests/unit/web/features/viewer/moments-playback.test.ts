import { describe, expect, it } from "vitest";
import {
  backward,
  forward,
  INITIAL_PLAYBACK,
  initialMomentsState,
  loadTimeoutMs,
  type MomentsState,
  reduceMoments,
  tick,
} from "../../../../../src/web/features/viewer/moments-playback";

const allAvailable = () => false;
const unavailable =
  (...indexes: number[]) =>
  (index: number) =>
    indexes.includes(index);

describe("写真ムービーの再生位置", () => {
  it("最初は1枚目の先頭から始まる", () => {
    expect(INITIAL_PLAYBACK).toEqual({ index: 0, elapsedMs: 0, done: false });
  });

  describe("進む", () => {
    it("次の写真の先頭へ進む", () => {
      expect(forward({ index: 0, elapsedMs: 3000, done: false }, 3, allAvailable)).toEqual({ index: 1, elapsedMs: 0, done: false });
    });

    it("最後の写真の次は、位置を変えずに見終えた状態になる", () => {
      expect(forward({ index: 2, elapsedMs: 3000, done: false }, 3, allAvailable)).toEqual({ index: 2, elapsedMs: 3000, done: true });
    });

    it("表示できない写真は飛ばす", () => {
      expect(forward({ index: 0, elapsedMs: 100, done: false }, 4, unavailable(1, 2))).toEqual({ index: 3, elapsedMs: 0, done: false });
    });

    it("残りがすべて表示できなければ、見終えた状態になる", () => {
      expect(forward({ index: 0, elapsedMs: 100, done: false }, 3, unavailable(1, 2)).done).toBe(true);
    });

    it("1枚も表示できなくても、見終えた状態になって止まらない", () => {
      expect(forward(INITIAL_PLAYBACK, 2, unavailable(0, 1)).done).toBe(true);
      expect(forward(INITIAL_PLAYBACK, 0, allAvailable).done).toBe(true);
    });

    it("見終えた後にさらに進めても変わらない", () => {
      const done = { index: 2, elapsedMs: 3000, done: true };
      expect(forward(done, 3, allAvailable)).toEqual(done);
    });
  });

  describe("戻る", () => {
    it("前の写真の先頭へ戻る", () => {
      expect(backward({ index: 2, elapsedMs: 1200, done: false }, allAvailable)).toEqual({ index: 1, elapsedMs: 0, done: false });
    });

    it("1枚目では、同じ写真を最初から見せ直す", () => {
      expect(backward({ index: 0, elapsedMs: 1200, done: false }, allAvailable)).toEqual({ index: 0, elapsedMs: 0, done: false });
    });

    it("表示できない写真は飛ばして戻る", () => {
      expect(backward({ index: 3, elapsedMs: 1200, done: false }, unavailable(1, 2))).toEqual({ index: 0, elapsedMs: 0, done: false });
    });

    it("前がすべて表示できなければ、いまの写真を最初から見せ直す", () => {
      expect(backward({ index: 2, elapsedMs: 1200, done: false }, unavailable(0, 1))).toEqual({ index: 2, elapsedMs: 0, done: false });
    });

    it("見終えた状態から戻ると、最後の写真をもう一度見せる", () => {
      expect(backward({ index: 2, elapsedMs: 5000, done: true }, allAvailable)).toEqual({ index: 2, elapsedMs: 0, done: false });
    });
  });

  describe("時間を進める", () => {
    it("表示時間に届くまでは、経過時間だけが増える", () => {
      expect(tick({ index: 0, elapsedMs: 4300, done: false }, 100, 4500, 3, allAvailable)).toEqual({ index: 0, elapsedMs: 4400, done: false });
    });

    it("表示時間ちょうどで次の写真へ進む", () => {
      expect(tick({ index: 0, elapsedMs: 4400, done: false }, 100, 4500, 3, allAvailable)).toEqual({ index: 1, elapsedMs: 0, done: false });
    });

    it("最後の写真で表示時間を使い切ると、見終えた状態になる", () => {
      expect(tick({ index: 2, elapsedMs: 4400, done: false }, 100, 4500, 3, allAvailable)).toEqual({ index: 2, elapsedMs: 4500, done: true });
    });

    it("見終えた後は時間が進まない", () => {
      const done = { index: 2, elapsedMs: 4500, done: true };
      expect(tick(done, 100, 4500, 3, allAvailable)).toEqual(done);
    });
  });
});

describe("写真の読み込みと再生位置をあわせた状態", () => {
  const start = (count: number): MomentsState => initialMomentsState(count);

  it("読み込めた写真は表示できる状態になる", () => {
    expect(reduceMoments(start(3), { type: "loaded", index: 0 }).loads[0]).toBe("ready");
  });

  it("表示中の写真が時間切れになったら、その写真を飛ばして次へ進む", () => {
    const next = reduceMoments(start(3), { type: "timedOut", index: 0 });
    expect(next.loads[0]).toBe("failed");
    expect(next.playback).toEqual({ index: 1, elapsedMs: 0, done: false });
  });

  it("時間切れの知らせが遅れて届いても、もう読み込めている写真は飛ばさない", () => {
    const ready = reduceMoments(start(3), { type: "loaded", index: 0 });
    expect(reduceMoments(ready, { type: "timedOut", index: 0 })).toEqual(ready);
  });

  it("表示中でない写真の時間切れでは、再生位置は変わらない", () => {
    const next = reduceMoments(start(3), { type: "timedOut", index: 2 });
    expect(next.loads[2]).toBe("failed");
    expect(next.playback.index).toBe(0);
  });

  it("飛ばした写真も、あとで読み込めたら表示できる状態に戻る（戻って見られる）", () => {
    const skipped = reduceMoments(start(3), { type: "timedOut", index: 0 });
    const recovered = reduceMoments(skipped, { type: "loaded", index: 0 });
    expect(recovered.loads[0]).toBe("ready");
    expect(reduceMoments(recovered, { type: "backward" }).playback.index).toBe(0);
  });

  it("すべての写真が時間切れになっても、見終えた状態になって止まらない", () => {
    let state = start(2);
    state = reduceMoments(state, { type: "timedOut", index: 0 });
    state = reduceMoments(state, { type: "timedOut", index: 1 });
    expect(state.playback.done).toBe(true);
  });

  it("時間を進めると、表示時間を使い切ったところで次の写真へ進む", () => {
    let state = reduceMoments(start(2), { type: "loaded", index: 0 });
    state = reduceMoments(state, { type: "tick", ms: 100, durationMs: 200 });
    expect(state.playback).toEqual({ index: 0, elapsedMs: 100, done: false });
    state = reduceMoments(state, { type: "tick", ms: 100, durationMs: 200 });
    expect(state.playback).toEqual({ index: 1, elapsedMs: 0, done: false });
  });
});

describe("読み込めない写真を待つ時間", () => {
  const timedOut = (state: MomentsState, index: number) => reduceMoments(state, { type: "timedOut", index });

  it("ふだんは6秒待つ（一瞬の圏外で写真を飛ばさない）", () => {
    expect(loadTimeoutMs(initialMomentsState(10))).toBe(6000);
    expect(loadTimeoutMs(timedOut(initialMomentsState(10), 0))).toBe(6000);
  });

  it("2枚つづけて時間切れになったら、以後は1.5秒だけ待つ（読めない写真が続いても、長く止まって見えないように）", () => {
    const state = timedOut(timedOut(initialMomentsState(10), 0), 1);
    expect(loadTimeoutMs(state)).toBe(1500);
    expect(loadTimeoutMs(timedOut(state, 2))).toBe(1500);
  });

  it("1枚でも読み込めたら、6秒に戻る", () => {
    const state = timedOut(timedOut(initialMomentsState(10), 0), 1);
    expect(loadTimeoutMs(reduceMoments(state, { type: "loaded", index: 2 }))).toBe(6000);
  });
});

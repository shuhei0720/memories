import { describe, expect, it } from "vitest";
import { backward, forward, INITIAL_PLAYBACK, tick } from "../../../../../src/web/features/viewer/moments-playback";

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

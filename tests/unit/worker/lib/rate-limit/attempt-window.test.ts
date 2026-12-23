import { describe, expect, it } from "vitest";
import {
  admitAttempt,
  ATTEMPT_WINDOW_MS,
  MAX_ATTEMPTS,
  type AttemptWindow,
} from "../../../../../src/worker/lib/rate-limit/attempt-window";

const START = 1_700_000_000_000;
const WINDOW_END = START + ATTEMPT_WINDOW_MS;

/** 窓の開始時刻から count 回だけ試行を数えた状態を作る。 */
function afterAttempts(count: number): AttemptWindow | null {
  let state: AttemptWindow | null = null;
  for (let i = 0; i < count; i += 1) {
    const decision = admitAttempt(state, START);
    if (!decision.allowed) throw new Error("準備中に拒否された");
    state = decision.next;
  }
  return state;
}

describe("試行回数の窓", () => {
  it("方針は5分の窓で10回", () => {
    expect(ATTEMPT_WINDOW_MS).toBe(5 * 60 * 1000);
    expect(MAX_ATTEMPTS).toBe(10);
  });

  it("記録がなければ許可し、その時刻から窓を始めて1回と数える", () => {
    expect(admitAttempt(null, START)).toEqual({
      allowed: true,
      next: { windowStartedAt: START, attempts: 1 },
      remainingAttempts: 9,
    });
  });

  it("同じ窓の中では回数だけが増え、窓の開始時刻は動かない", () => {
    expect(admitAttempt(afterAttempts(3), START + 1000)).toEqual({
      allowed: true,
      next: { windowStartedAt: START, attempts: 4 },
      remainingAttempts: 6,
    });
  });

  it("9回試した後の10回目は許可され（残り0回）、10回試した後は拒否される", () => {
    const tenth = admitAttempt(afterAttempts(9), START + 1);
    expect(tenth).toMatchObject({ allowed: true, remainingAttempts: 0 });
    expect(admitAttempt(afterAttempts(10), START + 1).allowed).toBe(false);
  });

  it("上限に達した窓は、終了の1ms前までは拒否し、終了ちょうどで再び許可する", () => {
    const full = afterAttempts(10);
    expect(admitAttempt(full, WINDOW_END - 1)).toEqual({ allowed: false, retryAfterSec: 1 });
    expect(admitAttempt(full, WINDOW_END)).toEqual({
      allowed: true,
      next: { windowStartedAt: WINDOW_END, attempts: 1 },
      remainingAttempts: 9,
    });
  });

  it("窓の途中で拒否するときは、窓の終わりまでの残り秒数（切り上げ）を返す", () => {
    const full = afterAttempts(10);
    expect(admitAttempt(full, START + 60_000)).toEqual({ allowed: false, retryAfterSec: 240 });
    expect(admitAttempt(full, START + 60_001)).toEqual({ allowed: false, retryAfterSec: 240 });
    expect(admitAttempt(full, START)).toEqual({ allowed: false, retryAfterSec: 300 });
  });

  it("上限に達していない窓も、終了後は新しい窓として数え直す", () => {
    expect(admitAttempt(afterAttempts(4), WINDOW_END + 5)).toEqual({
      allowed: true,
      next: { windowStartedAt: WINDOW_END + 5, attempts: 1 },
      remainingAttempts: 9,
    });
  });
});

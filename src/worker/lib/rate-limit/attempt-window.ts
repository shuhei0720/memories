/**
 * 試行回数の窓（ログインと合言葉の共通の方針）。
 * 5分の窓で10回まで試せる。上限に達したら、その窓が終わるまで拒否する。
 * 「先に数えてから照合する」ために、許可するときは今回の試行を数えた後の状態を返す。
 */

export const ATTEMPT_WINDOW_MS = 5 * 60 * 1000;
export const MAX_ATTEMPTS = 10;

export type AttemptWindow = { windowStartedAt: number; attempts: number };

export type AttemptDecision =
  /** next: 今回の試行を数えた後の状態（これを保存できたリクエストだけが照合に進む）。 */
  | { allowed: true; next: AttemptWindow; remainingAttempts: number }
  | { allowed: false; retryAfterSec: number };

export function admitAttempt(state: AttemptWindow | null, now: number): AttemptDecision {
  const windowEnd = state === null ? now : state.windowStartedAt + ATTEMPT_WINDOW_MS;
  if (state === null || now >= windowEnd) {
    return { allowed: true, next: { windowStartedAt: now, attempts: 1 }, remainingAttempts: MAX_ATTEMPTS - 1 };
  }
  if (state.attempts >= MAX_ATTEMPTS) {
    return { allowed: false, retryAfterSec: Math.ceil((windowEnd - now) / 1000) };
  }
  const attempts = state.attempts + 1;
  return {
    allowed: true,
    next: { windowStartedAt: state.windowStartedAt, attempts },
    remainingAttempts: MAX_ATTEMPTS - attempts,
  };
}

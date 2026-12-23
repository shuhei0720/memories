import { admitAttempt, type AttemptWindow } from "./attempt-window";

/**
 * 試行の予約。「先に数えてから照合する」ことで、並行したリクエストが上限をすり抜けるのを防ぐ。
 * 今回の試行を数えた状態を条件付きで保存できたリクエストだけが、照合に進める。
 */

/** 試行回数の保存先。機能ごとの repository が、自分のキーと保存形式で実装する。 */
export type AttemptStore = {
  /**
   * 現在の窓（記録が無ければ null）と、それを読んだ時点から変わっていなければ書き込む save を返す。
   * save は、他の更新に先を越されていたら書かずに false を返す。
   */
  load(): Promise<{ window: AttemptWindow | null; save(next: AttemptWindow): Promise<boolean> }>;
};

export type AttemptReservation =
  | { allowed: true; remainingAttempts: number }
  | {
      allowed: false;
      retryAfterSec: number;
      /** limit: 上限に達している / contention: 競合が続いて数えられなかった / storage_error: 保存先の失敗 */
      reason: "limit" | "contention" | "storage_error";
      cause?: unknown;
    };

/** 競合したときに読み直して判定し直す回数の上限（初回を含む）。 */
const MAX_RESERVE_TRIES = 3;

/** 上限以外の理由（競合・保存先の失敗）で拒否するときに案内する待ち時間。 */
const BUSY_RETRY_AFTER_SEC = 3;

export async function reserveAttempt(store: AttemptStore, now: number): Promise<AttemptReservation> {
  try {
    for (let attempt = 0; attempt < MAX_RESERVE_TRIES; attempt += 1) {
      const { window, save } = await store.load();
      const decision = admitAttempt(window, now);
      if (!decision.allowed) return { allowed: false, retryAfterSec: decision.retryAfterSec, reason: "limit" };
      if (await save(decision.next)) return { allowed: true, remainingAttempts: decision.remainingAttempts };
    }
    return { allowed: false, retryAfterSec: BUSY_RETRY_AFTER_SEC, reason: "contention" };
  } catch (cause) {
    // 数えられなかった試行は照合させない（fail closed）
    return { allowed: false, retryAfterSec: BUSY_RETRY_AFTER_SEC, reason: "storage_error", cause };
  }
}

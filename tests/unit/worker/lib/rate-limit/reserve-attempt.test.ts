import { describe, expect, it } from "vitest";
import { ATTEMPT_WINDOW_MS, type AttemptWindow } from "../../../../../src/worker/lib/rate-limit/attempt-window";
import { reserveAttempt, type AttemptStore } from "../../../../../src/worker/lib/rate-limit/reserve-attempt";

const NOW = 1_700_000_000_000;

/** 条件付き書き込みを真似る、メモリ上の保存先。loseFirst 回だけ「他の更新に先を越された」ことにする。 */
function memoryStore(initial: AttemptWindow | null, loseFirst = 0) {
  const state = { window: initial, version: 0, loads: 0, losses: loseFirst };
  const store: AttemptStore = {
    async load() {
      state.loads += 1;
      const readVersion = state.version;
      return {
        window: state.window,
        async save(next) {
          if (state.losses > 0) {
            // 読んでから書くまでの間に、別のリクエストが1回分を数えた
            state.losses -= 1;
            state.window = { windowStartedAt: state.window?.windowStartedAt ?? NOW, attempts: (state.window?.attempts ?? 0) + 1 };
            state.version += 1;
          }
          if (state.version !== readVersion) return false;
          state.window = next;
          state.version += 1;
          return true;
        },
      };
    },
  };
  return { store, state };
}

describe("試行の予約（先に数えてから照合する）", () => {
  it("記録がなければ1回と数えて保存し、照合に進める", async () => {
    const { store, state } = memoryStore(null);
    expect(await reserveAttempt(store, NOW)).toEqual({ allowed: true, remainingAttempts: 9 });
    expect(state.window).toEqual({ windowStartedAt: NOW, attempts: 1 });
  });

  it("上限に達していれば保存せずに拒否し、窓の終わりまでの秒数を返す", async () => {
    const full = { windowStartedAt: NOW - 60_000, attempts: 10 };
    const { store, state } = memoryStore(full);
    expect(await reserveAttempt(store, NOW)).toEqual({ allowed: false, retryAfterSec: 240, reason: "limit" });
    expect(state.window).toEqual(full);
  });

  it("書き込みで先を越されたら読み直し、相手の分も数えた上で予約する", async () => {
    const { store, state } = memoryStore({ windowStartedAt: NOW, attempts: 3 }, 1);
    expect(await reserveAttempt(store, NOW + 1)).toEqual({ allowed: true, remainingAttempts: 5 });
    expect(state.window).toEqual({ windowStartedAt: NOW, attempts: 5 });
    expect(state.loads).toBe(2);
  });

  it("読み直した結果が上限に達していれば拒否する（並行した試行で上限を超えない）", async () => {
    const { store, state } = memoryStore({ windowStartedAt: NOW, attempts: 9 }, 1);
    expect(await reserveAttempt(store, NOW + 1)).toEqual({
      allowed: false,
      retryAfterSec: Math.ceil((ATTEMPT_WINDOW_MS - 1) / 1000),
      reason: "limit",
    });
    expect(state.window?.attempts).toBe(10);
  });

  it("先を越され続けたら数回で諦め、照合させずに短い待ち時間つきで拒否する", async () => {
    const { store, state } = memoryStore(null, 100);
    const result = await reserveAttempt(store, NOW);
    expect(result).toEqual({ allowed: false, retryAfterSec: 3, reason: "contention" });
    expect(state.loads).toBe(3);
  });

  it("保存先の読み込みが失敗したら、照合させずに拒否する（fail closed）", async () => {
    const failure = new Error("読み込みに失敗");
    const store: AttemptStore = {
      load: () => Promise.reject(failure),
    };
    expect(await reserveAttempt(store, NOW)).toEqual({
      allowed: false,
      retryAfterSec: 3,
      reason: "storage_error",
      cause: failure,
    });
  });

  it("保存先への書き込みが失敗したら、照合させずに拒否する（fail closed）", async () => {
    const failure = new Error("書き込みに失敗");
    const store: AttemptStore = {
      load: async () => ({ window: null, save: () => Promise.reject(failure) }),
    };
    expect(await reserveAttempt(store, NOW)).toEqual({
      allowed: false,
      retryAfterSec: 3,
      reason: "storage_error",
      cause: failure,
    });
  });
});

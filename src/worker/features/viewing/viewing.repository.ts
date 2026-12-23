import type { AttemptStore } from "../../lib/rate-limit/reserve-attempt";
import { createJson, readJson, replaceJson } from "../../lib/storage/json-object";
import { answerDocSchema, unlockAttemptsDocSchema, type AnswerDoc } from "./viewing.types";

const ANSWER_KEY = "page/answer.json";
const UNLOCK_ATTEMPTS_KEY = "page/unlock-attempts.json";

export async function readAnswer(bucket: R2Bucket): Promise<AnswerDoc | null> {
  return (await readJson(bucket, ANSWER_KEY, answerDocSchema))?.value ?? null;
}

/** 回答を記録する。既に記録があれば上書きせず false を返す（残るのは最初の一回だけ）。 */
export function createAnswer(bucket: R2Bucket, answer: AnswerDoc): Promise<boolean> {
  return createJson(bucket, ANSWER_KEY, answerDocSchema, answer);
}

export async function deleteAnswer(bucket: R2Bucket): Promise<void> {
  await bucket.delete(ANSWER_KEY);
}

/**
 * 合言葉の試行回数の保存先。記録は「どの gateId に対するものか」を持ち、
 * 現在の gateId と違う記録（合言葉やURLを変える前のもの）は、記録なしとして扱う。
 */
export function unlockAttemptStore(bucket: R2Bucket, gateId: string): AttemptStore {
  return {
    async load() {
      const stored = await readJson(bucket, UNLOCK_ATTEMPTS_KEY, unlockAttemptsDocSchema);
      const current = stored !== null && stored.value.gateId === gateId ? stored.value : null;
      return {
        window: current === null ? null : { windowStartedAt: current.windowStartedAt, attempts: current.attempts },
        save: (next) => {
          const doc = { schemaVersion: 1 as const, gateId, ...next };
          return stored === null
            ? createJson(bucket, UNLOCK_ATTEMPTS_KEY, unlockAttemptsDocSchema, doc)
            : replaceJson(bucket, UNLOCK_ATTEMPTS_KEY, unlockAttemptsDocSchema, doc, stored.etag);
        },
      };
    },
  };
}

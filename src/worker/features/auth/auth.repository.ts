import type { AttemptStore } from "../../lib/rate-limit/reserve-attempt";
import { createJson, readJson, replaceJson } from "../../lib/storage/json-object";
import { loginAttemptsDocSchema, ownerDocSchema, type OwnerDoc } from "./auth.types";

const OWNER_KEY = "auth/owner.json";
const LOGIN_ATTEMPTS_KEY = "auth/login-attempts.json";

export async function readOwner(bucket: R2Bucket): Promise<OwnerDoc | null> {
  return (await readJson(bucket, OWNER_KEY, ownerDocSchema))?.value ?? null;
}

/** 初期設定は一度きり。既に存在すれば作らずに false を返す。 */
export function createOwner(bucket: R2Bucket, owner: OwnerDoc): Promise<boolean> {
  return createJson(bucket, OWNER_KEY, ownerDocSchema, owner);
}

/** ログインの試行回数の保存先。 */
export function loginAttemptStore(bucket: R2Bucket): AttemptStore {
  return {
    async load() {
      const stored = await readJson(bucket, LOGIN_ATTEMPTS_KEY, loginAttemptsDocSchema);
      return {
        window: stored?.value ?? null,
        save: (next) => {
          const doc = { schemaVersion: 1 as const, ...next };
          return stored === null
            ? createJson(bucket, LOGIN_ATTEMPTS_KEY, loginAttemptsDocSchema, doc)
            : replaceJson(bucket, LOGIN_ATTEMPTS_KEY, loginAttemptsDocSchema, doc, stored.etag);
        },
      };
    },
  };
}

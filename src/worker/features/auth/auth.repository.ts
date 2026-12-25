import type { AttemptStore } from "../../lib/rate-limit/reserve-attempt";
import { createJson, readJson, replaceJson } from "../../lib/storage/json-object";
import type { ObjectStore } from "../../lib/storage/object-store";
import { attemptsDocSchema, ownerDocSchema, type OwnerDoc } from "./auth.types";

const OWNER_KEY = "auth/owner.json";
const LOGIN_ATTEMPTS_KEY = "auth/login-attempts.json";
const CONFIRM_ATTEMPTS_KEY = "auth/confirm-attempts.json";

export async function readOwner(bucket: ObjectStore): Promise<OwnerDoc | null> {
  return (await readJson(bucket, OWNER_KEY, ownerDocSchema))?.value ?? null;
}

/** 初期設定は一度きり。既に存在すれば作らずに false を返す。 */
export function createOwner(bucket: ObjectStore, owner: OwnerDoc): Promise<boolean> {
  return createJson(bucket, OWNER_KEY, ownerDocSchema, owner);
}

function attemptStore(bucket: ObjectStore, key: string): AttemptStore {
  return {
    async load() {
      const stored = await readJson(bucket, key, attemptsDocSchema);
      return {
        window: stored?.value ?? null,
        save: (next) => {
          const doc = { schemaVersion: 1 as const, ...next };
          return stored === null
            ? createJson(bucket, key, attemptsDocSchema, doc)
            : replaceJson(bucket, key, attemptsDocSchema, doc, stored.etag);
        },
      };
    },
  };
}

/** ログインの試行回数の保存先。ログインは誰でも送れるので、誰でも数えを進められる。 */
export function loginAttemptStore(bucket: ObjectStore): AttemptStore {
  return attemptStore(bucket, LOGIN_ATTEMPTS_KEY);
}

/**
 * パスワードの再入力の試行回数の保存先。ログインとは別に数える。
 * 再入力は編集者セッションを持つ人しか送れないので、ログインの失敗をいくら重ねられても、ここは埋まらない
 * （第三者が、編集者の「取り返しのつかない操作」を止め続けることはできない）。
 */
export function confirmAttemptStore(bucket: ObjectStore): AttemptStore {
  return attemptStore(bucket, CONFIRM_ATTEMPTS_KEY);
}

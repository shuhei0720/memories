import type { z } from "zod";
import type { ObjectStore } from "./object-store";

/**
 * R2上のJSON文書の読み書き（docs/rules/storage.md）。
 * - 読んだ文書は必ずスキーマで検証する。合わない文書は「存在しない」と区別してエラーにする
 * - 書き込みは条件付きだけ（存在しなければ作る / etag が一致すれば書く）。無条件の上書きはしない
 */

/**
 * 保存済みの文書がJSONとして読めない、またはスキーマに合わない。黙って空として扱わない。
 * reason には「どこが合わないか」だけを入れる（文書の中身はログに流さないため、値や原文は入れない）。
 */
export class StoredDocumentError extends Error {
  constructor(key: string, reason: string) {
    super(`保存済みの文書を読めない: ${key}（${reason}）`);
    this.name = "StoredDocumentError";
  }
}

/** 条件付き書き込みが、他の更新に先を越され続けた。 */
export class WriteConflictError extends Error {
  constructor(key: string) {
    super(`文書の更新が競合し続けた: ${key}`);
    this.name = "WriteConflictError";
  }
}

export type StoredJson<T> = { value: T; etag: string };

/** R2 は同じキーへの連続した書き込みを一時的に拒むことがある。例外のときだけ、少し待って書き直す。 */
const WRITE_RETRY_DELAYS_MS = [250, 500];

/** etag の不一致で書けなかったときに、読み直して再適用する回数の上限（初回を含む）。 */
const MAX_UPDATE_ATTEMPTS = 3;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function readJson<T>(bucket: ObjectStore, key: string, schema: z.ZodType<T>): Promise<StoredJson<T> | null> {
  const object = await bucket.get(key);
  if (object === null) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(await object.text());
  } catch {
    // JSON.parse のエラー文には原文の一部が入るので、原因としては引き継がない
    throw new StoredDocumentError(key, "JSONとして読めない");
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const places = parsed.error.issues.map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.code}`);
    throw new StoredDocumentError(key, places.slice(0, 5).join(", "));
  }
  return { value: parsed.data, etag: object.etag };
}

/** 条件を満たして書けたら true、条件に落ちたら false。 */
async function putIf<T>(
  bucket: ObjectStore,
  key: string,
  schema: z.ZodType<T>,
  value: T,
  onlyIf: R2Conditional | Headers,
): Promise<boolean> {
  // 読めなくなる文書を書いてしまわないよう、書く前にも検証する
  const body = JSON.stringify(schema.parse(value));
  for (let retry = 0; ; retry += 1) {
    try {
      const written = await bucket.put(key, body, { onlyIf, httpMetadata: { contentType: "application/json" } });
      return written !== null;
    } catch (error) {
      const delay = WRITE_RETRY_DELAYS_MS[retry];
      if (delay === undefined) throw error;
      await sleep(delay);
    }
  }
}

/** 存在しなければ作る。既にあれば上書きせず false を返す。 */
export function createJson<T>(bucket: ObjectStore, key: string, schema: z.ZodType<T>, value: T): Promise<boolean> {
  // 「どの etag とも一致しない」= まだ存在しない、のときだけ書く（結合テストで挙動を確認済み）
  return putIf(bucket, key, schema, value, new Headers({ "If-None-Match": "*" }));
}

/** 読んだときの etag のままなら書く。他の更新が先に入っていたら（消えていた場合も）false を返す。 */
export function replaceJson<T>(
  bucket: ObjectStore,
  key: string,
  schema: z.ZodType<T>,
  value: T,
  etag: string,
): Promise<boolean> {
  return putIf(bucket, key, schema, value, { etagMatches: etag });
}

/**
 * 読む → 変える → 条件付きで書く。先を越されたら読み直して apply をやり直す。
 * apply には現在の値（無ければ null）を渡す。現在の値をそのまま返したら書き込まない。
 * apply が例外を投げたら、何も書かずにそのまま伝える。
 */
export async function updateJson<T>(
  bucket: ObjectStore,
  key: string,
  schema: z.ZodType<T>,
  apply: (current: T | null) => T | Promise<T>,
): Promise<T> {
  for (let attempt = 0; attempt < MAX_UPDATE_ATTEMPTS; attempt += 1) {
    const stored = await readJson(bucket, key, schema);
    const next = await apply(stored?.value ?? null);
    if (stored !== null && next === stored.value) return next;
    const written =
      stored === null
        ? await createJson(bucket, key, schema, next)
        : await replaceJson(bucket, key, schema, next, stored.etag);
    if (written) return next;
  }
  throw new WriteConflictError(key);
}

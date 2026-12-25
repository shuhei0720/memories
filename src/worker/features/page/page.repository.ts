import { readJson, updateJson } from "../../lib/storage/json-object";
import type { ObjectStore } from "../../lib/storage/object-store";
import { pageDocSchema, type PageDoc } from "./page.types";

const PAGE_DOC_KEY = "page/doc.json";

/** ページ文書を読む。無ければ null（スキーマに合わない文書は null にせずエラーにする）。 */
export async function readPageDoc(bucket: ObjectStore): Promise<PageDoc | null> {
  return (await readJson(bucket, PAGE_DOC_KEY, pageDocSchema))?.value ?? null;
}

/**
 * 読む → 変える → 条件付きで書く（無ければ条件付きで作る）。他の更新に先を越されたら読み直してやり直す。
 * apply が現在の文書をそのまま返したら書き込まない。
 */
export function updatePageDoc(bucket: ObjectStore, apply: (current: PageDoc | null) => PageDoc): Promise<PageDoc> {
  return updateJson(bucket, PAGE_DOC_KEY, pageDocSchema, apply);
}

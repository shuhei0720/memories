import type { ScopedStore } from "./object-store";

/** 1回の問い合わせで消す数の上限（R2 の一覧・一括削除の上限）。 */
const PAGE_SIZE = 1000;

/** 消しても減らない状態が続いたときに止める回数。 */
const MAX_ROUNDS = 20;

/**
 * 渡された（前置きつきの）保存先の中身をすべて消し、消した数を返す。素のバケットは受け取らない。
 * 途中で失敗したら例外を伝える（もう一度呼べば、残りを消せる）。
 * 一覧と一括削除を使い、保存先への問い合わせの数を抑える（無料枠では1リクエストあたりの回数に上限がある）。
 */
export async function deleteAll(store: ScopedStore, pageSize = PAGE_SIZE): Promise<number> {
  let deleted = 0;
  for (let round = 0; round < MAX_ROUNDS; round += 1) {
    // 消したぶんは一覧から消えるので、続きの位置（cursor）は使わず、毎回先頭から取り直す
    const page = await store.list({ limit: pageSize });
    if (page.objects.length === 0) return deleted;
    await store.delete(page.objects.map((object) => object.key));
    deleted += page.objects.length;
    if (!page.truncated) return deleted;
  }
  throw new Error("保存先の中身を消し切れなかった");
}

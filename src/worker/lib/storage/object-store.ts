/**
 * 機能が保存先に対して行う操作だけを持つ型（docs/rules/storage.md）。
 * R2 のバケットそのものと、キーの前に決まった前置きを付ける包み（scopedStore）の両方が当てはまる。
 * 機能の service / repository はこの型だけを受け取り、自分に渡された保存先の外には届かない。
 */
export type ObjectStore = {
  get: R2Bucket["get"];
  put: R2Bucket["put"];
  delete(keys: string | string[]): Promise<void>;
  list(options?: ListOptions): Promise<Listing>;
};

export type ListOptions = { prefix?: string; limit?: number; cursor?: string };

/** uploaded は、そのオブジェクトを保存した日時。 */
export type Listing = { objects: Array<{ key: string; size: number; uploaded: Date }>; truncated: boolean; cursor?: string };

/**
 * 前置きつきの保存先。prefix を持つので、素のバケットとは型で区別できる
 * （「中身をすべて消す」のような操作は、この型だけを受け取る）。
 */
export type ScopedStore = ObjectStore & { readonly prefix: string };

/**
 * 渡されたキーの前に必ず prefix を付けて読み書きする保存先を返す。
 * prefix は、形式を検証済みの値から repository が組み立てたものであること（利用者の入力をそのまま渡さない）。
 * 一覧は prefix の中だけを返し、キーからは prefix を外す（呼び出し側は、前置きがあることを知らなくてよい）。
 */
export function scopedStore(bucket: R2Bucket, prefix: string): ScopedStore {
  // 空の前置きは素のバケットと同じ範囲になり、/ で終わらない前置きは、となりの前置き（…a と …ab）に届いてしまう
  if (prefix === "" || !prefix.endsWith("/")) throw new Error("保存先の前置きは / で終わる必要がある");
  const at = (key: string) => `${prefix}${key}`;
  const get = ((key: string, options?: R2GetOptions) => bucket.get(at(key), options)) as R2Bucket["get"];
  const put = ((key: string, value: Parameters<R2Bucket["put"]>[1], options?: R2PutOptions) =>
    bucket.put(at(key), value, options)) as R2Bucket["put"];
  return {
    prefix,
    get,
    put,
    delete: (keys) => bucket.delete(typeof keys === "string" ? at(keys) : keys.map(at)),
    list: async (options = {}) => {
      const listed = await bucket.list({ ...options, prefix: at(options.prefix ?? "") });
      return {
        objects: listed.objects.map((object) => ({
          key: object.key.slice(prefix.length),
          size: object.size,
          uploaded: object.uploaded,
        })),
        truncated: listed.truncated,
        cursor: listed.truncated ? listed.cursor : undefined,
      };
    },
  };
}

import type { ObjectStore } from "../../lib/storage/object-store";
import type { StoredMedia } from "./media-quota";
import type { UploadParams } from "./media.types";

const MEDIA_PREFIX = "media/";

/** メディアの実体のキー。id はサーバーが生成した乱数で、呼び出し側が形式を検証済みであること。 */
const mediaKey = (id: string) => `${MEDIA_PREFIX}${id}`;

/** 1回の一覧で返せる数（R2 の上限）。これを超えていたら、数え切れなかったことを伝える。 */
const LIST_LIMIT = 1000;

export type MediaListing = { items: StoredMedia[]; /** 一覧に収まりきらなかった（多すぎる）。 */ overflowed: boolean };

/** 保存されているメディアの一覧（ID・大きさ・保存した日時）。一覧1回。 */
export async function listMedia(bucket: ObjectStore): Promise<MediaListing> {
  const listed = await bucket.list({ prefix: MEDIA_PREFIX, limit: LIST_LIMIT });
  const items = listed.objects.map((object) => ({
    id: object.key.slice(MEDIA_PREFIX.length),
    size: object.size,
    uploadedAt: object.uploaded.getTime(),
  }));
  return { items, overflowed: listed.truncated };
}

/**
 * 本文をストリームのまま保存し、保存されたバイト数を返す（Worker のメモリに載せない）。
 * 種別と寸法は customMetadata に、配信時の Content-Type は httpMetadata に残す。
 */
export async function putMedia(bucket: ObjectStore, id: string, body: ReadableStream, params: UploadParams): Promise<number> {
  const stored = await bucket.put(mediaKey(id), body, {
    httpMetadata: { contentType: params.contentType },
    customMetadata: { kind: params.kind, width: String(params.width), height: String(params.height) },
  });
  return stored.size;
}

/**
 * メディアを取り出す。conditions には、渡してよいと確かめた Range / If-None-Match だけを入れること。
 * 無ければ null。If-None-Match が一致したときは、本文のないオブジェクトが返る。
 */
export function getMedia(bucket: ObjectStore, id: string, conditions: Headers): Promise<R2ObjectBody | R2Object | null> {
  return bucket.get(mediaKey(id), { range: conditions, onlyIf: conditions });
}

export function deleteMedia(bucket: ObjectStore, id: string): Promise<void> {
  return bucket.delete(mediaKey(id));
}

/** メディアをまとめて削除する（一括削除1回）。ids は、listMedia が返したIDであること。 */
export async function deleteManyMedia(bucket: ObjectStore, ids: string[]): Promise<void> {
  if (ids.length > 0) await bucket.delete(ids.map(mediaKey));
}

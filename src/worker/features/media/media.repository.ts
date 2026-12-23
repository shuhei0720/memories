import type { UploadParams } from "./media.types";

/** メディアの実体のキー。id はサーバーが生成した乱数で、呼び出し側が形式を検証済みであること。 */
const mediaKey = (id: string) => `media/${id}`;

/**
 * 本文をストリームのまま保存し、保存されたバイト数を返す（Worker のメモリに載せない）。
 * 種別と寸法は customMetadata に、配信時の Content-Type は httpMetadata に残す。
 */
export async function putMedia(bucket: R2Bucket, id: string, body: ReadableStream, params: UploadParams): Promise<number> {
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
export function getMedia(bucket: R2Bucket, id: string, conditions: Headers): Promise<R2ObjectBody | R2Object | null> {
  return bucket.get(mediaKey(id), { range: conditions, onlyIf: conditions });
}

export function deleteMedia(bucket: R2Bucket, id: string): Promise<void> {
  return bucket.delete(mediaKey(id));
}

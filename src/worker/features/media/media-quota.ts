/**
 * 写真・音楽の上限の判定（純粋関数）。保存先の読み書きと時刻は、呼び出し側が受け持つ。
 * 上限があるのは、メンバーのスペースだけ（docs/rules/storage.md）。
 */

/** 1つのスペースが保存できる写真・音楽の上限。 */
export type MediaQuota = { maxObjects: number; maxBytes: number };

/** 保存されているメディア1つ。uploadedAt は、保存した日時（ミリ秒）。 */
export type StoredMedia = { id: string; size: number; uploadedAt: number };

export type MediaUsage = { objects: number; bytes: number; /** 数え切れなかった（多すぎる）。 */ overflowed: boolean };

/**
 * ページが使っていないメディアを、片づけずに置いておく時間。
 * 送ったばかりで、まだページに保存していないもの（編集中のもの）を消さないための猶予。
 */
export const UNUSED_MEDIA_GRACE_MS = 24 * 60 * 60 * 1000;

/** 保存されている数と、大きさの合計。 */
export function usageOf(items: StoredMedia[], overflowed: boolean): MediaUsage {
  return { objects: items.length, bytes: items.reduce((sum, item) => sum + item.size, 0), overflowed };
}

/** 上限を超えているか。数え切れなかったときは、超えているものとして扱う。 */
export function exceedsQuota(usage: MediaUsage, quota: MediaQuota): boolean {
  return usage.overflowed || usage.objects > quota.maxObjects || usage.bytes > quota.maxBytes;
}

/**
 * 上限に当たったときに消してよいメディアのID。
 * ページが参照しておらず、保存から UNUSED_MEDIA_GRACE_MS 以上たったもの（送ったまま、ページに保存されなかったもの）だけ。
 */
export function reclaimableMediaIds(items: StoredMedia[], referenced: Iterable<string>, now: number): string[] {
  const used = new Set(referenced);
  return items.filter((item) => !used.has(item.id) && now - item.uploadedAt >= UNUSED_MEDIA_GRACE_MS).map((item) => item.id);
}

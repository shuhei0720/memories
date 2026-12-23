export const MEDIA_KINDS = ["image", "audio"] as const;
export type MediaKind = (typeof MEDIA_KINDS)[number];

const MB = 1024 * 1024;

/** 種別ごとの許可する Content-Type と容量上限（worker の検証と web の事前チェックの共通の情報源）。 */
export const MEDIA_RULES: Record<MediaKind, { maxBytes: number; contentTypes: readonly string[] }> = {
  // 写真はブラウザ側で必ず JPEG に再エンコードしてから送るので、JPEG だけを受け付ける
  image: { maxBytes: 8 * MB, contentTypes: ["image/jpeg"] },
  audio: {
    maxBytes: 25 * MB,
    contentTypes: ["audio/mpeg", "audio/mp3", "audio/mp4", "audio/x-m4a", "audio/aac", "audio/wav", "audio/x-wav"],
  },
};

/**
 * 画像の幅・高さの上限（px）。アップロードの受け入れ（worker）と、ページ内容の写真の寸法の検証が同じ値を使う。
 * ブラウザ側は送る前にこれよりずっと小さく縮める（fit-within.ts の IMAGE_MAX_EDGE）。
 */
export const IMAGE_MAX_DIMENSION = 20000;

export type UploadCheck =
  | { ok: true; contentType: string }
  | { ok: false; reason: "unsupported_media_type" | "too_large" | "empty" };

/** アップロードを受け入れてよいかを判定する。contentType はパラメータ（; charset= など）を除いて比較する。 */
export function checkUpload(input: { kind: MediaKind; contentType: string; size: number }): UploadCheck {
  const rule = MEDIA_RULES[input.kind];
  const contentType = (input.contentType.split(";")[0] ?? "").trim().toLowerCase();
  if (!rule.contentTypes.includes(contentType)) return { ok: false, reason: "unsupported_media_type" };
  if (input.size <= 0) return { ok: false, reason: "empty" };
  if (input.size > rule.maxBytes) return { ok: false, reason: "too_large" };
  return { ok: true, contentType };
}

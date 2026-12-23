import type { MediaKind } from "./media-rules";

/** `POST /api/media` の応答。 */
export type UploadedMedia = {
  id: string;
  kind: MediaKind;
  contentType: string;
  size: number;
  width: number;
  height: number;
};

/** メディアの配信URL。編集者セッションか閲覧Cookieがある場合だけ取得できる。 */
export function mediaUrl(mediaId: string): string {
  return `/media/${mediaId}`;
}

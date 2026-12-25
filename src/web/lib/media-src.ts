import { mediaUrl } from "../../shared/media/media-api";
import { withSpace } from "./space";

/** いまのスペースの、メディアの配信URL。画面からメディアを読むときは、必ずこれを通す。 */
export function mediaSrc(mediaId: string): string {
  return withSpace(mediaUrl(mediaId));
}

import type { UploadedMedia } from "../../../shared/media/media-api";
import { referencedMediaIds } from "../../../shared/page/media-refs";
import { ID_PATTERN } from "../../../shared/page/page-content";
import { randomId } from "../../lib/crypto/random-id";
import { AppError, invalidInput, notFound, unauthorized } from "../../lib/http/app-error";
import { resolveSession } from "../auth/auth.service";
import type { SessionTokens } from "../auth/auth.types";
import { viewerCanRead } from "../page/page-doc";
import { findPage, isMediaReferenced } from "../page/page.service";
import { deleteMedia, getMedia, putMedia } from "./media.repository";
import type { UploadParams } from "./media.types";

const MEDIA_ID_LENGTH = 20;

/** 検証済みの入力でメディアを保存する。ID はサーバーが乱数で決める。 */
export async function uploadMedia(bucket: R2Bucket, params: UploadParams, body: ReadableStream): Promise<UploadedMedia> {
  const id = randomId(MEDIA_ID_LENGTH);
  const storedSize = await putMedia(bucket, id, body, params);
  if (storedSize !== params.size) {
    // 申告した大きさ（上限の判定に使った値）と実際の本文が食い違うものは残さない
    await deleteMedia(bucket, id);
    throw invalidInput();
  }
  return {
    id,
    kind: params.kind,
    contentType: params.contentType,
    size: params.size,
    width: params.width,
    height: params.height,
  };
}

/**
 * 配信するメディアを取り出す。認可の判定を、IDの形式や存在の確認より先に行う。
 * - 編集者セッション: すべてのメディア
 * - 閲覧トークン: 公開中で gateId が一致し、かつ現在のページ内容が参照しているメディアだけ
 * - それ以外: 401（IDを知っているだけでは取れない）
 */
export async function openMedia(
  bucket: R2Bucket,
  id: string,
  tokens: SessionTokens,
  conditions: Headers,
  now: Date,
): Promise<R2ObjectBody | R2Object> {
  const session = await resolveSession(bucket, tokens, now);
  if (!session.isOwner) {
    const page = session.viewerGateId === null ? null : await findPage(bucket);
    if (page === null || !viewerCanRead(page, session.viewerGateId)) throw unauthorized();
    if (!referencedMediaIds(page.content).includes(id)) throw notFound();
  }
  if (!ID_PATTERN.test(id)) throw notFound();

  const object = await getMedia(bucket, id, conditions);
  if (object === null) throw notFound();
  return object;
}

/** メディアを削除する（存在しなくても成功）。ページが参照している間は削除させない。 */
export async function removeMedia(bucket: R2Bucket, id: string): Promise<void> {
  if (!ID_PATTERN.test(id)) throw notFound();
  if (await isMediaReferenced(bucket, id)) {
    throw new AppError(409, "media_in_use", "ページで使われているため削除できません");
  }
  await deleteMedia(bucket, id);
}

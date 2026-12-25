import type { UploadedMedia } from "../../../shared/media/media-api";
import { referencedMediaIds } from "../../../shared/page/media-refs";
import { ID_PATTERN } from "../../../shared/page/page-content";
import { randomId } from "../../lib/crypto/random-id";
import { AppError, invalidInput, notFound, unauthorized } from "../../lib/http/app-error";
import type { ObjectStore } from "../../lib/storage/object-store";
import type { Session } from "../auth/auth.types";
import { viewerCanRead } from "../page/page-doc";
import { findPage, isMediaReferenced } from "../page/page.service";
import { exceedsQuota, reclaimableMediaIds, usageOf, type MediaQuota } from "./media-quota";
import { deleteManyMedia, deleteMedia, getMedia, listMedia, putMedia, type MediaListing } from "./media.repository";
import type { UploadParams } from "./media.types";

const MEDIA_ID_LENGTH = 20;

const storageFull = () => new AppError(409, "storage_full", "保存できる写真・音楽の数か大きさの上限に達しました");

/**
 * 今回の分（size バイト・1個）を足しても、上限に収まるようにする。収まらなければ 409。
 * 上限に当たったときだけ、ページが使っておらず、保存から1日以上たったもの（送ったまま、ページに保存されなかったもの）を
 * 片づけて、数え直す。ページの文書が読めないときは、何も消さずに例外を伝える（使っているか分からないものは消さない）。
 */
async function makeRoom(bucket: ObjectStore, size: number, quota: MediaQuota, now: Date): Promise<void> {
  const fits = (listing: MediaListing) => {
    const used = usageOf(listing.items, listing.overflowed);
    return !exceedsQuota({ ...used, objects: used.objects + 1, bytes: used.bytes + size }, quota);
  };
  const listing = await listMedia(bucket);
  if (fits(listing)) return;

  const page = await findPage(bucket);
  const referenced = page === null ? [] : referencedMediaIds(page.content);
  const unused = reclaimableMediaIds(listing.items, referenced, now.getTime());
  if (unused.length === 0) throw storageFull();
  await deleteManyMedia(bucket, unused);
  if (!fits(await listMedia(bucket))) throw storageFull();
}

/**
 * 検証済みの入力でメディアを保存する。ID はサーバーが乱数で決める。
 * quota があるスペース（メンバーのスペース）では、保存の前に「今回の分を足しても上限に収まるか」を確かめ、
 * 保存のあとにもう一度数える（同時に送られたものが、どちらも前の確認を通ってしまっても、上限を超えたままにしない）。
 * quota が null のスペース（管理者のスペース）では、数えることも、片づけることもしない。
 */
export async function uploadMedia(
  bucket: ObjectStore,
  params: UploadParams,
  body: ReadableStream,
  quota: MediaQuota | null,
  now: Date,
): Promise<UploadedMedia> {
  if (quota !== null) await makeRoom(bucket, params.size, quota, now);

  const id = randomId(MEDIA_ID_LENGTH);
  const storedSize = await putMedia(bucket, id, body, params);
  if (storedSize !== params.size) {
    // 申告した大きさ（上限の判定に使った値）と実際の本文が食い違うものは残さない
    await deleteMedia(bucket, id);
    throw invalidInput();
  }
  if (quota !== null) {
    try {
      const listing = await listMedia(bucket);
      if (exceedsQuota(usageOf(listing.items, listing.overflowed), quota)) throw storageFull();
    } catch (error) {
      // 上限を超えていた（同時に送られた）か、数え直せなかった。どちらでも、今回の分は残さない
      await deleteMedia(bucket, id);
      throw error;
    }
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
 * session は、controller が このスペースの認証情報で検証したもの。
 * - 編集者セッション: すべてのメディア
 * - 閲覧トークン: 公開中で gateId が一致し、かつ現在のページ内容が参照しているメディアだけ
 * - それ以外: 401（IDを知っているだけでは取れない）
 */
export async function openMedia(
  bucket: ObjectStore,
  id: string,
  session: Session,
  conditions: Headers,
): Promise<R2ObjectBody | R2Object> {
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
export async function removeMedia(bucket: ObjectStore, id: string): Promise<void> {
  if (!ID_PATTERN.test(id)) throw notFound();
  if (await isMediaReferenced(bucket, id)) {
    throw new AppError(409, "media_in_use", "ページで使われているため削除できません");
  }
  await deleteMedia(bucket, id);
}

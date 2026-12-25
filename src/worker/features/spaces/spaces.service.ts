import { SPACE_ID_PATTERN, INVITE_CODE_LENGTH, INVITE_CODE_PATTERN, SPACE_ID_LENGTH, SPACE_LIMITS } from "../../../shared/spaces/space-rules";
import type { CreateSpaceRequest, InviteResponse, JoinRequest, SpaceList, SpaceSummary } from "../../../shared/spaces/spaces-api";
import type { SpaceContext } from "../../env";
import { constantTimeEqual } from "../../lib/crypto/constant-time";
import { sha256Hex } from "../../lib/crypto/digest";
import { randomId } from "../../lib/crypto/random-id";
import { AppError, notFound } from "../../lib/http/app-error";
import { deleteAll } from "../../lib/storage/delete-all";
import { hasOwner, setUpOwner } from "../auth/auth.service";
import type { IssuedSession } from "../auth/auth.types";
import {
  addSpace,
  completeJoin,
  findSpace,
  finishRemoval,
  isOpen,
  renewInvite,
  startRemoval,
  stateOf,
} from "./space-registry";
import {
  authStoreOf,
  contentStoreOf,
  readRegistry,
  readStoredRegistry,
  updateRegistry,
  wholeSpaceStoreOf,
} from "./spaces.repository";
import { EPOCH_LENGTH, type SpaceEntry } from "./spaces.types";

/** メンバーのスペース1つが保存できる写真・音楽の上限（管理者のスペースには付けない）。 */
const MEMBER_MEDIA_QUOTA = { maxObjects: SPACE_LIMITS.mediaObjects, maxBytes: SPACE_LIMITS.mediaBytes };

const spacesFull = () => new AppError(409, "spaces_full", "招待できる人数の上限に達しています");

/** 招待コードが違う・形式が違う・使用済み・作り直し済みを区別しない。 */
const invalidInvite = () => new AppError(403, "invalid_invite", "この招待リンクは使えません");

/**
 * 後始末（もう読まれない世代の認証情報を消す）の失敗の届け先。後始末が失敗しても、本体の処理の結果は変えない。
 * 記録のしかた（requestId を付けて warn）は、呼び出し側（controller）が決める。
 */
export type CleanupFailureReporter = (cause: unknown) => void;

const toSummary = (entry: SpaceEntry): SpaceSummary => ({
  id: entry.id,
  label: entry.label,
  createdAt: entry.createdAt,
  state: stateOf(entry),
});

/** 管理者のスペース。保存先は素のバケット（これまでのキーのまま）で、写真・音楽の上限は無い。 */
export function rootSpace(bucket: R2Bucket): SpaceContext {
  return { id: null, store: bucket, authStore: bucket, mediaQuota: null };
}

/** 開いている（台帳に載っていて、削除中でない）メンバーのスペース。無ければ null。形式の違うIDも null。 */
async function findOpenSpace(bucket: R2Bucket, spaceId: string): Promise<SpaceEntry | null> {
  if (!SPACE_ID_PATTERN.test(spaceId)) return null;
  const entry = findSpace(await readRegistry(bucket), spaceId);
  return isOpen(entry) ? entry : null;
}

/** メンバーのスペースを開く。開いていなければ null（入口のミドルウェアが 404 にする）。 */
export async function openSpace(bucket: R2Bucket, spaceId: string): Promise<SpaceContext | null> {
  const entry = await findOpenSpace(bucket, spaceId);
  if (entry === null) return null;
  return {
    id: entry.id,
    store: contentStoreOf(bucket, entry.id),
    // いまの世代の保存先。作り直されると世代が替わり、前の世代の認証情報（パスワード・署名鍵）は読まれなくなる
    authStore: authStoreOf(bucket, entry.id, entry.epoch),
    mediaQuota: MEMBER_MEDIA_QUOTA,
  };
}

/**
 * メンバーのスペースの処理のあとに、毎回行う後始末。台帳を読み直して、保存物と台帳の食い違いを直す。
 * - スペースが開いていない（処理の途中で削除された）: 残った保存物を消して "closed" を返す。
 *   台帳に無いIDの保存物は、誰のものでもないので、いつ消してもよい
 * - 台帳では招待中なのに、いまの世代に認証情報がある（初期設定が、台帳を書く前に止まった）: 台帳を利用中にそろえる。
 *   その認証情報は、招待コードを照合した人が作ったもの（joinSpace の 2）なので、招待は使用済みにしてよい
 * 台帳そのものがまだ無い（または失われた）ときは、何も消さない。台帳は一度作ったら消さないので、
 * 無いのは異常であって、「載っていないから消してよい」の根拠にならない。
 */
export async function settleSpace(bucket: R2Bucket, spaceId: string, now: Date): Promise<"open" | "closed"> {
  if (!SPACE_ID_PATTERN.test(spaceId)) return "open";
  const registry = await readStoredRegistry(bucket);
  if (registry === null) return "open";

  const entry = findSpace(registry, spaceId);
  if (!isOpen(entry)) {
    await deleteAll(wholeSpaceStoreOf(bucket, spaceId));
    return "closed";
  }
  if (entry.joinedAt === null && entry.inviteHash !== null && (await hasOwner(authStoreOf(bucket, spaceId, entry.epoch)))) {
    const verified = { epoch: entry.epoch, inviteHash: entry.inviteHash };
    await updateRegistry(bucket, (current) => completeJoin(current, spaceId, verified, now.toISOString()) ?? current);
  }
  return "open";
}

export async function listSpaces(bucket: R2Bucket): Promise<SpaceList> {
  const registry = await readRegistry(bucket);
  return { spaces: registry.spaces.map(toSummary), limit: SPACE_LIMITS.spaces };
}

/** 招待コードと、台帳に残すそのハッシュ。原文は、この応答でだけ返す。 */
async function newInvite(): Promise<{ invite: string; inviteHash: string; epoch: string }> {
  const invite = randomId(INVITE_CODE_LENGTH);
  return { invite, inviteHash: await sha256Hex(invite), epoch: randomId(EPOCH_LENGTH) };
}

/** 招待を作る（メンバーのスペースを1つ用意する）。 */
export async function createSpace(bucket: R2Bucket, request: CreateSpaceRequest, now: Date): Promise<InviteResponse> {
  const { invite, inviteHash, epoch } = await newInvite();
  const entry: SpaceEntry = {
    id: randomId(SPACE_ID_LENGTH),
    label: request.label,
    createdAt: now.toISOString(),
    epoch,
    inviteHash,
    joinedAt: null,
    removing: false,
  };
  await updateRegistry(bucket, (registry) => {
    const added = addSpace(registry, entry);
    if (added.ok) return added.registry;
    if (added.reason === "full") throw spacesFull();
    throw new Error("スペースのIDが重複した");
  });
  return { space: toSummary(entry), invite };
}

/**
 * 無効になった世代の認証情報を消す（後始末）。消すのは、渡された世代だけ。
 * 「いまの世代以外をすべて消す」ことはしない（作り直しが重なったとき、あとから有効になった世代を消してしまう）。
 * 一度無効になった世代は二度と有効にならないので、いつ消しても安全。
 * 失敗しても例外にせず、届け先に伝える（消し残りは読まれることがなく、スペースの削除で消える）。
 */
async function discardGeneration(
  bucket: R2Bucket,
  spaceId: string,
  epoch: string,
  reportFailure: CleanupFailureReporter,
): Promise<void> {
  try {
    await deleteAll(authStoreOf(bucket, spaceId, epoch));
  } catch (cause) {
    reportFailure(cause);
  }
}

/**
 * 招待リンクを作り直す。台帳への書き込みが済んだ時点で、前の世代の認証情報（パスワード・編集者セッション・閲覧の許可）は無効。
 * そのあと、この書き込みで置き換えた直前の世代だけを消す（後始末。失敗しても、新しい招待を返す）。
 */
export async function renewSpaceInvite(
  bucket: R2Bucket,
  spaceId: string,
  reportCleanupFailure: CleanupFailureReporter,
): Promise<InviteResponse> {
  if (!SPACE_ID_PATTERN.test(spaceId)) throw notFound();
  const { invite, inviteHash, epoch } = await newInvite();
  // 置き換えた直前の世代。書き込みの競合で読み直したときは、そのとき置き換える世代に更新する。
  // 「すでに作り直し済み」（自分の書き込みの応答だけ失われた）と分かったときは、最初に覚えた世代のままにする
  const replaced: { epoch: string | null } = { epoch: null };
  const registry = await updateRegistry(bucket, (current) => {
    const renewed = renewInvite(current, spaceId, { epoch, inviteHash });
    const previous = findSpace(current, spaceId);
    if (renewed === null || previous === null) throw notFound();
    if (renewed !== current) replaced.epoch = previous.epoch;
    return renewed;
  });
  const entry = findSpace(registry, spaceId);
  if (entry === null) throw new Error("作り直した招待が台帳に無い");
  if (replaced.epoch !== null) await discardGeneration(bucket, spaceId, replaced.epoch, reportCleanupFailure);
  return { space: toSummary(entry), invite };
}

/**
 * メンバーを削除する。閉じる（この時点で全入口が 404）→ 保存物をすべて消す → 台帳から外す。
 * 途中で失敗したら例外を伝える。台帳には「削除中」で残るので、もう一度呼べば消し切れる。
 */
export async function removeSpace(bucket: R2Bucket, spaceId: string): Promise<void> {
  if (!SPACE_ID_PATTERN.test(spaceId)) throw notFound();
  await updateRegistry(bucket, (current) => {
    const started = startRemoval(current, spaceId);
    if (started === null) throw notFound();
    return started;
  });
  await deleteAll(wholeSpaceStoreOf(bucket, spaceId));
  await updateRegistry(bucket, (current) => finishRemoval(current, spaceId));
}

/**
 * メンバーの初期設定。有効な招待コードを示した人が、最初の1回だけパスワードを決められる。
 * 1. 招待コードを、台帳のハッシュと照合する
 * 2. 照合したときの世代の保存先に、認証情報を作る（先に作った1人だけが成功する）
 * 3. 台帳を「照合したときの世代とハッシュ」で完了にする。作り直しと入れ違っていたら（世代が違う）拒否する。
 *    そのとき 2 で作った認証情報は、もう読まれない世代にある（念のため消す）
 * 4. 3 が済んでから、編集者セッションを返す
 * 2 のあと 3 の前に止まった場合は、次にそのスペースへ届いたリクエストの後始末（settleSpace）が、台帳をそろえる。
 */
export async function joinSpace(
  bucket: R2Bucket,
  spaceId: string,
  request: JoinRequest,
  now: Date,
  reportCleanupFailure: CleanupFailureReporter,
): Promise<IssuedSession> {
  const entry = await findOpenSpace(bucket, spaceId);
  const inviteHash = INVITE_CODE_PATTERN.test(request.invite) ? await sha256Hex(request.invite) : null;
  if (entry === null || entry.inviteHash === null || inviteHash === null) throw invalidInvite();
  if (!constantTimeEqual(inviteHash, entry.inviteHash)) throw invalidInvite();
  const verified = { epoch: entry.epoch, inviteHash };

  let session: IssuedSession | null = null;
  let alreadySetUp: AppError | null = null;
  try {
    session = await setUpOwner(authStoreOf(bucket, spaceId, verified.epoch), { salt: request.salt, proof: request.proof }, now);
  } catch (error) {
    // 同じ世代で、先に誰かが決めた（同時に届いた・前回が 3 の前に止まった）。台帳だけそろえて、ログインへ進ませる
    if (!(error instanceof AppError) || error.code !== "already_set_up") throw error;
    alreadySetUp = error;
  }

  let superseded = false;
  await updateRegistry(bucket, (current) => {
    const completed = completeJoin(current, spaceId, verified, now.toISOString());
    superseded = completed === null;
    return completed ?? current;
  });
  if (superseded) {
    await discardGeneration(bucket, spaceId, verified.epoch, reportCleanupFailure);
    throw invalidInvite();
  }
  if (alreadySetUp !== null || session === null) throw alreadySetUp ?? new Error("編集者セッションを発行できなかった");
  return session;
}

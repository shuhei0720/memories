import type {
  AnswerRecord,
  AnswerRequest,
  AnswerStatus,
  OpenRequest,
  UnlockRequest,
  ViewContent,
  ViewInfo,
} from "../../../shared/viewing/viewing-api";
import { AppError, invalidInput, notFound, tooManyAttempts } from "../../lib/http/app-error";
import { reserveAttempt } from "../../lib/rate-limit/reserve-attempt";
import type { ObjectStore } from "../../lib/storage/object-store";
import { hasOwner, issueViewerSession } from "../auth/auth.service";
import type { IssuedSession, Session } from "../auth/auth.types";
import { viewerCanRead } from "../page/page-doc";
import { findPage, findPageBySlug } from "../page/page.service";
import { matchesPassphrase } from "../page/passphrase-hash";
import { createAnswer, deleteAnswer, readAnswer, unlockAttemptStore } from "./viewing.repository";
import type { AnswerDoc } from "./viewing.types";

/** 合言葉を通っていない（内容に関する情報は何も返さない）。 */
const locked = () => new AppError(401, "locked", "合言葉の確認が必要です");

const toRecord = (doc: AnswerDoc): AnswerRecord => ({ choice: doc.choice, label: doc.label, answeredAt: doc.answeredAt });

/** 閲覧URLを開いた結果。viewerSession があれば、閲覧Cookieとして発行する。 */
export type OpenResult = { info: ViewInfo; viewerSession: IssuedSession | null };

/**
 * 閲覧URLを開く。存在しない slug と非公開ページは区別せず 404。
 * プレビューは、編集者が明示的に指定したときだけ（それ以外は編集者の端末でも通常の閲覧者として扱う）。
 * store はページの保存先、authStore は認証情報の保存先（閲覧の許可は、そこにある署名鍵で発行する）。
 */
export async function openView(
  store: ObjectStore,
  authStore: ObjectStore,
  request: OpenRequest,
  session: Session,
  now: Date,
): Promise<OpenResult> {
  const doc = await findPageBySlug(store, request.slug);
  if (doc === null) throw notFound();
  if (request.preview === true && session.isOwner) {
    return { info: { state: "open", preview: true }, viewerSession: null };
  }
  if (!doc.published) throw notFound();
  if (viewerCanRead(doc, session.viewerGateId)) {
    return { info: { state: "open", preview: false }, viewerSession: null };
  }
  // 編集者がいない（パスワードを決め直している途中の）スペースのページは、無いものとして扱う。
  // 合言葉つきでも、ロック画面やヒントを出さない
  if (!(await hasOwner(authStore))) throw notFound();
  if (doc.passphrase === null) {
    // 合言葉なしのページは、URLを知っていることが閲覧の条件
    return { info: { state: "open", preview: false }, viewerSession: await issueViewerSession(authStore, doc.gateId, now) };
  }
  return { info: { state: "locked", hint: doc.passphraseHint }, viewerSession: null };
}

/** 合言葉を照合し、通れば閲覧トークンを発行する。先に試行を数え、数えられたリクエストだけが照合に進む。 */
export async function unlockView(
  store: ObjectStore,
  authStore: ObjectStore,
  request: UnlockRequest,
  now: Date,
): Promise<IssuedSession> {
  const doc = await findPageBySlug(store, request.slug);
  if (doc === null || !doc.published) throw notFound();
  // 編集者がいないスペースでは、合言葉の正誤も答えない（照合の前に 404）
  if (!(await hasOwner(authStore))) throw notFound();

  if (doc.passphrase !== null) {
    const reservation = await reserveAttempt(unlockAttemptStore(store, doc.gateId), now.getTime());
    if (!reservation.allowed) throw tooManyAttempts(reservation.retryAfterSec, reservation.cause);
    if (!(await matchesPassphrase(doc.passphrase, request.passphrase))) {
      throw new AppError(401, "wrong_passphrase", "合言葉が違います", {
        remainingAttempts: reservation.remainingAttempts,
      });
    }
  }
  return issueViewerSession(authStore, doc.gateId, now);
}

/** ページの内容と回答の状態。編集者（プレビュー用）か、公開中のページの有効な閲覧者だけが読める。 */
export async function getViewContent(bucket: ObjectStore, session: Session): Promise<ViewContent> {
  const doc = await findPage(bucket);
  if (doc === null) throw notFound();
  if (!session.isOwner) {
    if (!doc.published) throw notFound();
    if (!viewerCanRead(doc, session.viewerGateId)) throw locked();
  }
  const answer = await readAnswer(bucket);
  return { content: doc.content, answer: answer === null ? null : toRecord(answer) };
}

/**
 * 回答を記録する。記録できるのは、公開中のページの有効な閲覧者だけ
 * （編集者セッションだけでは記録しない。プレビューの回答を本番の記録にしないため）。
 * 残るのは最初の一回だけで、2回目以降は最初の記録を返す。
 */
export async function recordAnswer(
  bucket: ObjectStore,
  request: AnswerRequest,
  session: Session,
  now: Date,
): Promise<{ answer: AnswerRecord; created: boolean }> {
  const doc = await findPage(bucket);
  if (doc === null || !doc.published) throw notFound();
  if (!viewerCanRead(doc, session.viewerGateId)) throw locked();

  const label = doc.content.question.answers[request.choice];
  if (label === undefined) throw invalidInput("invalid_choice");

  const existing = await readAnswer(bucket);
  if (existing !== null) return { answer: toRecord(existing), created: false };

  const answer: AnswerDoc = { schemaVersion: 1, choice: request.choice, label, answeredAt: now.toISOString() };
  if (await createAnswer(bucket, answer)) return { answer: toRecord(answer), created: true };

  // 同時に届いた別の回答が先に記録された。その記録を返す
  const winner = await readAnswer(bucket);
  if (winner === null) throw new Error("回答を記録できなかった（記録の直後に消去された）");
  return { answer: toRecord(winner), created: false };
}

export async function getAnswerStatus(bucket: ObjectStore): Promise<AnswerStatus> {
  const answer = await readAnswer(bucket);
  return { answer: answer === null ? null : toRecord(answer) };
}

/** 回答の記録を消す（リハーサルの記録を消して、本番の回答を受けられるようにする）。 */
export function resetAnswer(bucket: ObjectStore): Promise<void> {
  return deleteAnswer(bucket);
}

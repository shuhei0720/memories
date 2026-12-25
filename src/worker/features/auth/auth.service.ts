import type { AuthStatus, LoginRequest, SetupRequest } from "../../../shared/auth/auth-api";
import { KDF_ITERATIONS } from "../../../shared/auth/password";
import { decodeBase64Url } from "../../../shared/encoding/base64url";
import { constantTimeEqual } from "../../lib/crypto/constant-time";
import { sha256Hex } from "../../lib/crypto/digest";
import { randomSecret } from "../../lib/crypto/random-id";
import { issueToken, verifyToken } from "../../lib/crypto/signed-token";
import { AppError, invalidInput, tooManyAttempts } from "../../lib/http/app-error";
import { reserveAttempt, type AttemptStore } from "../../lib/rate-limit/reserve-attempt";
import type { ObjectStore } from "../../lib/storage/object-store";
import { confirmAttemptStore, createOwner, loginAttemptStore, readOwner } from "./auth.repository";
import type { IssuedSession, OwnerDoc, Session, SessionTokens } from "./auth.types";

const OWNER_SESSION_SEC = 30 * 24 * 60 * 60;
const VIEWER_SESSION_SEC = 7 * 24 * 60 * 60;

const PROOF_BYTES = 32;
const SIGNING_KEY_BYTES = 32;

/** 導出値（base64url・32バイト）のハッシュ。形式が不正なら null。 */
async function hashProof(proof: string): Promise<string | null> {
  const bytes = decodeBase64Url(proof);
  if (bytes === null || bytes.length !== PROOF_BYTES) return null;
  return sha256Hex(bytes);
}

function signingKeyOf(owner: OwnerDoc): Uint8Array {
  const key = decodeBase64Url(owner.signingKey);
  if (key === null || key.length !== SIGNING_KEY_BYTES) throw new Error("署名鍵の形式が不正");
  return key;
}

async function issueOwnerSession(owner: OwnerDoc, now: Date): Promise<IssuedSession> {
  const exp = now.getTime() + OWNER_SESSION_SEC * 1000;
  return { token: await issueToken({ r: "owner", exp }, signingKeyOf(owner)), maxAgeSec: OWNER_SESSION_SEC };
}

async function resolveWith(owner: OwnerDoc | null, tokens: SessionTokens, now: Date): Promise<Session> {
  if (owner === null) return { isOwner: false, viewerGateId: null };
  const key = signingKeyOf(owner);
  const [ownerPayload, viewerPayload] = await Promise.all([
    tokens.ownerToken === undefined ? null : verifyToken(tokens.ownerToken, key, now.getTime(), "owner"),
    tokens.viewerToken === undefined ? null : verifyToken(tokens.viewerToken, key, now.getTime(), "viewer"),
  ]);
  return { isOwner: ownerPayload !== null, viewerGateId: viewerPayload?.g ?? null };
}

/** リクエストに付いてきたトークンを検証する（署名・期限・用途）。 */
export async function resolveSession(bucket: ObjectStore, tokens: SessionTokens, now: Date): Promise<Session> {
  if (tokens.ownerToken === undefined && tokens.viewerToken === undefined) return { isOwner: false, viewerGateId: null };
  return resolveWith(await readOwner(bucket), tokens, now);
}

export async function getAuthStatus(bucket: ObjectStore, tokens: SessionTokens, now: Date): Promise<AuthStatus> {
  const owner = await readOwner(bucket);
  if (owner === null) return { setupDone: false, authenticated: false, kdf: null };
  const session = await resolveWith(owner, { ownerToken: tokens.ownerToken }, now);
  return {
    setupDone: true,
    authenticated: session.isOwner,
    kdf: { salt: owner.salt, iterations: owner.iterations },
  };
}

const alreadySetUp = () => new AppError(409, "already_set_up", "初期設定は完了しています。ログインしてください");

/** 初期設定。最初に成功した1回だけが編集者になる（既に設定済みなら 409）。 */
export async function setUpOwner(bucket: ObjectStore, request: SetupRequest, now: Date): Promise<IssuedSession> {
  const proofHash = await hashProof(request.proof);
  if (proofHash === null) throw invalidInput();
  if ((await readOwner(bucket)) !== null) throw alreadySetUp();

  const owner: OwnerDoc = {
    schemaVersion: 1,
    salt: request.salt,
    iterations: KDF_ITERATIONS,
    proofHash,
    signingKey: randomSecret(SIGNING_KEY_BYTES),
    createdAt: now.toISOString(),
  };
  // 並行した初期設定は、条件付き作成に勝った側だけが成功する
  if (!(await createOwner(bucket, owner))) throw alreadySetUp();
  return issueOwnerSession(owner, now);
}

/**
 * 導出値を照合し、合っていれば編集者の文書を返す。先に試行を数え、数えられたリクエストだけが照合に進む。
 * attempts は、試行回数の数え先（ログインと、パスワードの再入力とで、同じ回数の制限を別々に数える）。
 */
async function verifyProof(bucket: ObjectStore, proof: string, now: Date, attempts: AttemptStore): Promise<OwnerDoc> {
  const proofHash = await hashProof(proof);
  if (proofHash === null) throw invalidInput();
  const owner = await readOwner(bucket);
  if (owner === null) throw new AppError(409, "not_set_up", "初期設定がまだ済んでいません");

  const reservation = await reserveAttempt(attempts, now.getTime());
  if (!reservation.allowed) throw tooManyAttempts(reservation.retryAfterSec, reservation.cause);

  if (!constantTimeEqual(proofHash, owner.proofHash)) {
    throw new AppError(401, "invalid_credentials", "パスワードが違います", {
      remainingAttempts: reservation.remainingAttempts,
    });
  }
  return owner;
}

export async function logIn(bucket: ObjectStore, request: LoginRequest, now: Date): Promise<IssuedSession> {
  return issueOwnerSession(await verifyProof(bucket, request.proof, now, loginAttemptStore(bucket)), now);
}

/**
 * パスワードの再入力の確認（取り返しのつかない操作の前に、編集者セッションに加えて求める）。
 * 合っていなければ 401 / 429 を投げる。セッションは発行しない。
 * 呼び出し側が、編集者セッションを確かめてから呼ぶこと（試行回数を、ログインとは別に数えるため。
 * 誰でも呼べる経路から呼ぶと、ログインの試行回数の制限を2倍にしてしまう）。
 */
export async function confirmOwner(bucket: ObjectStore, proof: string, now: Date): Promise<void> {
  await verifyProof(bucket, proof, now, confirmAttemptStore(bucket));
}

/** この保存先に、編集者の認証情報があるか（初期設定が済んでいるか）。 */
export async function hasOwner(bucket: ObjectStore): Promise<boolean> {
  return (await readOwner(bucket)) !== null;
}

/** 閲覧トークンを発行する。gateId が変わると（合言葉・slug の変更）無効になる。 */
export async function issueViewerSession(bucket: ObjectStore, gateId: string, now: Date): Promise<IssuedSession> {
  const owner = await readOwner(bucket);
  if (owner === null) throw new Error("初期設定の前に閲覧トークンは発行できない");
  const exp = now.getTime() + VIEWER_SESSION_SEC * 1000;
  return {
    token: await issueToken({ r: "viewer", exp, g: gateId }, signingKeyOf(owner)),
    maxAgeSec: VIEWER_SESSION_SEC,
  };
}

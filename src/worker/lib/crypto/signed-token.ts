import { decodeBase64Url, encodeBase64Url } from "../../../shared/encoding/base64url";

/**
 * HMAC-SHA256 で署名したステートレスなトークン。
 * 形式: base64url(JSONペイロード) + "." + base64url(署名)。署名の対象は前半の文字列。
 */

export type TokenRole = "owner" | "viewer";

/** r: 用途、exp: 失効時刻（ミリ秒のエポック）、g: 閲覧トークンが結び付くページの gateId。 */
export type TokenPayload = { r: TokenRole; exp: number; g?: string };

const encoder = new TextEncoder();

function importKey(key: Uint8Array, usage: "sign" | "verify"): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", new Uint8Array(key), { name: "HMAC", hash: "SHA-256" }, false, [usage]);
}

export async function issueToken(payload: TokenPayload, key: Uint8Array): Promise<string> {
  const body = encodeBase64Url(encoder.encode(JSON.stringify(payload)));
  const signature = await crypto.subtle.sign("HMAC", await importKey(key, "sign"), encoder.encode(body));
  return `${body}.${encodeBase64Url(new Uint8Array(signature))}`;
}

/**
 * 正規の表記の base64url だけを復号する。base64 は末尾の余りビットが違っても同じバイト列になるので、
 * 発行したときの文字列と1文字でも違うトークンを通さないよう、符号化し直して一致を確かめる。
 */
function decodeCanonical(text: string): Uint8Array | null {
  const bytes = decodeBase64Url(text);
  return bytes !== null && encodeBase64Url(bytes) === text ? bytes : null;
}

function parsePayload(bytes: Uint8Array): TokenPayload | null {
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null) return null;
  const { r, exp, g } = value as Record<string, unknown>;
  if (r !== "owner" && r !== "viewer") return null;
  if (typeof exp !== "number" || !Number.isFinite(exp)) return null;
  if (g !== undefined && typeof g !== "string") return null;
  return g === undefined ? { r, exp } : { r, exp, g };
}

/**
 * トークンを検証し、有効ならペイロードを返す。署名・形式・用途・期限のどれかが合わなければ null
 * （壊れた入力でも例外にしない）。`exp <= now` は失効。
 */
export async function verifyToken(
  token: string,
  key: Uint8Array,
  now: number,
  expectedRole: TokenRole,
): Promise<TokenPayload | null> {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [body = "", signature = ""] = parts;
  if (body === "" || signature === "") return null;
  const signatureBytes = decodeCanonical(signature);
  const bodyBytes = decodeCanonical(body);
  if (signatureBytes === null || bodyBytes === null) return null;

  // 署名の比較は WebCrypto に任せる（定数時間）
  const valid = await crypto.subtle.verify(
    "HMAC",
    await importKey(key, "verify"),
    new Uint8Array(signatureBytes),
    encoder.encode(body),
  );
  if (!valid) return null;

  const payload = parsePayload(bodyBytes);
  if (payload === null || payload.r !== expectedRole || payload.exp <= now) return null;
  return payload;
}

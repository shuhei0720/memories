import { encodeBase64Url } from "../encoding/base64url";

export const PASSWORD_MIN_LENGTH = 8;

/** ブラウザ側で行う鍵導出の反復回数（PBKDF2-HMAC-SHA256）。 */
export const KDF_ITERATIONS = 600_000;

const PROOF_BITS = 256;

export function isAcceptablePassword(password: string): boolean {
  return password.length >= PASSWORD_MIN_LENGTH;
}

/**
 * パスワードから、サーバーへ送る導出値（base64url・32バイト）を作る。
 * 無料枠のCPU制限のため、重い鍵導出はブラウザで行い、サーバーは導出値のハッシュだけを保存する。
 */
export async function deriveProof(password: string, salt: string, iterations: number): Promise<string> {
  const encoder = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: encoder.encode(salt), iterations },
    keyMaterial,
    PROOF_BITS,
  );
  return encodeBase64Url(new Uint8Array(bits));
}

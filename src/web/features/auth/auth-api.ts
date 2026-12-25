import type { AuthStatus } from "../../../shared/auth/auth-api";
import { deriveProof, KDF_ITERATIONS } from "../../../shared/auth/password";
import { encodeBase64Url } from "../../../shared/encoding/base64url";
import { api } from "../../lib/api/http";

export function getAuthStatus(): Promise<AuthStatus> {
  return api<AuthStatus>("/api/auth/status");
}

/**
 * 初期設定。鍵導出はブラウザで行い、サーバーには導出値だけを送る。
 * メンバーのスペースでは、招待コード（invite）を本文に添える。
 */
export async function setupOwner(password: string, invite: string | null = null): Promise<void> {
  const salt = encodeBase64Url(crypto.getRandomValues(new Uint8Array(16)));
  const proof = await deriveProof(password, salt, KDF_ITERATIONS);
  await api("/api/auth/setup", { method: "POST", json: invite === null ? { salt, proof } : { salt, proof, invite } });
}

export async function loginOwner(password: string, kdf: NonNullable<AuthStatus["kdf"]>): Promise<void> {
  const proof = await deriveProof(password, kdf.salt, kdf.iterations);
  await api("/api/auth/login", { method: "POST", json: { proof } });
}

export function logoutOwner(): Promise<void> {
  return api<void>("/api/auth/logout", { method: "POST" });
}

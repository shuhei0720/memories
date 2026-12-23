import { z } from "zod";

/** 導出値（32バイトの base64url = 43文字）。 */
const proofSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

/** 初期設定時にブラウザが生成する salt（16バイト以上の base64url）。 */
const saltSchema = z.string().regex(/^[A-Za-z0-9_-]{22,64}$/);

export const setupRequestSchema = z.object({ salt: saltSchema, proof: proofSchema });
export type SetupRequest = z.infer<typeof setupRequestSchema>;

export const loginRequestSchema = z.object({ proof: proofSchema });
export type LoginRequest = z.infer<typeof loginRequestSchema>;

/** `GET /api/auth/status` の応答。kdf は初期設定済みのときだけ入る（ログイン時の鍵導出に使う）。 */
export type AuthStatus = {
  setupDone: boolean;
  authenticated: boolean;
  kdf: { salt: string; iterations: number } | null;
};

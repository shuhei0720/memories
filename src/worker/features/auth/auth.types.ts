import { z } from "zod";

/** `auth/owner.json` の形（docs/rules/storage.md）。パスワードやその導出値そのものは保存しない。 */
export const ownerDocSchema = z.object({
  schemaVersion: z.literal(1),
  /** ブラウザ側の鍵導出に使う salt と反復回数（ログイン画面に返す）。 */
  salt: z.string().min(1),
  iterations: z.number().int().positive(),
  /** 導出値（32バイト）の SHA-256（16進）。 */
  proofHash: z.string().regex(/^[0-9a-f]{64}$/),
  /** トークンの署名鍵（乱数32バイトの base64url）。 */
  signingKey: z.string().min(1),
  createdAt: z.string(),
});
export type OwnerDoc = z.infer<typeof ownerDocSchema>;

/** `auth/login-attempts.json` の形。ログインの試行回数の窓。 */
export const loginAttemptsDocSchema = z.object({
  schemaVersion: z.literal(1),
  windowStartedAt: z.number(),
  attempts: z.number().int().min(0),
});
export type LoginAttemptsDoc = z.infer<typeof loginAttemptsDocSchema>;

/** 発行したトークンと、Cookie に付ける有効期間。 */
export type IssuedSession = { token: string; maxAgeSec: number };

/** リクエストに付いてきたトークン（検証前）。 */
export type SessionTokens = { ownerToken?: string | undefined; viewerToken?: string | undefined };

/** トークンを検証した結果。viewerGateId は、有効な閲覧トークンが結び付いている gateId（無ければ null）。 */
export type Session = { isOwner: boolean; viewerGateId: string | null };

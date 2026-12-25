import { Hono } from "hono";
import { loginRequestSchema, setupRequestSchema } from "../../../shared/auth/auth-api";
import type { AppEnv } from "../../env";
import { currentSpace } from "../../lib/http/current-space";
import { readJsonBody } from "../../lib/http/json-body";
import { clearSessionCookie, readSessionTokens, setSessionCookie } from "../../lib/http/session-cookie";
import { log } from "../../lib/logging/log";
import { getAuthStatus, logIn, setUpOwner } from "./auth.service";

/** どのスペースにもある、認証のルート（状態・ログイン・ログアウト）。 */
export const authRoutes = new Hono<AppEnv>();

// 誰でも: 初期設定の有無と、ログイン時の鍵導出に必要な条件だけを返す
authRoutes.get("/api/auth/status", async (c) => {
  return c.json(await getAuthStatus(currentSpace(c).authStore, readSessionTokens(c), new Date()));
});

// 誰でも: 試行回数の制限つき
authRoutes.post("/api/auth/login", async (c) => {
  const request = await readJsonBody(c, loginRequestSchema);
  const session = await logIn(currentSpace(c).authStore, request, new Date());
  setSessionCookie(c, "owner", session);
  return c.json({ ok: true });
});

// 誰でも: 編集者Cookieを消すだけ
authRoutes.post("/api/auth/logout", (c) => {
  clearSessionCookie(c, "owner");
  return c.body(null, 204);
});

/**
 * 管理者のスペースの初期設定。メンバーのスペースには載せない
 * （メンバーの初期設定は招待コードが要る。features/spaces が持つ）。
 */
export const rootSetupRoutes = new Hono<AppEnv>();

// 未設定時のみ: 最初にアクセスした人が編集者になる
rootSetupRoutes.post("/api/auth/setup", async (c) => {
  const request = await readJsonBody(c, setupRequestSchema);
  const session = await setUpOwner(currentSpace(c).authStore, request, new Date());
  setSessionCookie(c, "owner", session);
  log.info("auth.setup.done", { requestId: c.get("requestId") });
  return c.body(null, 201);
});

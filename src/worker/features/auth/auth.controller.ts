import { Hono } from "hono";
import { loginRequestSchema, setupRequestSchema } from "../../../shared/auth/auth-api";
import type { AppEnv } from "../../env";
import { readJsonBody } from "../../lib/http/json-body";
import { clearSessionCookie, OWNER_COOKIE, readSessionTokens, setSessionCookie } from "../../lib/http/session-cookie";
import { log } from "../../lib/logging/log";
import { getAuthStatus, logIn, setUpOwner } from "./auth.service";

export const authRoutes = new Hono<AppEnv>();

// 誰でも: 初期設定の有無と、ログイン時の鍵導出に必要な条件だけを返す
authRoutes.get("/api/auth/status", async (c) => {
  return c.json(await getAuthStatus(c.env.BUCKET, readSessionTokens(c), new Date()));
});

// 未設定時のみ: 最初にアクセスした人が編集者になる
authRoutes.post("/api/auth/setup", async (c) => {
  const request = await readJsonBody(c, setupRequestSchema);
  const session = await setUpOwner(c.env.BUCKET, request, new Date());
  setSessionCookie(c, OWNER_COOKIE, session);
  log.info("auth.setup.done", { requestId: c.get("requestId") });
  return c.body(null, 201);
});

// 誰でも: 試行回数の制限つき
authRoutes.post("/api/auth/login", async (c) => {
  const request = await readJsonBody(c, loginRequestSchema);
  const session = await logIn(c.env.BUCKET, request, new Date());
  setSessionCookie(c, OWNER_COOKIE, session);
  return c.json({ ok: true });
});

// 誰でも: 編集者Cookieを消すだけ
authRoutes.post("/api/auth/logout", (c) => {
  clearSessionCookie(c, OWNER_COOKIE);
  return c.body(null, 204);
});

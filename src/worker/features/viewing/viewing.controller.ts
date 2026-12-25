import type { Context } from "hono";
import { Hono } from "hono";
import { answerRequestSchema, openRequestSchema, unlockRequestSchema } from "../../../shared/viewing/viewing-api";
import type { AnswerResponse, ViewInfo } from "../../../shared/viewing/viewing-api";
import type { AppEnv } from "../../env";
import { currentSpace } from "../../lib/http/current-space";
import { readJsonBody } from "../../lib/http/json-body";
import { readSessionTokens, setSessionCookie } from "../../lib/http/session-cookie";
import { log } from "../../lib/logging/log";
import { resolveSession } from "../auth/auth.service";
import { requireOwner } from "../auth/require-owner";
import { getAnswerStatus, getViewContent, openView, recordAnswer, resetAnswer, unlockView } from "./viewing.service";

/**
 * 閲覧と回答のルート。slug は URL に載せず本文でだけ受ける（docs/rules/security.md）。
 */
export const viewingRoutes = new Hono<AppEnv>();

const sessionOf = (c: Context<AppEnv>, now: Date) => resolveSession(currentSpace(c).authStore, readSessionTokens(c), now);

// 誰でも: ページの状態（locked / open）だけを返す。合言葉なしのページでは閲覧Cookieを発行する
viewingRoutes.post("/api/view/open", async (c) => {
  const request = await readJsonBody(c, openRequestSchema);
  const now = new Date();
  const { store, authStore } = currentSpace(c);
  const result = await openView(store, authStore, request, await sessionOf(c, now), now);
  if (result.viewerSession !== null) setSessionCookie(c, "viewer", result.viewerSession);
  return c.json(result.info);
});

// 誰でも: 試行回数の制限つき。通れば閲覧Cookieを発行する
viewingRoutes.post("/api/view/unlock", async (c) => {
  const request = await readJsonBody(c, unlockRequestSchema);
  const { store, authStore } = currentSpace(c);
  const viewerSession = await unlockView(store, authStore, request, new Date());
  setSessionCookie(c, "viewer", viewerSession);
  const info: ViewInfo = { state: "open", preview: false };
  return c.json(info);
});

// 編集者（プレビュー用）か、公開中のページの有効な閲覧者
viewingRoutes.get("/api/view/content", async (c) => {
  return c.json(await getViewContent(currentSpace(c).store, await sessionOf(c, new Date())));
});

// 公開中のページの有効な閲覧者のみ（編集者セッションだけでは記録しない）
viewingRoutes.post("/api/view/answer", async (c) => {
  const request = await readJsonBody(c, answerRequestSchema, "invalid_choice");
  const now = new Date();
  const result = await recordAnswer(currentSpace(c).store, request, await sessionOf(c, now), now);
  if (result.created) log.info("viewing.answer.recorded", { requestId: c.get("requestId") });
  const response: AnswerResponse = { answer: result.answer };
  return c.json(response);
});

// 編集者: 回答の確認
viewingRoutes.get("/api/answer", requireOwner, async (c) => {
  return c.json(await getAnswerStatus(currentSpace(c).store));
});

// 編集者: 回答の記録を消す
viewingRoutes.delete("/api/answer", requireOwner, async (c) => {
  await resetAnswer(currentSpace(c).store);
  return c.body(null, 204);
});

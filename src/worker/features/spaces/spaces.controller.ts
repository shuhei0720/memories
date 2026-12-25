import { Hono, type Context } from "hono";
import { loginRequestSchema } from "../../../shared/auth/auth-api";
import { createSpaceRequestSchema, joinRequestSchema } from "../../../shared/spaces/spaces-api";
import type { AppEnv } from "../../env";
import { currentSpace } from "../../lib/http/current-space";
import { readJsonBody } from "../../lib/http/json-body";
import { keepAlive } from "../../lib/http/keep-alive";
import { setSessionCookie } from "../../lib/http/session-cookie";
import { log } from "../../lib/logging/log";
import { confirmOwner } from "../auth/auth.service";
import { requireOwner } from "../auth/require-owner";
import {
  createSpace,
  joinSpace,
  listSpaces,
  removeSpace,
  renewSpaceInvite,
  type CleanupFailureReporter,
} from "./spaces.service";

/** 後始末の失敗を記録する（本体の処理は成功として返す）。消し残りは読まれることがなく、スペースの削除で消える。 */
const reportCleanupFailure =
  (c: Context<AppEnv>): CleanupFailureReporter =>
  (cause) => {
    log.warn("spaces.sweep.failed", { requestId: c.get("requestId") }, cause);
  };

/**
 * 招待の管理。管理者のスペースにだけ載せる（管理者＝管理者のスペースの編集者）。
 * ログには、スペースのID・名前・招待コードを書かない（docs/rules/logging.md）。
 */
export const spacesAdminRoutes = new Hono<AppEnv>();

// 管理者: 招待した人の一覧
spacesAdminRoutes.get("/api/spaces", requireOwner, async (c) => {
  return c.json(await listSpaces(c.env.BUCKET));
});

// 管理者: 招待を作る。招待コードは、この応答でだけ返す
spacesAdminRoutes.post("/api/spaces", requireOwner, async (c) => {
  const request = await readJsonBody(c, createSpaceRequestSchema);
  const created = await createSpace(c.env.BUCKET, request, new Date());
  log.info("spaces.created", { requestId: c.get("requestId") });
  return c.json(created, 201);
});

// 管理者＋パスワードの再入力: 招待リンクを作り直す（前のパスワード・セッション・閲覧の許可は無効になる）
spacesAdminRoutes.post("/api/spaces/:id/invite", requireOwner, async (c) => {
  const { proof } = await readJsonBody(c, loginRequestSchema);
  await confirmOwner(currentSpace(c).authStore, proof, new Date());
  const response = await renewSpaceInvite(c.env.BUCKET, c.req.param("id"), reportCleanupFailure(c));
  log.info("spaces.invite.renewed", { requestId: c.get("requestId") });
  return c.json(response);
});

// 管理者＋パスワードの再入力: メンバーを削除する（そのスペースの保存物をすべて消す）
spacesAdminRoutes.post("/api/spaces/:id/removal", requireOwner, async (c) => {
  const { proof } = await readJsonBody(c, loginRequestSchema);
  await confirmOwner(currentSpace(c).authStore, proof, new Date());
  await removeSpace(c.env.BUCKET, c.req.param("id"));
  log.info("spaces.removed", { requestId: c.get("requestId") });
  return c.body(null, 204);
});

/** メンバーのスペースの初期設定。メンバーのスペースにだけ載せる。 */
export const joinRoutes = new Hono<AppEnv>();

// 有効な招待コードを本文で示した人: 最初の1回だけ、パスワードを決められる
joinRoutes.post("/api/auth/setup", async (c) => {
  const request = await readJsonBody(c, joinRequestSchema);
  const { id } = currentSpace(c);
  if (id === null) throw new Error("メンバーの初期設定が、管理者のスペースに載っている");
  // 認証情報を作ってから台帳を「利用中」にするまでを、利用者が接続を切っても最後まで行う
  const joining = joinSpace(c.env.BUCKET, id, request, new Date(), reportCleanupFailure(c));
  keepAlive(c, joining);
  const session = await joining;
  setSessionCookie(c, "owner", session);
  log.info("auth.setup.done", { requestId: c.get("requestId") });
  return c.body(null, 201);
});

import type { MiddlewareHandler } from "hono";
import type { AppEnv } from "../../env";
import { unauthorized } from "../../lib/http/app-error";
import { readSessionTokens } from "../../lib/http/session-cookie";
import { resolveSession } from "./auth.service";

/** 編集者専用のルートに付ける。有効な編集者セッションがなければ 401。 */
export const requireOwner: MiddlewareHandler<AppEnv> = async (c, next) => {
  const { ownerToken } = readSessionTokens(c);
  const session = await resolveSession(c.env.BUCKET, { ownerToken }, new Date());
  if (!session.isOwner) throw unauthorized();
  await next();
};

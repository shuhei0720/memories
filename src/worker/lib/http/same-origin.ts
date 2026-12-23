import type { MiddlewareHandler } from "hono";
import type { AppEnv } from "../../env";
import { AppError } from "./app-error";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/** Origin ヘッダーが、リクエストを受けた自サイトのオリジンと一致するか（無い場合は一致しない扱い）。 */
export function isSameOrigin(origin: string | undefined, requestUrl: string): boolean {
  return origin !== undefined && origin === new URL(requestUrl).origin;
}

/** 状態を変えるリクエストは、自サイトの画面から送られたものだけ受け付ける（docs/rules/security.md）。 */
export const requireSameOrigin: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (!SAFE_METHODS.has(c.req.method) && !isSameOrigin(c.req.header("Origin"), c.req.url)) {
    throw new AppError(403, "bad_origin", "このサイトの画面から操作してください");
  }
  await next();
};

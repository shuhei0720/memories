import type { MiddlewareHandler } from "hono";
import type { AppEnv } from "../../env";

/** APIの応答（成功・エラーとも）をブラウザや中継にキャッシュさせない。 */
export const noStore: MiddlewareHandler<AppEnv> = async (c, next) => {
  await next();
  c.res.headers.set("Cache-Control", "no-store");
};

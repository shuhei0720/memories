import type { MiddlewareHandler } from "hono";
import type { AppEnv } from "../../env";

/** 開発・テストで使うホスト名。ここだけは http のまま受ける。 */
const LOCAL_HOSTNAMES = new Set(["localhost", "127.0.0.1"]);

/** http でのアクセスを https へ送る（Secure 属性つきの Cookie は https でしか送られないため）。 */
export const redirectToHttps: MiddlewareHandler<AppEnv> = async (c, next) => {
  const url = new URL(c.req.url);
  if (url.protocol === "http:" && !LOCAL_HOSTNAMES.has(url.hostname)) {
    url.protocol = "https:";
    return c.redirect(url.toString(), 301);
  }
  await next();
};

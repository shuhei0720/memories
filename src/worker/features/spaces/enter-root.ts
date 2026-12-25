import type { MiddlewareHandler } from "hono";
import type { AppEnv } from "../../env";
import { rootSpace } from "./spaces.service";

/** 管理者のスペースのルート（/api/*・/media/*）に付ける。保存先は、これまでのキーのままのバケット。 */
export const enterRoot: MiddlewareHandler<AppEnv> = async (c, next) => {
  c.set("space", rootSpace(c.env.BUCKET));
  await next();
};

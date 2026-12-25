import type { MiddlewareHandler } from "hono";
import type { AppEnv } from "../../env";
import { notFound } from "../../lib/http/app-error";
import { keepAlive } from "../../lib/http/keep-alive";
import { log } from "../../lib/logging/log";
import { openSpace, settleSpace } from "./spaces.service";

/**
 * メンバーのスペースのルート（/m/:space/…）の入口。URLの :space からスペースを決める。
 * 台帳に無い・削除中・形式の違うIDは、区別せず 404（docs/rules/security.md）。
 */
export const enterSpace: MiddlewareHandler<AppEnv> = async (c, next) => {
  const space = await openSpace(c.env.BUCKET, c.req.param("space") ?? "");
  if (space === null) throw notFound();
  c.set("space", space);
  await next();
};

/**
 * メンバーのスペースのAPI（/m/:space/api/*）に付ける後始末。処理のあとに台帳を読み直し、
 * - スペースが開いていなければ（処理の途中で削除された）、残った保存物を消して 404 を返す
 *   （削除と入れ違いになった書き込みを残さない）
 * - 初期設定が台帳を書く前に止まっていたら、台帳を「利用中」にそろえる
 * 対象は、URLの :space から決める（文脈からは読まない）。
 */
export const settleAfterRequest: MiddlewareHandler<AppEnv> = async (c, next) => {
  await next();
  const requestId = c.get("requestId");
  const settled = settleSpace(c.env.BUCKET, c.req.param("space") ?? "", new Date()).catch((cause: unknown) => {
    // 後始末なので、成功した保存を失敗に見せない。記録だけして、元の応答を返す
    log.warn("spaces.sweep.failed", { requestId }, cause);
    return "open" as const;
  });
  // 利用者が接続を切っても、最後まで行う
  keepAlive(c, settled);
  if ((await settled) === "closed") throw notFound();
};

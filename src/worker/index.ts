import { Hono } from "hono";
import type { AppEnv } from "./env";
import { authRoutes, rootSetupRoutes } from "./features/auth/auth.controller";
import { mediaRoutes } from "./features/media/media.controller";
import { pageRoutes } from "./features/page/page.controller";
import { enterRoot } from "./features/spaces/enter-root";
import { enterSpace, settleAfterRequest } from "./features/spaces/enter-space";
import { joinRoutes, spacesAdminRoutes } from "./features/spaces/spaces.controller";
import { viewingRoutes } from "./features/viewing/viewing.controller";
import { notFound } from "./lib/http/app-error";
import { handleError, handleNotFound } from "./lib/http/error-handler";
import { redirectToHttps } from "./lib/http/https-redirect";
import { noStore } from "./lib/http/no-store";
import { requireSameOrigin } from "./lib/http/same-origin";

/** Worker のエントリ。ミドルウェアとルートの組み立てだけを行う。 */
const app = new Hono<AppEnv>();

app.use("*", async (c, next) => {
  c.set("requestId", crypto.randomUUID());
  await next();
});
app.use("*", redirectToHttps);
app.use("/api/*", noStore);
app.use("/m/:space/api/*", noStore);
app.use("*", requireSameOrigin);

/** どのスペースにもあるルート群。どのスペースの保存先を使うかは、手前の入口（enterRoot / enterSpace）が決める。 */
const common = new Hono<AppEnv>();
common.route("/", authRoutes);
common.route("/", pageRoutes);
common.route("/", mediaRoutes);
common.route("/", viewingRoutes);

/** メンバーのスペース（/m/<ID>/…）。初期設定は招待コードが要る（招待コードの要らない初期設定は載せない）。 */
const member = new Hono<AppEnv>();
member.use("*", enterSpace);
member.use("/api/*", settleAfterRequest);
member.route("/", joinRoutes);
member.route("/", common);
// 一致しなかった /m/<ID>/… を、管理者のスペースのルート群に落とさない
member.all("*", () => {
  throw notFound();
});

/** 管理者のスペース（これまでのURLのまま）。招待の管理は、ここにだけ載せる。 */
const root = new Hono<AppEnv>();
root.use("/api/*", enterRoot);
root.use("/media/*", enterRoot);
root.route("/", rootSetupRoutes);
root.route("/", spacesAdminRoutes);
root.route("/", common);

app.route("/m/:space", member);
app.route("/", root);

app.notFound(handleNotFound);
app.onError(handleError);

export default app;

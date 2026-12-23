import { Hono } from "hono";
import type { AppEnv } from "./env";
import { authRoutes } from "./features/auth/auth.controller";
import { mediaRoutes } from "./features/media/media.controller";
import { pageRoutes } from "./features/page/page.controller";
import { viewingRoutes } from "./features/viewing/viewing.controller";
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
app.use("*", requireSameOrigin);

app.route("/", authRoutes);
app.route("/", pageRoutes);
app.route("/", mediaRoutes);
app.route("/", viewingRoutes);

app.notFound(handleNotFound);
app.onError(handleError);

export default app;

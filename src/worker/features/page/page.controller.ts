import { Hono } from "hono";
import {
  accessRequestSchema,
  publishedRequestSchema,
  saveContentRequestSchema,
} from "../../../shared/page/page-api";
import type { AppEnv } from "../../env";
import { currentSpace } from "../../lib/http/current-space";
import { readJsonBody } from "../../lib/http/json-body";
import { log } from "../../lib/logging/log";
import { requireOwner } from "../auth/require-owner";
import { changeAccess, getEditorPage, regenerateSlug, saveContent, setPublished } from "./page.service";

/** ページの編集API。すべて編集者専用。 */
export const pageRoutes = new Hono<AppEnv>();

pageRoutes.get("/api/page", requireOwner, async (c) => {
  return c.json(await getEditorPage(currentSpace(c).store, new Date()));
});

pageRoutes.put("/api/page/content", requireOwner, async (c) => {
  const request = await readJsonBody(c, saveContentRequestSchema, "invalid_content");
  return c.json(await saveContent(currentSpace(c).store, request, new Date()));
});

pageRoutes.put("/api/page/access", requireOwner, async (c) => {
  const request = await readJsonBody(c, accessRequestSchema);
  return c.json(await changeAccess(currentSpace(c).store, request, new Date()));
});

pageRoutes.put("/api/page/published", requireOwner, async (c) => {
  const request = await readJsonBody(c, publishedRequestSchema);
  const result = await setPublished(currentSpace(c).store, request.published, new Date());
  log.info("page.published.changed", { requestId: c.get("requestId"), published: result.published });
  return c.json(result);
});

pageRoutes.post("/api/page/slug", requireOwner, async (c) => {
  return c.json(await regenerateSlug(currentSpace(c).store, new Date()));
});

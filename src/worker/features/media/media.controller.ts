import { Hono } from "hono";
import type { AppEnv } from "../../env";
import { invalidInput } from "../../lib/http/app-error";
import { readSessionTokens } from "../../lib/http/session-cookie";
import { requireOwner } from "../auth/require-owner";
import { mediaResponseHead, parseRangeHeader, parseUploadParams, selectReadConditions } from "./media-http";
import { openMedia, removeMedia, uploadMedia } from "./media.service";

export const mediaRoutes = new Hono<AppEnv>();

// 編集者: 本文のバイト列をそのまま保存する
mediaRoutes.post("/api/media", requireOwner, async (c) => {
  const params = parseUploadParams({
    kind: c.req.query("kind"),
    width: c.req.query("width"),
    height: c.req.query("height"),
    contentLength: c.req.header("Content-Length"),
    contentType: c.req.header("Content-Type"),
  });
  const body = c.req.raw.body;
  if (body === null) throw invalidInput();
  return c.json(await uploadMedia(c.env.BUCKET, params, body), 201);
});

// 編集者: ページが参照していないメディアだけ削除できる
mediaRoutes.delete("/api/media/:id", requireOwner, async (c) => {
  await removeMedia(c.env.BUCKET, c.req.param("id"));
  return c.body(null, 204);
});

// 編集者 or 有効な閲覧トークン（判定は service）。Cookie がなければ、Range や条件つきでも 401
mediaRoutes.get("/media/:id", async (c) => {
  const object = await openMedia(
    c.env.BUCKET,
    c.req.param("id"),
    readSessionTokens(c),
    selectReadConditions(c.req.raw.headers),
    new Date(),
  );
  const body = "body" in object ? object.body : null;
  const head = mediaResponseHead(
    {
      size: object.size,
      httpEtag: object.httpEtag,
      contentType: object.httpMetadata?.contentType,
      range: object.range,
      hasBody: body !== null,
    },
    parseRangeHeader(c.req.header("Range")),
  );
  if (body !== null && (head.status === 200 || head.status === 206)) {
    return c.body(body, head.status, head.headers);
  }
  // 本文を返さない応答（304・416）。取り出し済みのストリームがあれば閉じる
  await body?.cancel();
  return c.body(null, head.status, head.headers);
});

import { Hono } from "hono";
import type { AppEnv } from "../../env";
import { invalidInput } from "../../lib/http/app-error";
import { currentSpace } from "../../lib/http/current-space";
import { keepAlive } from "../../lib/http/keep-alive";
import { readSessionTokens } from "../../lib/http/session-cookie";
import { resolveSession } from "../auth/auth.service";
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
  const { store, mediaQuota } = currentSpace(c);
  // 保存のあとの確認（上限の数え直し）は、送信側が接続を切っても最後まで行う。
  // 上限に当たったときの片づけ（使っていない古いものを消す）は、上限のあるスペース（メンバー）でだけ起きる
  const uploading = uploadMedia(store, params, body, mediaQuota, new Date());
  keepAlive(c, uploading);
  return c.json(await uploading, 201);
});

// 編集者: ページが参照していないメディアだけ削除できる
mediaRoutes.delete("/api/media/:id", requireOwner, async (c) => {
  await removeMedia(currentSpace(c).store, c.req.param("id"));
  return c.body(null, 204);
});

// 編集者 or 有効な閲覧トークン（判定は service）。Cookie がなければ、Range や条件つきでも 401
mediaRoutes.get("/media/:id", async (c) => {
  const { store, authStore } = currentSpace(c);
  const session = await resolveSession(authStore, readSessionTokens(c), new Date());
  const object = await openMedia(store, c.req.param("id"), session, selectReadConditions(c.req.raw.headers));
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

import type { ErrorHandler, NotFoundHandler } from "hono";
import type { ApiErrorBody } from "../../../shared/http/api-error";
import type { AppEnv } from "../../env";
import { log } from "../logging/log";
import { AppError, notFound } from "./app-error";

/** エラー応答はキャッシュさせない（/media のエラーも含む）。 */
const NO_STORE = { "Cache-Control": "no-store" };

/** 認証まわりの拒否として記録するコード（docs/rules/logging.md: 認証の失敗は記録する）。 */
const AUTH_REJECTIONS = new Set([
  "invalid_credentials",
  "wrong_passphrase",
  "invalid_invite",
  "too_many_attempts",
  "bad_origin",
]);

const INTERNAL_ERROR: ApiErrorBody = {
  error: { code: "internal_error", message: "サーバーでエラーが発生しました。時間をおいてやり直してください" },
};

/** すべての例外を共通形式のエラー応答に変換する。想定外の例外は記録し、内部情報を応答に出さない。 */
export const handleError: ErrorHandler<AppEnv> = (err, c) => {
  const requestId = c.get("requestId");
  if (err instanceof AppError) {
    if (AUTH_REJECTIONS.has(err.code)) {
      // URL・slug・入力値は記録しない。要約（コードと回数）だけ
      log.warn("http.rejected", { requestId, code: err.code, ...err.detail }, err.cause);
    }
    return c.json(err.toBody(), err.status, NO_STORE);
  }
  log.error("http.unhandled", { requestId, method: c.req.method }, err);
  return c.json(INTERNAL_ERROR, 500, NO_STORE);
};

export const handleNotFound: NotFoundHandler<AppEnv> = (c) => c.json(notFound().toBody(), 404, NO_STORE);

import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { ApiErrorBody } from "../../../shared/http/api-error";

type ErrorDetail = Omit<ApiErrorBody["error"], "code" | "message">;

/**
 * 利用者に返すエラー。service が投げ、エントリのエラー処理が共通形式の応答に変換する。
 * message は画面に出しても差し支えない文だけにする（内部情報・秘密値を入れない）。
 */
export class AppError extends Error {
  constructor(
    readonly status: ContentfulStatusCode,
    readonly code: string,
    message: string,
    readonly detail: ErrorDetail = {},
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "AppError";
  }

  toBody(): ApiErrorBody {
    return { error: { code: this.code, message: this.message, ...this.detail } };
  }
}

export const unauthorized = () => new AppError(401, "unauthorized", "ログインが必要です");

/** 存在しないものと、見せてはいけないものを区別しない（docs/rules/security.md）。 */
export const notFound = () => new AppError(404, "not_found", "見つかりません");

export const invalidInput = (code = "invalid_input") => new AppError(400, code, "入力内容を確認してください");

export const tooManyAttempts = (retryAfterSec: number, cause?: unknown) =>
  new AppError(
    429,
    "too_many_attempts",
    "試行回数が上限に達しました。しばらくしてからやり直してください",
    { retryAfterSec },
    cause === undefined ? undefined : { cause },
  );

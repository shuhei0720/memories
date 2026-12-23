import type { Context } from "hono";
import type { z } from "zod";
import type { AppEnv } from "../../env";
import { AppError, invalidInput } from "./app-error";

/** JSON本文の大きさの上限。ページ内容の上限（文字数・件数）よりも十分に大きい。 */
const MAX_JSON_BYTES = 512 * 1024;

/**
 * JSON本文を読み、スキーマで検証して返す。読めない・合わない場合は 400（code は呼び出し側が指定）。
 * 大きすぎる本文は解析しない（docs/rules/architecture.md: Worker 内で大きなJSONを解析しない）。
 */
export async function readJsonBody<T>(c: Context<AppEnv>, schema: z.ZodType<T>, errorCode = "invalid_input"): Promise<T> {
  const tooLarge = () => new AppError(413, "too_large", "送信内容が大きすぎます");
  if (Number(c.req.header("Content-Length") ?? 0) > MAX_JSON_BYTES) throw tooLarge();
  const text = await c.req.text();
  if (text.length > MAX_JSON_BYTES) throw tooLarge();

  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw invalidInput(errorCode);
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) throw invalidInput(errorCode);
  return parsed.data;
}

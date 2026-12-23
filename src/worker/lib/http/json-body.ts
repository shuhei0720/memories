import type { Context } from "hono";
import type { z } from "zod";
import type { AppEnv } from "../../env";
import { AppError, invalidInput } from "./app-error";

/** JSON本文の大きさの上限（バイト数）。ページ内容の上限（文字数・件数）よりも十分に大きい。 */
const MAX_JSON_BYTES = 512 * 1024;

const tooLarge = () => new AppError(413, "too_large", "送信内容が大きすぎます");

/**
 * 本文を文字列として読む。届いた分のバイト数を数えながら読み、上限を超えた時点で残りを読まずに打ち切る
 * （Content-Length のない送信でも、読み切るまで Worker のメモリと時間を使わせない）。
 */
async function readTextWithinLimit(body: ReadableStream<Uint8Array> | null, maxBytes: number): Promise<string> {
  if (body === null) return "";
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let receivedBytes = 0;
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    receivedBytes += value.byteLength;
    if (receivedBytes > maxBytes) {
      await reader.cancel();
      throw tooLarge();
    }
    // 多バイト文字がチャンクの境目で分かれていても、続きを待ってから文字にする
    text += decoder.decode(value, { stream: true });
  }
  return text + decoder.decode();
}

/**
 * JSON本文を読み、スキーマで検証して返す。読めない・合わない場合は 400（code は呼び出し側が指定）。
 * 大きすぎる本文は解析しない（docs/rules/architecture.md: Worker 内で大きなJSONを解析しない）。
 */
export async function readJsonBody<T>(c: Context<AppEnv>, schema: z.ZodType<T>, errorCode = "invalid_input"): Promise<T> {
  // 申告された大きさが上限を超えていれば、本文を読まずに断る。申告がない・不正な場合は、読みながら数える
  if (Number(c.req.header("Content-Length")) > MAX_JSON_BYTES) throw tooLarge();
  const text = await readTextWithinLimit(c.req.raw.body, MAX_JSON_BYTES);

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

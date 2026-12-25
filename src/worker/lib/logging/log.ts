/**
 * 構造化ログ（docs/rules/logging.md）。業務コードは console を直接使わず、必ずここを通す。
 * 書いてよいのは要約だけ。パスワード・合言葉・トークン・slug・リクエストURL・ページの内容・回答の内容・
 * 招待コードとそのハッシュ・認証の世代・スペースのIDと名前は渡さない（一覧は docs/rules/logging.md）。
 */

/** 要約として記録できる値。オブジェクトを丸ごと渡せないよう、単純な値だけにする。 */
type LogValue = string | number | boolean | null | undefined;

/** requestId（リクエスト単位の相関ID）は必ず付ける。 */
export type LogFields = { requestId: string } & Record<string, LogValue>;

type Level = "info" | "warn" | "error";

type FormattedError = { name: string; message: string; stack?: string; cause?: FormattedError };

function formatError(err: unknown): FormattedError {
  if (!(err instanceof Error)) return { name: "NonError", message: String(err) };
  const formatted: FormattedError = { name: err.name, message: err.message, stack: err.stack };
  return err.cause === undefined ? formatted : { ...formatted, cause: formatError(err.cause) };
}

function write(level: Level, name: string, fields: LogFields, err?: unknown): void {
  const line = JSON.stringify({ level, name, ...fields, ...(err === undefined ? {} : { err: formatError(err) }) });
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}

export const log = {
  /** 重要イベントだけ（どのイベントかは docs/rules/logging.md）。 */
  info: (name: string, fields: LogFields) => write("info", name, fields),
  /** err: 失敗の原因があれば渡す（`{ name, message, stack }` に整形して記録する）。 */
  warn: (name: string, fields: LogFields, err?: unknown) => write("warn", name, fields, err),
  error: (name: string, fields: LogFields, err?: unknown) => write("error", name, fields, err),
};

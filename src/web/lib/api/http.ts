import type { ApiErrorBody } from "../../../shared/http/api-error";
import { withSpace } from "../space";

/** APIがエラー応答を返したことを表す。code で分岐する。 */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly detail: ApiErrorBody["error"],
  ) {
    super(detail.message);
    this.name = "ApiError";
  }
}

/** 通信そのものが失敗した（圏外・時間切れ・応答が途中で切れた、など）ことを表す。 */
export class NetworkError extends Error {
  constructor() {
    super("通信に失敗しました");
    this.name = "NetworkError";
  }
}

type RequestOptions = {
  method?: "GET" | "POST" | "PUT" | "DELETE";
  /** JSONとして送る本文。 */
  json?: unknown;
  /** バイト列として送る本文（メディアのアップロード）。 */
  body?: Blob;
  /** 画面を閉じても送信を続ける（小さな本文だけに使える）。 */
  keepalive?: boolean;
};

/** 応答を待つ上限。過ぎたら通信を打ち切り、呼び出し側が再試行できるようにする。 */
const JSON_TIMEOUT_MS = 15_000;
const UPLOAD_BASE_TIMEOUT_MS = 60_000;
/** アップロードは大きさに応じて上限を延ばす（毎秒50KBの回線でも送り切れる長さ）。 */
const UPLOAD_BYTES_PER_MS = 50;

function timeoutMs(options: RequestOptions): number {
  return options.body ? UPLOAD_BASE_TIMEOUT_MS + options.body.size / UPLOAD_BYTES_PER_MS : JSON_TIMEOUT_MS;
}

/**
 * 同一オリジンのAPIを呼ぶ共通処理。成功時は本文（204 は undefined）を返す。
 * path は /api/… で渡す。いまのスペースの前置き（メンバーなら /m/<ID>）は、ここで付ける。
 * 応答が来ない・本文を最後まで読めないときは NetworkError にする（読めなかった成功を、空の成功として返さない）。
 */
export async function api<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const headers = new Headers({ Accept: "application/json" });
  let body: BodyInit | undefined;
  if (options.json !== undefined) {
    headers.set("Content-Type", "application/json");
    body = JSON.stringify(options.json);
  } else if (options.body) {
    headers.set("Content-Type", options.body.type);
    body = options.body;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs(options));
  let response: Response;
  let payload: unknown = null;
  let text: string;
  let readable = true;
  try {
    response = await fetch(withSpace(path), {
      method: options.method ?? "GET",
      headers,
      body,
      credentials: "same-origin",
      keepalive: options.keepalive,
      signal: controller.signal,
    });
    // 本文の受信中に通信が切れたら、ここで例外になる（下の catch で NetworkError にする）
    text = await response.text();
    if (text !== "") {
      try {
        payload = JSON.parse(text);
      } catch {
        readable = false;
      }
    }
  } catch {
    throw new NetworkError();
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    const detail = (payload as ApiErrorBody | null)?.error ?? { code: "unknown", message: "エラーが発生しました" };
    throw new ApiError(response.status, detail.code, detail);
  }
  if (!readable) throw new NetworkError();
  // 本文のない成功（204 や、本文なしの 201）は undefined
  return (text === "" ? undefined : payload) as T;
}

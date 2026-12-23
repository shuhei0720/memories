import type { ApiErrorBody } from "../../../shared/http/api-error";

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

/** 通信そのものが失敗した（圏外・タイムアウトなど）ことを表す。 */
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
};

/** 同一オリジンのAPIを呼ぶ共通処理。成功時は本文（204 は undefined）を返す。 */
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

  let response: Response;
  try {
    response = await fetch(path, { method: options.method ?? "GET", headers, body, credentials: "same-origin" });
  } catch {
    throw new NetworkError();
  }

  if (response.status === 204) return undefined as T;
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const detail = (payload as ApiErrorBody | null)?.error ?? { code: "unknown", message: "エラーが発生しました" };
    throw new ApiError(response.status, detail.code, detail);
  }
  return payload as T;
}

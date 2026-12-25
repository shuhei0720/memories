import { env } from "cloudflare:workers";
import app from "../../../src/worker/index";

/** 結合テストがアプリを呼ぶときのオリジン。 */
export const ORIGIN = "http://localhost";

export type SendOptions = {
  /** JSONとして送る本文。 */
  json?: unknown;
  /** バイト列として送る本文（Content-Length は自動で付けないので headers で指定する）。 */
  body?: BodyInit;
  headers?: Record<string, string>;
  /** Origin ヘッダー。省略時は自サイト、null で付けない。 */
  origin?: string | null;
  /** 実行文脈の waitUntil の受け口。渡すと、アプリが「接続が切れても最後まで走らせる」と預けた処理を受け取れる。 */
  waitUntil?: (promise: Promise<unknown>) => void;
};

/**
 * Cookie 置き場のキー。Path が `/` の Cookie は名前だけ（`mem_owner`）、それ以外は `名前@Path`（`mem_s_owner@/m/<ID>`）。
 * ブラウザと同じく、名前と Path の組で別々に覚える。
 */
export function cookieKey(name: string, path = "/"): string {
  return path === "/" ? name : `${name}@${path}`;
}

function parseCookieKey(key: string): { name: string; path: string } {
  const separator = key.indexOf("@");
  return separator < 0 ? { name: key, path: "/" } : { name: key.slice(0, separator), path: key.slice(separator + 1) };
}

/** Cookie の Path が、リクエストのパスに当てはまるか（ブラウザが Cookie を送る条件）。 */
function pathMatches(cookiePath: string, requestPath: string): boolean {
  return cookiePath === "/" || requestPath === cookiePath || requestPath.startsWith(`${cookiePath}/`);
}

/**
 * ブラウザ1つ分の代わり。Cookie を覚えて、Path の合うリクエストにだけ付け、状態を変えるメソッドには Origin を付ける。
 * アプリは本物の Worker ランタイムとローカルR2の上でそのまま動かす（モックしない）。
 */
export class TestClient {
  /**
   * base: このブラウザが開いているスペースの前置き（管理者のスペースは ""、メンバーのスペースは `/m/<ID>`）。
   * cookies: Cookie 置き場（キーは cookieKey を参照）。
   */
  constructor(
    readonly base = "",
    readonly cookies = new Map<string, string>(),
  ) {}

  /** 同じブラウザ（同じ Cookie 置き場）で、別のスペースを開く。 */
  at(base: string): TestClient {
    return new TestClient(base, this.cookies);
  }

  async send(method: string, path: string, options: SendOptions = {}): Promise<Response> {
    const url = new URL(`${ORIGIN}${this.base}${path}`);
    const headers = new Headers(options.headers);
    const origin = options.origin === undefined ? ORIGIN : options.origin;
    if (method !== "GET" && origin !== null) headers.set("Origin", origin);
    const pairs = [...this.cookies]
      .map(([key, value]) => ({ ...parseCookieKey(key), value }))
      .filter((cookie) => pathMatches(cookie.path, url.pathname))
      .map((cookie) => `${cookie.name}=${cookie.value}`);
    if (pairs.length > 0) headers.set("Cookie", pairs.join("; "));
    let body = options.body;
    if (options.json !== undefined) {
      headers.set("Content-Type", "application/json");
      body = JSON.stringify(options.json);
    }

    const executionCtx =
      options.waitUntil === undefined
        ? undefined
        : ({ waitUntil: options.waitUntil, passThroughOnException: () => undefined } as unknown as ExecutionContext);
    const response = await app.fetch(new Request(url, { method, headers, body }), env, executionCtx);
    this.remember(response);
    return response;
  }

  get(path: string, options?: SendOptions): Promise<Response> {
    return this.send("GET", path, options);
  }

  post(path: string, options?: SendOptions): Promise<Response> {
    return this.send("POST", path, options);
  }

  put(path: string, options?: SendOptions): Promise<Response> {
    return this.send("PUT", path, options);
  }

  delete(path: string, options?: SendOptions): Promise<Response> {
    return this.send("DELETE", path, options);
  }

  private remember(response: Response): void {
    for (const line of response.headers.getSetCookie()) {
      const [pair = "", ...attributes] = line.split(";").map((part) => part.trim());
      const separator = pair.indexOf("=");
      const name = pair.slice(0, separator);
      const value = pair.slice(separator + 1);
      const pathAttribute = attributes.find((attribute) => attribute.toLowerCase().startsWith("path="));
      const key = cookieKey(name, pathAttribute === undefined ? "/" : pathAttribute.slice("path=".length));
      const expired = value === "" || attributes.some((attribute) => attribute.toLowerCase() === "max-age=0");
      if (expired) this.cookies.delete(key);
      else this.cookies.set(key, value);
    }
  }
}

/** エラー応答の error 部分を取り出す。 */
export async function errorOf(response: Response): Promise<{ code: string; message: string } & Record<string, unknown>> {
  const body = await response.json<{ error: { code: string; message: string } & Record<string, unknown> }>();
  return body.error;
}

/** 応答の Set-Cookie から、指定した名前の行を返す（無ければ undefined）。 */
export function setCookieLine(response: Response, name: string): string | undefined {
  return response.headers.getSetCookie().find((line) => line.startsWith(`${name}=`));
}

/** R2 の全オブジェクトのキーと etag。リクエストの前後で比べて「状態が変わっていない」ことを確かめる。 */
export async function snapshotBucket(): Promise<string[]> {
  const listed = await env.BUCKET.list();
  return listed.objects.map((object) => `${object.key} ${object.etag}`).sort();
}

/**
 * トークンの署名を1文字だけ変えたものを返す。
 * 署名の先頭の文字を変える（末尾の文字は、変えても同じバイト列を表すことがあるため）。
 */
export function withTamperedSignature(token: string): string {
  const separator = token.indexOf(".");
  if (separator < 0 || separator === token.length - 1) throw new Error("署名つきトークンの形をしていない");
  const first = token[separator + 1];
  return `${token.slice(0, separator + 1)}${first === "A" ? "B" : "A"}${token.slice(separator + 2)}`;
}

import { afterEach, describe, expect, it, vi } from "vitest";
import { api, ApiError, NetworkError } from "../../../../../src/web/lib/api/http";

/** ネットワークの境界（fetch）だけを差し替える。 */
function stubFetch(handler: (input: string, init: RequestInit) => Promise<Response>) {
  const calls: { input: string; init: RequestInit }[] = [];
  vi.stubGlobal("fetch", (input: string, init: RequestInit = {}) => {
    calls.push({ input, init });
    return handler(input, init);
  });
  return calls;
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("APIの呼び出し", () => {
  it("成功した応答の本文を返す", async () => {
    stubFetch(async () => jsonResponse(200, { value: 1 }));
    await expect(api("/api/x")).resolves.toEqual({ value: 1 });
  });

  it("204 は undefined を返す", async () => {
    stubFetch(async () => new Response(null, { status: 204 }));
    await expect(api("/api/x", { method: "DELETE" })).resolves.toBeUndefined();
  });

  it("本文のない成功応答（201 など）は undefined を返す", async () => {
    stubFetch(async () => new Response(null, { status: 201 }));
    await expect(api("/api/x", { method: "POST", json: {} })).resolves.toBeUndefined();
  });

  it("本文の受信中に通信が切れたら NetworkError になる", async () => {
    stubFetch(async () => {
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('{"content":'));
          controller.error(new TypeError("network error"));
        },
      });
      return new Response(body, { status: 200 });
    });
    await expect(api("/api/x")).rejects.toBeInstanceOf(NetworkError);
  });

  it("エラー応答は、状態コードと code を持つ ApiError になる", async () => {
    stubFetch(async () => jsonResponse(401, { error: { code: "locked", message: "x" } }));
    const error = await api("/api/x").catch((cause: unknown) => cause);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 401, code: "locked" });
  });

  it("エラー応答の本文が読めなくても、状態コードつきの ApiError になる", async () => {
    stubFetch(async () => new Response("<html>bad gateway</html>", { status: 502 }));
    const error = await api("/api/x").catch((cause: unknown) => cause);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 502, code: "unknown" });
  });

  it("通信そのものが失敗したら NetworkError になる", async () => {
    stubFetch(async () => {
      throw new TypeError("Failed to fetch");
    });
    await expect(api("/api/x")).rejects.toBeInstanceOf(NetworkError);
  });

  it("成功の応答でも、本文が途中で切れて読めなければ NetworkError になる（null を成功として返さない）", async () => {
    stubFetch(async () => new Response('{"content":{"opening"', { status: 200 }));
    await expect(api("/api/x")).rejects.toBeInstanceOf(NetworkError);
  });

  it("応答が来ないまま時間切れになったら、通信を打ち切って NetworkError になる", async () => {
    vi.useFakeTimers();
    stubFetch(
      (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
        }),
    );
    const outcome = api("/api/x").catch((cause: unknown) => cause);
    await vi.advanceTimersByTimeAsync(14_999);
    await expect(Promise.race([outcome, Promise.resolve("pending")])).resolves.toBe("pending");
    await vi.advanceTimersByTimeAsync(1);
    await expect(outcome).resolves.toBeInstanceOf(NetworkError);
  });

  it("アップロードは、JSONの時間切れ（15秒）では打ち切らない", async () => {
    vi.useFakeTimers();
    let aborted = false;
    stubFetch(
      (_input, init) =>
        new Promise<Response>((resolve) => {
          init.signal?.addEventListener("abort", () => (aborted = true));
          setTimeout(() => resolve(jsonResponse(201, { id: "a" })), 30_000);
        }),
    );
    const outcome = api("/api/media", { method: "POST", body: new Blob(["x"], { type: "image/jpeg" }) });
    await vi.advanceTimersByTimeAsync(30_000);
    await expect(outcome).resolves.toEqual({ id: "a" });
    expect(aborted).toBe(false);
  });

  it("keepalive を指定すると、画面を閉じても送信が続くように fetch へ渡す", async () => {
    const calls = stubFetch(async () => jsonResponse(200, {}));
    await api("/api/x", { method: "POST", json: { a: 1 }, keepalive: true });
    expect(calls[0]?.init.keepalive).toBe(true);
    expect(calls[0]?.init.body).toBe('{"a":1}');
  });
});

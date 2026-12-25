import { describe, expect, it } from "vitest";
import { keepAlive } from "../../../../../src/worker/lib/http/keep-alive";

/** 実行文脈（waitUntil）だけを持つ、リクエストの文脈。 */
const contextWith = (waitUntil: (promise: Promise<unknown>) => void) => ({ executionCtx: { waitUntil } });

/** 実行文脈を渡さずに呼ばれたとき（Hono は、読もうとすると例外を投げる）。 */
const contextWithoutExecution = () => ({
  get executionCtx(): never {
    throw new Error("This context has no ExecutionContext");
  },
});

describe("keepAlive", () => {
  it("渡された処理を、実行文脈の waitUntil に預ける（接続が切れても最後まで走らせる）", async () => {
    const kept: Promise<unknown>[] = [];
    const work = Promise.resolve("done");

    keepAlive(
      contextWith((promise) => kept.push(promise)),
      work,
    );

    expect(kept).toHaveLength(1);
    await expect(kept[0]).resolves.toBe("done");
  });

  it("処理が失敗しても、預けた側では失敗にしない（失敗は、呼び出し側が await した先で扱う）", async () => {
    const kept: Promise<unknown>[] = [];
    const work = Promise.reject(new Error("失敗"));

    keepAlive(
      contextWith((promise) => kept.push(promise)),
      work,
    );

    await expect(kept[0]).resolves.toBeUndefined();
    await expect(work).rejects.toThrow("失敗");
  });

  it("実行文脈が無ければ、何もしない（例外にしない）", async () => {
    const work = Promise.resolve("done");
    expect(() => keepAlive(contextWithoutExecution(), work)).not.toThrow();
    await expect(work).resolves.toBe("done");
  });
});

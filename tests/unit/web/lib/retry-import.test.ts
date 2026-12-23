import { describe, expect, it } from "vitest";
import { retryImport } from "../../../../src/web/lib/retry-import";

const noWait = async () => undefined;

describe("画面の分割ファイルの読み込み", () => {
  it("読み込めたら、その結果を返す", async () => {
    await expect(retryImport(async () => "module", [10, 20], noWait)).resolves.toBe("module");
  });

  it("失敗しても、間隔をあけて読み込み直す", async () => {
    let calls = 0;
    const waits: number[] = [];
    const load = async () => {
      calls += 1;
      if (calls < 3) throw new Error("failed to fetch chunk");
      return "module";
    };
    await expect(retryImport(load, [10, 20], async (ms) => void waits.push(ms))).resolves.toBe("module");
    expect(calls).toBe(3);
    expect(waits).toEqual([10, 20]);
  });

  it("決めた回数やり直しても失敗するなら、最後の失敗を投げる", async () => {
    let calls = 0;
    const load = async () => {
      calls += 1;
      throw new Error(`failure ${calls}`);
    };
    await expect(retryImport(load, [10, 20], noWait)).rejects.toThrow("failure 3");
    expect(calls).toBe(3);
  });
});

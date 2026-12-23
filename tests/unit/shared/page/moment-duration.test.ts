import { describe, expect, it } from "vitest";
import { MOMENT_MAX_MS, MOMENT_MIN_MS, momentDurationMs } from "../../../../src/shared/page/moment-duration";

describe("ムービーの1枚あたりの表示時間", () => {
  it("言葉がなければ下限", () => {
    expect(momentDurationMs("")).toBe(MOMENT_MIN_MS);
  });

  it("言葉が長いほど長くなる", () => {
    expect(momentDurationMs("あ".repeat(20))).toBeGreaterThan(momentDurationMs("あ".repeat(10)));
  });

  it("とても長い言葉でも上限で頭打ち", () => {
    expect(momentDurationMs("あ".repeat(140))).toBe(MOMENT_MAX_MS);
    expect(momentDurationMs("あ".repeat(1000))).toBe(MOMENT_MAX_MS);
  });
});

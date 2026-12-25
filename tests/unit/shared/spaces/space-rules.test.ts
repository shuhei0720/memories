import { describe, expect, it } from "vitest";
import {
  INVITE_CODE_LENGTH,
  INVITE_CODE_PATTERN,
  INVITE_INPUT_MAX_LENGTH,
  SPACE_ID_LENGTH,
  SPACE_ID_PATTERN,
  SPACE_LIMITS,
} from "../../../../src/shared/spaces/space-rules";

describe("スペースのきまり", () => {
  it("上限の値（保存先の無料枠 10GB に収まるよう決めた値。変えるときは、根拠ごと見直す）", () => {
    expect(SPACE_LIMITS).toEqual({ spaces: 30, label: 30, mediaObjects: 150, mediaBytes: 262_144_000 });
    // 上限いっぱいの人が、上限の人数いても、無料枠に収まる
    expect(SPACE_LIMITS.spaces * SPACE_LIMITS.mediaBytes).toBeLessThanOrEqual(10 * 1024 ** 3);
  });

  it("スペースのIDは、英小文字と数字の16字", () => {
    expect(SPACE_ID_LENGTH).toBe(16);
    expect(SPACE_ID_PATTERN.test("abcdefghij012345")).toBe(true);
    expect(SPACE_ID_PATTERN.test("abcdefghij01234")).toBe(false);
    expect(SPACE_ID_PATTERN.test("abcdefghij0123456")).toBe(false);
    expect(SPACE_ID_PATTERN.test("ABCDEFGHIJ012345")).toBe(false);
    expect(SPACE_ID_PATTERN.test("abcdefghij01234/")).toBe(false);
    expect(SPACE_ID_PATTERN.test("abcdefghij012345\n")).toBe(false);
  });

  it("招待コードは、英小文字と数字の22字", () => {
    expect(INVITE_CODE_LENGTH).toBe(22);
    expect(INVITE_CODE_PATTERN.test("a".repeat(22))).toBe(true);
    expect(INVITE_CODE_PATTERN.test("a".repeat(21))).toBe(false);
    expect(INVITE_CODE_PATTERN.test("a".repeat(23))).toBe(false);
    expect(INVITE_CODE_PATTERN.test("A".repeat(22))).toBe(false);
  });

  it("招待コードとして受け取る長さの上限は、正しい招待コードより長い", () => {
    expect(INVITE_INPUT_MAX_LENGTH).toBe(200);
    expect(INVITE_INPUT_MAX_LENGTH).toBeGreaterThan(INVITE_CODE_LENGTH);
  });
});

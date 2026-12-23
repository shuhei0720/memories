import { describe, expect, it } from "vitest";
import { constantTimeEqual } from "../../../../../src/worker/lib/crypto/constant-time";

describe("constantTimeEqual", () => {
  it("同一の文字列は真", () => {
    expect(constantTimeEqual("abc123xyz", "abc123xyz")).toBe(true);
    expect(constantTimeEqual("", "")).toBe(true);
  });

  it("1バイトだけ違えば偽", () => {
    expect(constantTimeEqual("abc123xyz", "abc123xyy")).toBe(false);
    expect(constantTimeEqual("abc123xyz", "bbc123xyz")).toBe(false);
  });

  it("長さが違えば偽（前方一致していても）", () => {
    expect(constantTimeEqual("abc", "abcd")).toBe(false);
    expect(constantTimeEqual("abcd", "abc")).toBe(false);
    expect(constantTimeEqual("", "a")).toBe(false);
  });

  it("マルチバイト文字もバイト単位で比べる", () => {
    expect(constantTimeEqual("あい", "あい")).toBe(true);
    expect(constantTimeEqual("あい", "あう")).toBe(false);
  });
});

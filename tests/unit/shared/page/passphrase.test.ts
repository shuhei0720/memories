import { describe, expect, it } from "vitest";
import { normalizePassphrase } from "../../../../src/shared/page/passphrase";

describe("合言葉の正規化", () => {
  it("前後と途中の空白（全角空白を含む）を除く", () => {
    expect(normalizePassphrase("  56 78　")).toBe("5678");
    expect(normalizePassphrase("あい\tこと\nば")).toBe("あいことば");
  });

  it("全角の数字と英字を半角にそろえる", () => {
    expect(normalizePassphrase("５６７８")).toBe("5678");
    expect(normalizePassphrase("ＡＢｃ")).toBe("abc");
  });

  it("大文字と小文字を区別しない", () => {
    expect(normalizePassphrase("Hello")).toBe(normalizePassphrase("hELLO"));
  });

  it("空白だけの入力は空文字になる", () => {
    expect(normalizePassphrase(" 　\n")).toBe("");
    expect(normalizePassphrase("")).toBe("");
  });

  it("異なる合言葉は異なるまま", () => {
    expect(normalizePassphrase("5678")).not.toBe(normalizePassphrase("5679"));
  });
});

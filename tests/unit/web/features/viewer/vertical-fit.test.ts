import { describe, expect, it } from "vitest";
import { columnChars, verticalFit } from "../../../../../src/web/features/viewer/vertical-fit";

/** 大きい字なら1列に6字、中くらいの字なら10字まで入り、2列までなら縦書きにする、という決まりで確かめる。 */
const RULE = { large: 6, medium: 10, maxColumns: 2 };

describe("縦書きの組み方", () => {
  it("短い文は、大きい字の縦書きにする", () => {
    expect(verticalFit("はなこ", RULE)).toBe("large");
    expect(verticalFit("あ".repeat(12), RULE)).toBe("large");
  });

  it("大きい字で列が足りなくなる長さからは、中くらいの字にする", () => {
    expect(verticalFit("あ".repeat(13), RULE)).toBe("medium");
    expect(verticalFit("あ".repeat(20), RULE)).toBe("medium");
  });

  it("中くらいの字でも列が足りない長さは、横書きにする（列が増えすぎると読みにくく、紙からはみ出すため）", () => {
    expect(verticalFit("あ".repeat(21), RULE)).toBe("horizontal");
  });

  it("改行は、列を改めるものとして数える", () => {
    expect(verticalFit("あ\nい", RULE)).toBe("large");
    expect(verticalFit("あ\nい\nう", RULE)).toBe("horizontal");
    expect(verticalFit("あ".repeat(7) + "\n" + "い", RULE)).toBe("medium");
  });

  it("空の行も1列として数える", () => {
    expect(verticalFit("あ\n\nい", RULE)).toBe("horizontal");
  });

  it("絵文字や異体字のような、符号が2つ分の字も1字として数える", () => {
    expect(verticalFit("𠮷".repeat(12), RULE)).toBe("large");
    expect(verticalFit("𠮷".repeat(13), RULE)).toBe("medium");
  });

  it("空の文は、大きい字の縦書きとして扱う", () => {
    expect(verticalFit("", RULE)).toBe("large");
  });
});

describe("縦書きの1列の長さ（字数）", () => {
  it("短い文は、その字数ぶんだけの長さにする（まわりの余白を広げないため）", () => {
    expect(columnChars("はなこ", 6)).toBe(3);
  });

  it("1列に入る字数より長い文は、1列に入る字数で折り返す", () => {
    expect(columnChars("あ".repeat(6), 6)).toBe(6);
    expect(columnChars("あ".repeat(7), 6)).toBe(6);
  });

  it("改行があるときは、いちばん長い行で決める", () => {
    expect(columnChars("あい\nうえおか\nき", 6)).toBe(4);
  });

  it("符号が2つ分の字も1字として数える", () => {
    expect(columnChars("𠮷𠮷", 6)).toBe(2);
  });

  it("空の文でも、1字ぶんの長さは保つ", () => {
    expect(columnChars("", 6)).toBe(1);
  });
});

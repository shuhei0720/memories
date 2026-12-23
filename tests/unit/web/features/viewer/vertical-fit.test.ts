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

  it("改行で区切った文は、行の途中で折り返さずに済む大きさを優先する（区切ったとおりの列にするため）", () => {
    const rule = { large: 6, medium: 10, maxColumns: 3 };
    // 大きい字でも3列に収まるが、1行目が途中で折り返す。中くらいの字なら、区切ったとおりの2列になる
    expect(verticalFit("あ".repeat(7) + "\n" + "い".repeat(3), rule)).toBe("medium");
    // どちらの大きさでも折り返すなら、大きい字のままにする
    expect(verticalFit("あ".repeat(11) + "\n" + "い", rule)).toBe("large");
    // 改行のない文は、折り返しても大きい字にする
    expect(verticalFit("あ".repeat(7), rule)).toBe("large");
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

describe("縦書きの列の数え方（列の頭と末に置けない字）", () => {
  it("句読点が列の頭に来るときは、前の字ごと次の列へ送られるものとして数える", () => {
    // 6字ずつなら「あいうえおか／、きくけこ」と分けたいが、「、」は列の頭に置けないので3列になる
    expect(verticalFit("あいうえおか、きくけこさ", RULE)).toBe("medium");
    // 句読点が列の終わりに収まるなら、2列のまま
    expect(verticalFit("あいうえお、かきくけこ。", RULE)).toBe("large");
  });

  it("小さいかなと長音も、列の頭に置かない", () => {
    expect(verticalFit("あいうえおかっきくけこさ", RULE)).toBe("medium");
    expect(verticalFit("あいうえおかーきくけこさ", RULE)).toBe("medium");
  });

  it("開くかっこは、列の末に置かない", () => {
    // 6字ずつなら「あいうえお「／かきくけ」」と分けたいが、「「」は列の末に置けないので、次の列へ送る
    expect(verticalFit("あいうえお「かきくけ」", RULE)).toBe("large");
    expect(verticalFit("あいうえおか「きくけこ」", RULE)).toBe("large");
    // 送ったぶん2列目があふれ、3列になる
    expect(verticalFit("あいうえお「かきくけこ」", RULE)).toBe("medium");
  });
});

describe("縦書きの1列の長さ（字数）", () => {
  it("短い文は、その字数ぶんだけの長さにする（まわりの余白を広げないため）", () => {
    expect(columnChars("はなこ", 6)).toBe(3);
    expect(columnChars("あ".repeat(6), 6)).toBe(6);
  });

  it("2列以上になる文は、列の長さをそろえる（最後の列に1〜2字だけ残さないため）", () => {
    expect(columnChars("あ".repeat(7), 6)).toBe(4);
    expect(columnChars("あ".repeat(9), 8)).toBe(5);
    expect(columnChars("あ".repeat(12), 6)).toBe(6);
    expect(columnChars("あ".repeat(13), 6)).toBe(5);
  });

  it("列の長さをそろえても、列の数は増やさない", () => {
    // 8字ずつなら 2列＋1列。5字ずつにそろえると2行目が2列になり、列が増えてしまう
    expect(columnChars("あ".repeat(9) + "\n" + "い".repeat(8), 8)).toBe(8);
    expect(columnChars("あ".repeat(9) + "\n" + "い".repeat(5), 8)).toBe(5);
  });

  it("句読点が列の頭に来る長さは選ばない", () => {
    // 5字ずつだと「、」が2列目の頭に来て3列になる。6字ずつなら2列に収まる
    expect(columnChars("あいうえお、かきくけ", 8)).toBe(6);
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

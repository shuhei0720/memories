import { describe, expect, it } from "vitest";
import {
  followScroll,
  letterChars,
  letterLayout,
  letterPieces,
  letterWaits,
  readerIsAway,
  revealedByScroll,
  seenCount,
} from "../../../../../src/web/features/viewer/letter-pace";

const length = (text: string) => Array.from(text).length;

describe("手紙の段落を、順に出すまとまりに分ける", () => {
  it("短い段落は、ひとまとまりのまま出す", () => {
    expect(letterPieces("こんにちは。元気ですか。")).toEqual(["こんにちは。元気ですか。"]);
    expect(letterPieces("一行目です。\n二行目です。")).toEqual(["一行目です。\n二行目です。"]);
  });

  it("70字までは分けず、71字からは切れ目で分ける", () => {
    const first = "あ".repeat(34) + "。";
    expect(letterPieces(first + "い".repeat(34) + "。")).toHaveLength(1);
    expect(letterPieces(first + "い".repeat(35) + "。")).toEqual([first, "い".repeat(35) + "。"]);
  });

  it("短い行が続く段落は、4行までをひとまとまりにする（一度にたくさんの行が出ないように）", () => {
    expect(letterPieces("一行目\n二行目\n三行目\n四行目")).toEqual(["一行目\n二行目\n三行目\n四行目"]);
    expect(letterPieces("一行目\n二行目\n三行目\n四行目\n五行目\n六行目")).toEqual([
      "一行目\n二行目\n三行目\n四行目\n",
      "五行目\n六行目",
    ]);
  });

  it("長い段落は行の切れ目で分け、続く行は70字に収まるかぎり1つにまとめる", () => {
    const line = (mark: string) => mark.repeat(29) + "。";
    const paragraph = [line("あ"), line("い"), line("う"), line("え"), line("お")].join("\n");
    expect(letterPieces(paragraph)).toEqual([`${line("あ")}\n${line("い")}\n`, `${line("う")}\n${line("え")}\n`, line("お")]);
  });

  it("改行のない長い文面は、文の終わりで分ける。閉じかっこは前の文に付ける", () => {
    const pieces = letterPieces("あ".repeat(40) + "。" + "「" + "い".repeat(40) + "！」" + "う".repeat(40) + "？");
    expect(pieces).toEqual(["あ".repeat(40) + "。", "「" + "い".repeat(40) + "！」", "う".repeat(40) + "？"]);
  });

  it("句点のない長い文は、読点や空白の切れ目で分ける", () => {
    const text = "あ".repeat(40) + "、" + "い".repeat(40) + "、" + "う".repeat(10);
    expect(letterPieces(text)).toEqual(["あ".repeat(40) + "、", "い".repeat(40) + "、" + "う".repeat(10)]);
    expect(letterPieces("あ".repeat(40) + "　" + "い".repeat(40))).toEqual(["あ".repeat(40) + "　", "い".repeat(40)]);
  });

  it("字数で切るときも、絵文字の途中では切らない", () => {
    expect(letterPieces("あ".repeat(69) + "❤️またね")).toEqual(["あ".repeat(69) + "❤️", "またね"]);
    const family = "👨‍👩‍👧";
    const pieces = letterPieces("あ".repeat(69) + family + "またね");
    expect(pieces).toEqual(["あ".repeat(69) + family, "またね"]);
  });

  it("切れ目のない長い文は、70字ごとに切る（符号が2つ分の字の途中では切らない）", () => {
    expect(letterPieces("あ".repeat(200)).map(length)).toEqual([70, 70, 60]);
    const pieces = letterPieces("𠮷".repeat(100));
    expect(pieces.map(length)).toEqual([70, 30]);
    expect(pieces.join("")).toBe("𠮷".repeat(100));
  });

  it("分けたまとまりをつなぐと、元の段落と一字も変わらない", () => {
    const samples = [
      "",
      "。",
      "あ".repeat(71),
      "はじめに。\n\nつぎに、" + "長い文".repeat(40) + "。おわりに！？ 「かっこ。」のあと。\n",
      "one. two! three? " + "x".repeat(150),
    ];
    for (const sample of samples) expect(letterPieces(sample).join("")).toBe(sample);
  });
});

describe("手紙を、1字ずつに分ける", () => {
  it("1字ずつに分ける。空白と改行も1字", () => {
    expect(letterChars("あい う\nえ")).toEqual(["あ", "い", " ", "う", "\n", "え"]);
  });

  it("符号がいくつか集まってできた字（絵文字など）は、1字として扱う", () => {
    expect(letterChars("𠮷❤️👨‍👩‍👧が")).toEqual(["𠮷", "❤️", "👨‍👩‍👧", "が"]);
  });

  it("空の文面は、0字", () => {
    expect(letterChars("")).toEqual([]);
  });
});

describe("それぞれの字を出す前に待つ時間（ミリ秒）", () => {
  const waits = (...paragraphs: string[]) => letterWaits(paragraphs.map(letterChars));

  it("最初はすこし置いてから書きはじめ、あとは1字ずつ同じ間で出す。最後は「つぎへ」のぶん", () => {
    expect(waits("あいう")).toEqual([800, 100, 100, 1200]);
  });

  it("文の終わりのあとは、ひと呼吸おく", () => {
    expect(waits("あ。い")).toEqual([800, 100, 700, 1200]);
    expect(waits("あ！い")).toEqual([800, 100, 700, 1200]);
  });

  it("続けて打つ記号（「！？」や、句点のあとの閉じかっこ）は、間をあけずに出し、そのあとでひと呼吸おく", () => {
    expect(waits("あ！？い")).toEqual([800, 100, 100, 700, 1200]);
    expect(waits("「あ。」い")).toEqual([800, 100, 100, 100, 700, 1200]);
  });

  it("読点のあとは、すこしだけ間をおく", () => {
    expect(waits("あ、い")).toEqual([800, 100, 400, 1200]);
  });

  it("空白と改行は待たずに出し、改行のあとの字の前で間をおく", () => {
    expect(waits("あ い")).toEqual([800, 0, 100, 1200]);
    expect(waits("あ\nい")).toEqual([800, 0, 600, 1200]);
  });

  it("文の終わりで改行したときは、長いほうの間だけをおく（足し合わせない）", () => {
    expect(waits("あ。\nい")).toEqual([800, 100, 0, 700, 1200]);
    expect(waits("あ、\nい")).toEqual([800, 100, 0, 600, 1200]);
  });

  it("段落が変わるときは、いちばん長く間をおく", () => {
    expect(waits("あ。", "い")).toEqual([800, 100, 1100, 1200]);
  });

  it("文面が空でも、「つぎへ」のぶんは返す", () => {
    expect(letterWaits([])).toEqual([1200]);
  });
});

describe("手紙の文面を、段落・まとまり・字に並べる", () => {
  it("空行で段落に分け、字に通し番号を振る。署名は最後の段落として並べる", () => {
    const layout = letterLayout("あい\n\n\nうえお\n", "かき");
    expect(layout.chars).toBe(7);
    expect(layout.paragraphs).toEqual([
      { signature: false, start: 0, pieces: [{ start: 0, chars: ["あ", "い"] }] },
      { signature: false, start: 2, pieces: [{ start: 2, chars: ["う", "え", "お"] }] },
      { signature: true, start: 5, pieces: [{ start: 5, chars: ["か", "き"] }] },
    ]);
  });

  it("長い段落は、まとまりに分けて、続きの番号を振る", () => {
    const layout = letterLayout("あ".repeat(40) + "。" + "い".repeat(40) + "。", "");
    expect(layout.chars).toBe(82);
    expect(layout.paragraphs).toHaveLength(1);
    expect(layout.paragraphs[0]?.pieces.map((piece) => [piece.start, piece.chars.length])).toEqual([
      [0, 41],
      [41, 41],
    ]);
  });

  it("本文も署名も空なら、段落はない", () => {
    expect(letterLayout(" \n\n ", "")).toEqual({ paragraphs: [], chars: 0 });
  });

  it("空白だけの署名は、署名なしとして扱う", () => {
    const layout = letterLayout("あ", "　 ");
    expect(layout.chars).toBe(1);
    expect(layout.paragraphs.map((paragraph) => paragraph.signature)).toEqual([false]);
  });
});

describe("読む人が、上へ戻して読んでいるか", () => {
  /** 高さ600の画面で、いま上から100のところを見ている（画面の下端は700）。 */
  const view = { top: 100, height: 600 };

  it("最後に送ったまとまりが画面の下に外れていれば、上へ戻して読んでいる", () => {
    expect(readerIsAway(view, 701)).toBe(true);
    expect(readerIsAway(view, 700)).toBe(false);
    expect(readerIsAway(view, 300)).toBe(false);
  });
});

describe("現れたまとまりが画面の下に切れるときの送り先", () => {
  /** 高さ600の画面で、いま上から100のところを見ている。まとまりの下には余白50を残す、という条件で確かめる。 */
  const view = { top: 100, height: 600 };
  const MARGIN = 50;

  it("余白ごと画面の中に収まっていれば、送らない", () => {
    expect(followScroll(view, { top: 500, bottom: 650 }, MARGIN)).toBeNull();
  });

  it("下に切れるときは、下に余白を残して、下端が画面の下に来るところまで送る", () => {
    expect(followScroll(view, { top: 680, bottom: 800 }, MARGIN)).toBe(800 + MARGIN - 600);
    // 収まってはいるが余白が足りないときも、足りないぶんだけ送る
    expect(followScroll(view, { top: 600, bottom: 651 }, MARGIN)).toBe(101);
  });

  it("画面より背が高いときは、頭が上に切れないところまでしか送らない", () => {
    expect(followScroll(view, { top: 680, bottom: 1500 }, MARGIN)).toBe(680 - MARGIN);
  });

  it("上へ戻す向きには送らない", () => {
    expect(followScroll({ top: 400, height: 600 }, { top: 420, bottom: 1400 }, MARGIN)).toBeNull();
  });
});

describe("読む人が自分で下へ送ったときに、出しておく数", () => {
  /** 画面の下端は700。頭が下端より30以上、上に入ったものを出す、という条件で確かめる。 */
  const view = { top: 100, height: 600 };
  const PEEK = 30;
  const tops = [0, 200, 400, 669, 670, 900];
  const topOf = (at: number) => tops[at] ?? Infinity;

  it("頭が画面に入ったものまでを出す（下端にすこし覗いただけのものは出さない）", () => {
    expect(revealedByScroll(view, topOf, 1, tops.length, PEEK)).toBe(4);
  });

  it("すでに出ている数より減らさない", () => {
    expect(revealedByScroll({ top: 0, height: 100 }, topOf, 3, tops.length, PEEK)).toBe(3);
  });

  it("最後まで送れば、すべて出す", () => {
    expect(revealedByScroll({ top: 500, height: 600 }, topOf, 0, tops.length, PEEK)).toBe(6);
  });
});

describe("出ているもののうち、画面に入った（読める場所に来た）ところまでの数", () => {
  /** 画面の下端は700。 */
  const view = { top: 100, height: 600 };
  const at = (bottoms: number[]) => (index: number) => bottoms[index] ?? Infinity;

  it("下の端まで画面に入ったものを、はじめから順に数える（下端ちょうどは入っている）", () => {
    expect(seenCount(view, at([200, 400, 700]), 0, 3)).toBe(3);
    expect(seenCount(view, at([200, 400, 701]), 0, 3)).toBe(2);
  });

  it("下に切れているものがあれば、そこで止める（その先が画面に入っていても数えない）", () => {
    expect(seenCount(view, at([200, 900, 300]), 0, 3)).toBe(1);
  });

  it("画面より上へ送ったものは、入ったものとして数える", () => {
    expect(seenCount(view, at([20, 60]), 0, 2)).toBe(2);
  });

  it("まだ出ていないものは数えない", () => {
    expect(seenCount(view, at([200, 400, 600]), 0, 2)).toBe(2);
  });

  it("上へ戻して読んでいても、数は減らさない", () => {
    expect(seenCount({ top: 0, height: 100 }, at([200, 400, 600]), 2, 3)).toBe(2);
  });
});

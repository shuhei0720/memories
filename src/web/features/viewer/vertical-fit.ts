/** 大きく見せる文の組み方。large・medium は縦書き、horizontal は横書き。 */
export type VerticalFit = "large" | "medium" | "horizontal";

/** 1列に入る字数（字の大きさごと）と、縦書きにする列数の上限。 */
export type VerticalRule = { large: number; medium: number; maxColumns: number };

/**
 * 列の頭に置けない字（閉じる側の句読点・かっこ、小さいかな、長音、くり返しの記号）と、列の末に置けない字（開くかっこ）。
 * ブラウザは、これらが列の頭や末に来ないように、手前の字ごと次の列へ送る（CSS の line-break: strict と同じ決まり）。
 */
const NOT_AT_HEAD = new Set(
  Array.from("、。，．,.！？!?）)］｝」』】〉》〕…‥・：；:;ーぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶ々ゝゞヽヾ〜"),
);
const NOT_AT_TAIL = new Set(Array.from("（(［｛「『【〈《〔"));

/** 1行を、1列 perColumn 字で折り返したときの列数。 */
function lineColumns(chars: string[], perColumn: number): number {
  let count = 0;
  let start = 0;
  do {
    let end = Math.min(chars.length, start + perColumn);
    while (
      end < chars.length &&
      end > start + 1 &&
      (NOT_AT_HEAD.has(chars[end] ?? "") || NOT_AT_TAIL.has(chars[end - 1] ?? ""))
    ) {
      end -= 1;
    }
    count += 1;
    start = end;
  } while (start < chars.length);
  return count;
}

/** 文全体の列数。改行は列を改め、空の行も1列として数える。 */
function columns(text: string, perColumn: number): number {
  return text.split("\n").reduce((sum, line) => sum + lineColumns(Array.from(line), perColumn), 0);
}

/** 行の途中で折り返す行があるか。 */
function wraps(text: string, perColumn: number): boolean {
  return text.split("\n").some((line) => lineColumns(Array.from(line), perColumn) > 1);
}

/**
 * 文の長さから、縦書きの字の大きさを決める。列が上限に収まらない長さは横書きにする
 * （縦書きは1列に入る字数が少なく、列が増えすぎると読みにくく、紙からはみ出すため）。
 * 改行で区切った文は、行の途中で折り返さずに済む大きさを優先する（書いた人が区切ったとおりの列にするため）。
 */
export function verticalFit(text: string, rule: VerticalRule): VerticalFit {
  const sizes = [
    { fit: "large", perColumn: rule.large },
    { fit: "medium", perColumn: rule.medium },
  ] as const;
  const fitting = sizes.filter((size) => columns(text, size.perColumn) <= rule.maxColumns);
  const asWritten = text.includes("\n") ? fitting.find((size) => !wraps(text, size.perColumn)) : undefined;
  return (asWritten ?? fitting[0])?.fit ?? "horizontal";
}

/**
 * 縦書きの1列の長さ（字数）。列の数を増やさない範囲で、いちばん短い長さにする。
 * こうすると列の長さがそろい、最後の列に1〜2字だけ残ることがない（9字を8字ずつで折ると「8字と1字」になるが、5字と4字にする）。
 * 列の長さを字数から確定させるためにも使う（中身の大きさに任せると、ブラウザによって列の折り返しが変わるため）。
 */
export function columnChars(text: string, perColumn: number): number {
  const target = columns(text, perColumn);
  for (let chars = 1; chars < perColumn; chars += 1) {
    if (columns(text, chars) <= target) return chars;
  }
  return perColumn;
}

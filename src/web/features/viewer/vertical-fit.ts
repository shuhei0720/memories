/** 大きく見せる文の組み方。large・medium は縦書き、horizontal は横書き。 */
export type VerticalFit = "large" | "medium" | "horizontal";

/** 1列に入る字数（字の大きさごと）と、縦書きにする列数の上限。 */
export type VerticalRule = { large: number; medium: number; maxColumns: number };

function columns(text: string, perColumn: number): number {
  return text
    .split("\n")
    .reduce((sum, line) => sum + Math.max(1, Math.ceil(Array.from(line).length / perColumn)), 0);
}

/**
 * 文の長さから、縦書きの字の大きさを決める。列が上限に収まらない長さは横書きにする
 * （縦書きは1列に入る字数が少なく、列が増えすぎると読みにくく、紙からはみ出すため）。
 */
export function verticalFit(text: string, rule: VerticalRule): VerticalFit {
  if (columns(text, rule.large) <= rule.maxColumns) return "large";
  if (columns(text, rule.medium) <= rule.maxColumns) return "medium";
  return "horizontal";
}

/**
 * 縦書きの1列の長さ（字数）。いちばん長い行の字数を、1列に入る字数で頭打ちにする。
 * 列の長さを字数から確定させるために使う（中身の大きさに任せると、ブラウザによって列の折り返しが変わるため）。
 */
export function columnChars(text: string, perColumn: number): number {
  const longest = Math.max(...text.split("\n").map((line) => Array.from(line).length));
  return Math.max(1, Math.min(perColumn, longest));
}

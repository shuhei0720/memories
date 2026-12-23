/**
 * 字を出す前に待つ時間（ミリ秒）。手で書いているように、1字ずつ同じ間で出し、区切りでひと呼吸おく。
 * first は場面が切り替わるフェードが落ち着くまで、next は書き終えてから「つぎへ」を出すまで。
 */
const PACE = { first: 800, char: 100, comma: 300, sentence: 600, line: 500, paragraph: 1000, next: 1200 };
/**
 * ひとまとまりにする字数と行数の上限。これを超える段落は、行や文の切れ目でまとまりに分ける
 * （画面の描き直しを、いま書いているまとまりだけで済ませるため）。
 */
const PIECE_CHARS = 70;
const PIECE_LINES = 4;

const count = (text: string) => Array.from(text).length;
/** 改行で区切られた行の数（末尾の改行は、行を増やさない）。 */
const lines = (text: string) => text.split("\n").length - (text.endsWith("\n") ? 1 : 0);
const fits = (text: string) => count(text) <= PIECE_CHARS && lines(text) <= PIECE_LINES;

/** 文の終わり（句点や感嘆符。続く閉じかっこと改行までを前の文に含める）で分ける。 */
const SENTENCES = /[^。！？!?]*[。！？!?]+[」』）)]*\n?|[^。！？!?]+/g;
/** 文の中の切れ目（読点や空白。切れ目までを前に含める）で分ける。 */
const CLAUSES = /[^、，,\s]*[、，,\s]+|[^、，,\s]+/g;

/** 見た目の1字ごとに分ける（絵文字のように、いくつかの符号でできた字を途中で切らないため）。 */
export function letterChars(text: string): string[] {
  if (typeof Intl.Segmenter !== "function") return Array.from(text);
  return Array.from(new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text), (part) => part.segment);
}

/** 切れ目のない長すぎる文を、決まった字数ごとに切る。 */
function chunks(text: string): string[] {
  const chars = letterChars(text);
  const result: string[] = [];
  for (let start = 0; start < chars.length; start += PIECE_CHARS) {
    result.push(chars.slice(start, start + PIECE_CHARS).join(""));
  }
  return result;
}

/**
 * 段落を、まとまりに分ける。つなぐと元の段落に戻る。
 * 短い段落はそのまま。長い段落は行の切れ目、長い行は文の終わり、長い文は読点や空白、それでも長ければ字数で分け、
 * 隣どうしは上限（字数と行数）に収まるかぎり1つにまとめる。
 */
export function letterPieces(paragraph: string): string[] {
  if (fits(paragraph)) return [paragraph];
  const units = (paragraph.match(/[^\n]*\n|[^\n]+/g) ?? [])
    .flatMap((line) => (count(line) <= PIECE_CHARS ? [line] : (line.match(SENTENCES) ?? [line])))
    .flatMap((sentence) => (count(sentence) <= PIECE_CHARS ? [sentence] : (sentence.match(CLAUSES) ?? [sentence])))
    .flatMap((clause) => (count(clause) <= PIECE_CHARS ? [clause] : chunks(clause)));

  const pieces: string[] = [];
  for (const unit of units) {
    const last = pieces[pieces.length - 1];
    if (last !== undefined && fits(last + unit)) pieces[pieces.length - 1] = last + unit;
    else pieces.push(unit);
  }
  return pieces;
}

const SENTENCE_ENDS = new Set(["。", "．", "！", "？", "!", "?", "…", "‥"]);
const COMMAS = new Set(["、", "，", ","]);
const CLOSERS = new Set(["」", "』", "）", ")", "】", "〉", "》", "”", "’"]);
const isSpace = (char: string) => /^\s+$/.test(char);

/** 段落の2字目からの、その字を出す前に待つ時間。直前の区切り（文の終わり・読点・改行）に応じて、間をおく。 */
function waitBefore(chars: string[], at: number): number {
  const current = chars[at] ?? "";
  // 空白と改行は待たずに出す（間は、そのあとの字の前におく）
  if (isSpace(current)) return 0;

  let before = at - 1;
  let newline = false;
  while (before >= 0 && isSpace(chars[before] ?? "")) {
    if ((chars[before] ?? "").includes("\n")) newline = true;
    before -= 1;
  }
  // 続けて打つ記号（「！？」や、句点のあとの閉じかっこ）は、間をあけない
  const mark = SENTENCE_ENDS.has(current) || COMMAS.has(current) || CLOSERS.has(current);
  if (mark && before === at - 1) return PACE.char;

  while (before >= 0 && CLOSERS.has(chars[before] ?? "")) before -= 1;
  const last = chars[before] ?? "";
  const pause = SENTENCE_ENDS.has(last) ? PACE.sentence : COMMAS.has(last) ? PACE.comma : 0;
  return PACE.char + Math.max(pause, newline ? PACE.line : 0);
}

/**
 * それぞれの字を出す前に待つ時間（ミリ秒）。paragraphs は、段落ごとの字の並び（署名も段落として渡す）。
 * 返す数は字の数より1つ多く、最後は「つぎへ」を出す前に待つ時間。
 */
export function letterWaits(paragraphs: string[][]): number[] {
  const waits: number[] = [];
  for (const chars of paragraphs) {
    chars.forEach((_char, at) => {
      if (at > 0) waits.push(waitBefore(chars, at));
      else waits.push(waits.length === 0 ? PACE.first : PACE.char + PACE.paragraph);
    });
  }
  waits.push(PACE.next);
  return waits;
}

/** ひとまとまりの字と、その最初の字の通し番号。 */
export type LetterPiece = { chars: string[]; start: number };
/** 段落（署名も、最後の段落として並べる）。start は、最初の字の通し番号。 */
export type LetterParagraph = { pieces: LetterPiece[]; start: number; signature: boolean };

/** 手紙の文面を、段落 → まとまり → 字に並べ、字に通し番号を振る。段落は空行で分ける。 */
export function letterLayout(body: string, signature: string): { paragraphs: LetterParagraph[]; chars: number } {
  const texts = body
    .split(/\n{2,}/)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph.length > 0);
  const paragraphs: LetterParagraph[] = [];
  let next = 0;
  const add = (text: string, isSignature: boolean) => {
    const pieces: LetterPiece[] = [];
    const start = next;
    for (const piece of letterPieces(text)) {
      const chars = letterChars(piece);
      pieces.push({ chars, start: next });
      next += chars.length;
    }
    paragraphs.push({ pieces, start, signature: isSignature });
  };
  for (const text of texts) add(text, false);
  if (signature.trim().length > 0) add(signature, true);
  return { paragraphs, chars: next };
}

/** 画面に見えている範囲。位置はすべて、送る枠の中身の上端から測った値。 */
type View = { top: number; height: number };

/**
 * 出ているもの（shown 個）のうち、下の端まで画面に入った（読める場所に来た）ところまでの数を、はじめから順に数える。
 * 下に切れているものがあれば、そこで止める。一度数えたものは、上へ戻して読んでいても減らさない。
 */
export function seenCount(view: View, bottomOf: (at: number) => number, seen: number, shown: number): number {
  const viewBottom = view.top + view.height;
  let next = seen;
  while (next < shown && bottomOf(next) <= viewBottom) next += 1;
  return next;
}

/**
 * 読む人が、上へ戻して読んでいるか。最後に画面に入ったものが画面の下に外れていれば、そうみなす
 * （そのあいだは自動で送らず、読んでいる場所を動かさない）。
 */
export function readerIsAway(view: View, lastSeenBottom: number): boolean {
  return lastSeenBottom > view.top + view.height;
}

/**
 * 現れたところが画面の下に切れるとき、どこまで送るかを決める（送らなくてよければ null）。
 * item は、まだ画面に入っていないところ（頭から、いちばん新しいものの下の端まで）。
 * 下に余白を残す（続きがあることが分かるように）。画面より背が高いときは、頭が上に切れないところで止める。
 */
export function followScroll(view: View, item: { top: number; bottom: number }, margin: number): number | null {
  const toShowBottom = item.bottom + margin - view.height;
  const toKeepTop = item.top - margin;
  const top = Math.min(toShowBottom, toKeepTop);
  return top > view.top ? top : null;
}

/**
 * 読む人が自分で下へ送ったときに、出しておく数を返す（全部で total 個）。頭が画面に入ったものまでを、待たずに出す
 * （先を読みたい人を待たせないため）。下端に peek より浅く覗いただけのものは出さない。
 */
export function revealedByScroll(
  view: View,
  topOf: (at: number) => number,
  shown: number,
  total: number,
  peek: number,
): number {
  const limit = view.top + view.height - peek;
  let next = shown;
  while (next < total && topOf(next) < limit) next += 1;
  return next;
}

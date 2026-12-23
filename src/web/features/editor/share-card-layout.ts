import { encode } from "uqr";

/** カードの画像の大きさ（px）。写真のL判（89×127mm）を、印刷に足りる細かさ（300dpi）にした寸法。 */
export const CARD_SIZE = { width: 1051, height: 1500 } as const;

/** カードの上で、QRコードに使う枠の一辺（px）。 */
export const CARD_QR_BOX = 600;

/** QRコードのまわりに空ける、白いふちのますの数（読み取りの規格が求める幅）。 */
const QUIET_ZONE = 4;

/**
 * カードに載せるQRコードのます目（true が黒）。まわりの白いふちを含む。
 * 印刷の光沢や小さな汚れがあっても読み取れるように、誤り訂正を強めにする。
 */
export function cardQr(url: string): { size: number; dark: boolean[][] } {
  const { data, size } = encode(url, { ecc: "Q", border: QUIET_ZONE });
  return { size, dark: data };
}

/**
 * QRコードを、一辺 box の枠の中に置く。1ますを整数のピクセルにして（ますの境目をにじませない）、中央に寄せる。
 * 返すのは、1ますの大きさ・QRコードの一辺・枠の端からの位置。
 */
export function placeQr(size: number, box: number): { cell: number; side: number; offset: number } {
  const cell = Math.max(1, Math.floor(box / size));
  const side = cell * size;
  return { cell, side, offset: Math.floor((box - side) / 2) };
}

/**
 * 1行の字の大きさを決める。size で描いた幅が width のとき、max に収まればそのまま、はみ出すなら収まる大きさまで小さくする。
 * 字の幅も字の間も字の大きさに比例するので、はみ出す分だけ同じ割合で小さくすればよい。
 */
export function fitFontSize(size: number, width: number, max: number): number {
  return width <= max ? size : Math.max(1, Math.floor((size * max) / width));
}

const chunk = (text: string, perLine: number): string[] => {
  const chars = Array.from(text);
  const lines: string[] = [];
  for (let start = 0; start < chars.length; start += perLine) lines.push(chars.slice(start, start + perLine).join(""));
  return lines;
};

/**
 * カードに添えるURLの文字を、1行 perLine 字までの行に分ける。
 * 先頭の https:// は省く（なくても開ける）。収まらなければ、サーバーの名前のあとで行を分け、それでも長い行は字数で折り返す。
 */
export function cardUrlLines(url: string, perLine: number): string[] {
  const display = url.startsWith("https://") ? url.slice("https://".length) : url;
  if (Array.from(display).length <= perLine) return [display];
  const scheme = display.indexOf("://");
  const slash = display.indexOf("/", scheme < 0 ? 0 : scheme + 3);
  const parts = slash < 0 ? [display] : [display.slice(0, slash), display.slice(slash)];
  return parts.flatMap((part) => chunk(part, perLine));
}

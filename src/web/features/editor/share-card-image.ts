import { CARD_QR_BOX, CARD_SIZE, cardQr, cardUrlLines, fitFontSize, placeQr } from "./share-card-layout";

/** カードに載せるもの。url は相手に渡すURL、note は添える一言。 */
export type ShareCardInput = { url: string; recipient: string; sender: string; note: string };

/**
 * カードの上の配置（px）。写真として印刷すると端がすこし切れるので、机の色の余白で囲み、中身は紙の内側に置く。
 * 上から、宛名・朱の印・QRコード・添える一言・URL・差出人。
 */
const LAYOUT = {
  sheetInset: 70,
  textWidth: 720,
  recipient: { baseline: 300, size: 78, spacing: 0.16 },
  mark: { top: 356, size: 14 },
  qr: { top: 430, box: CARD_QR_BOX },
  note: { baseline: 1128, size: 38, spacing: 0.14 },
  url: { baseline: 1196, size: 22, lineHeight: 34, perLine: 58, maxWidth: 780 },
  sender: { baseline: 1368, size: 34, spacing: 0.14 },
  /** 宛名がないときに、全体を上へ寄せる量。 */
  liftWithoutRecipient: 90,
} as const;

const MONOSPACE = "ui-monospace, SFMono-Regular, Menlo, monospace";

/** 書体の読み込みを待つ長さ（ms）。これを過ぎたら、端末の明朝体で描く。 */
const FONT_WAIT = 4000;

/** 見た目の1字ごとに分ける（字の間をあけて描くときに、絵文字を途中で切らないため）。 */
function letters(text: string): string[] {
  if (typeof Intl.Segmenter !== "function") return Array.from(text);
  return Array.from(new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text), (part) => part.segment);
}

type Line = { baseline: number; size: number; spacing: number };

/** 字の間をあけた1行を、中央ぞろえで描く。幅に収まらなければ、収まる大きさまで字を小さくする。 */
function drawLine(
  context: CanvasRenderingContext2D,
  text: string,
  line: Line,
  font: (size: number) => string,
  center: number,
  lift: number,
): void {
  const chars = letters(text);
  if (chars.length === 0) return;
  const measure = (size: number) => {
    context.font = font(size);
    const gap = size * line.spacing;
    const widths = chars.map((char) => context.measureText(char).width);
    return { gap, widths, total: widths.reduce((sum, width) => sum + width, 0) + gap * (chars.length - 1) };
  };
  const full = measure(line.size);
  const size = fitFontSize(line.size, full.total, LAYOUT.textWidth);
  const fitted = size === line.size ? full : measure(size);
  let x = center - fitted.total / 2;
  chars.forEach((char, index) => {
    context.fillText(char, x, line.baseline - lift);
    x += (fitted.widths[index] ?? 0) + fitted.gap;
  });
}

/**
 * 相手に渡すカードの画像（PNG）を作る。ブラウザの中だけで描き、URLを外部に送らない。
 * 色と書体は、画面と同じデザイントークンから取る。
 */
export async function renderShareCard(input: ShareCardInput): Promise<Blob> {
  const style = getComputedStyle(document.documentElement);
  const token = (name: string) => style.getPropertyValue(name).trim();
  const mincho = (weight: number) => (size: number) => `${weight} ${size}px ${token("--font-mincho")}`;

  const recipient = input.recipient.trim() ? `${input.recipient.trim()}へ` : "";
  const sender = input.sender.trim() ? `${input.sender.trim()}より` : "";
  const note = input.note.trim();

  // 使う字の書体を先に読み込む。読み込めなくても・時間がかかっても、端末の明朝体で描いて続ける（カードを作れないほうが困る）
  const fonts = Promise.allSettled([
    document.fonts.load(mincho(600)(LAYOUT.recipient.size), recipient),
    document.fonts.load(mincho(400)(LAYOUT.note.size), note + sender),
  ]);
  await Promise.race([fonts, new Promise((resolve) => setTimeout(resolve, FONT_WAIT))]);

  const canvas = document.createElement("canvas");
  canvas.width = CARD_SIZE.width;
  canvas.height = CARD_SIZE.height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("カードを描く場所を用意できない");

  const center = CARD_SIZE.width / 2;
  const lift = recipient ? 0 : LAYOUT.liftWithoutRecipient;

  // 机と、その上の紙
  context.fillStyle = token("--desk");
  context.fillRect(0, 0, CARD_SIZE.width, CARD_SIZE.height);
  const inset = LAYOUT.sheetInset;
  context.fillStyle = token("--sheet");
  context.fillRect(inset, inset, CARD_SIZE.width - inset * 2, CARD_SIZE.height - inset * 2);
  context.strokeStyle = token("--rule");
  context.lineWidth = 2;
  context.strokeRect(inset, inset, CARD_SIZE.width - inset * 2, CARD_SIZE.height - inset * 2);

  context.textBaseline = "alphabetic";
  context.textAlign = "left";
  context.fillStyle = token("--ink");
  if (recipient) {
    drawLine(context, recipient, LAYOUT.recipient, mincho(600), center, lift);
    context.fillStyle = token("--stamp");
    context.fillRect(center - LAYOUT.mark.size / 2, LAYOUT.mark.top, LAYOUT.mark.size, LAYOUT.mark.size);
    context.fillStyle = token("--ink");
  }

  // QRコード。ますの境目がにじむと読み取れなくなるので、位置も大きさも整数のピクセルにそろえて描く
  const qr = cardQr(input.url);
  const placed = placeQr(qr.size, LAYOUT.qr.box);
  const left = Math.round(center - LAYOUT.qr.box / 2) + placed.offset;
  const top = LAYOUT.qr.top - lift + placed.offset;
  qr.dark.forEach((row, y) => {
    row.forEach((dark, x) => {
      if (dark) context.fillRect(left + x * placed.cell, top + y * placed.cell, placed.cell, placed.cell);
    });
  });

  drawLine(context, note, LAYOUT.note, mincho(400), center, lift);
  drawLine(context, sender, LAYOUT.sender, mincho(400), center, lift);

  context.fillStyle = token("--ink-soft");
  context.font = `${LAYOUT.url.size}px ${MONOSPACE}`;
  context.textAlign = "center";
  cardUrlLines(input.url, LAYOUT.url.perLine).forEach((text, index) => {
    // 端末によって等幅の書体の幅が違うので、はみ出すときは幅を詰めて描く
    context.fillText(text, center, LAYOUT.url.baseline - lift + index * LAYOUT.url.lineHeight, LAYOUT.url.maxWidth);
  });

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  // 描画に使ったメモリを早めに手放す（iOS は canvas の合計メモリに上限がある。一言を変えて何度も作り直しても、たまらないように）
  canvas.width = 0;
  canvas.height = 0;
  if (!blob) throw new Error("カードを画像にできない");
  return blob;
}

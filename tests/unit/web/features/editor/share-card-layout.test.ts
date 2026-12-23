import jsQR from "jsqr";
import { describe, expect, it } from "vitest";
import {
  CARD_QR_BOX,
  cardQr,
  cardUrlLines,
  fitFontSize,
  placeQr,
} from "../../../../../src/web/features/editor/share-card-layout";

const SAMPLE_URL = "https://special-page.example.test/s/abcdefghijklmnopqrstuvwx";

/** QRコードのます目を、1ますを scale ピクセルにした白黒の画像にする。 */
function rasterize(dark: boolean[][], scale: number): { data: Uint8ClampedArray; side: number } {
  const side = dark.length * scale;
  const data = new Uint8ClampedArray(side * side * 4);
  for (let y = 0; y < side; y += 1) {
    for (let x = 0; x < side; x += 1) {
      const value = dark[Math.floor(y / scale)]?.[Math.floor(x / scale)] ? 0 : 255;
      data.set([value, value, value, 255], (y * side + x) * 4);
    }
  }
  return { data, side };
}

describe("カードに載せるQRコード", () => {
  it("読み取ると、元のURLになる", () => {
    const qr = cardQr(SAMPLE_URL);
    const image = rasterize(qr.dark, 4);
    expect(jsQR(image.data, image.side, image.side)?.data).toBe(SAMPLE_URL);
  });

  it("ます目は正方形で、まわりに4ますの余白（読み取りに必要な白いふち）がある", () => {
    const qr = cardQr(SAMPLE_URL);
    expect(qr.dark).toHaveLength(qr.size);
    for (const row of qr.dark) expect(row).toHaveLength(qr.size);
    const edge = [0, 1, 2, 3, qr.size - 4, qr.size - 3, qr.size - 2, qr.size - 1];
    for (const at of edge) {
      expect(qr.dark[at]?.some(Boolean)).toBe(false);
      expect(qr.dark.some((row) => row[at])).toBe(false);
    }
    // 余白のすぐ内側には、位置合わせの印の黒いますがある
    expect(qr.dark[4]?.[4]).toBe(true);
  });
});

describe("QRコードを枠の中に置く", () => {
  it("1ますは整数のピクセルにして（にじませない）、枠の中央に置く", () => {
    expect(placeQr(49, 620)).toEqual({ cell: 12, side: 588, offset: 16 });
    expect(placeQr(31, 620)).toEqual({ cell: 20, side: 620, offset: 0 });
  });

  it("枠が1ピクセル足りなければ、1ますを1ピクセル小さくする", () => {
    expect(placeQr(31, 619)).toEqual({ cell: 19, side: 589, offset: 15 });
  });

  it("カードの枠では、長めのURL（74字）でも、1ますが12ピクセル（L判に印刷して約1mm）になる", () => {
    const url = `https://${"a".repeat(41)}/s/${"b".repeat(22)}`;
    expect(url).toHaveLength(74);
    expect(CARD_QR_BOX).toBe(600);
    expect(placeQr(cardQr(url).size, CARD_QR_BOX)).toEqual({ cell: 12, side: 588, offset: 6 });
  });

  it("ますの数が枠より多くても、1ますは1ピクセルより小さくしない", () => {
    expect(placeQr(700, 620)).toEqual({ cell: 1, side: 700, offset: -40 });
  });
});

describe("1行の字の大きさ", () => {
  it("幅に収まれば、そのままの大きさ（ちょうどの幅も収まる）", () => {
    expect(fitFontSize(78, 300, 720)).toBe(78);
    expect(fitFontSize(78, 720, 720)).toBe(78);
  });

  it("幅をすこしでも超えたら、収まる大きさまで小さくする（端数は切り捨てる）", () => {
    expect(fitFontSize(78, 721, 720)).toBe(77);
    expect(fitFontSize(78, 1440, 720)).toBe(39);
    expect(fitFontSize(34, 1000, 720)).toBe(24);
  });

  it("どれだけ長くても、1ピクセルより小さくしない", () => {
    expect(fitFontSize(78, 720 * 100, 720)).toBe(1);
  });
});

describe("カードに添えるURLの文字", () => {
  it("先頭の https:// は省く。1行に収まれば、そのまま1行", () => {
    expect(cardUrlLines("https://example.test/s/abc", 40)).toEqual(["example.test/s/abc"]);
    expect(cardUrlLines("https://example.test/s/abc", 18)).toEqual(["example.test/s/abc"]);
  });

  it("1行に収まらなければ、サーバーの名前のあとで行を分ける", () => {
    expect(cardUrlLines("https://example.test/s/abc", 17)).toEqual(["example.test", "/s/abc"]);
  });

  it("分けても収まらない行は、字数で折り返す", () => {
    expect(cardUrlLines("https://example.test/s/abcdefghij", 8)).toEqual(["example.", "test", "/s/abcde", "fghij"]);
  });

  it("http:// で始まるURLは、そのまま載せる（省くと、開いたときに別の場所になるため）", () => {
    expect(cardUrlLines("http://localhost:8787/s/abc", 40)).toEqual(["http://localhost:8787/s/abc"]);
  });
});

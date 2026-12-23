import { crc32, deflateSync } from "node:zlib";

/** テスト用の合成メディア。実在の写真・音源は使わない（docs/rules/testing.md）。 */

function chunk(type: string, data: Buffer): Buffer {
  const head = Buffer.alloc(4);
  head.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const tail = Buffer.alloc(4);
  tail.writeUInt32BE(crc32(body));
  return Buffer.concat([head, body, tail]);
}

/** 文字列1つ（ImageDescription）だけを持つ、最小の Exif（TIFF）データを作る。 */
function exifWithDescription(text: string): Buffer {
  const value = Buffer.from(`${text}\0`, "latin1");
  const head = Buffer.alloc(8 + 2 + 12 + 4);
  head.write("MM\0*", 0, "latin1"); // ビッグエンディアンの TIFF
  head.writeUInt32BE(8, 4); // 最初の IFD の位置
  head.writeUInt16BE(1, 8); // 項目は1つ
  head.writeUInt16BE(0x010e, 10); // ImageDescription
  head.writeUInt16BE(2, 12); // ASCII
  head.writeUInt32BE(value.length, 14);
  head.writeUInt32BE(head.length, 18); // 値の位置（IFD の直後）
  head.writeUInt32BE(0, 22); // 次の IFD なし
  return Buffer.concat([head, value]);
}

/**
 * 単色のPNG画像を作る。text を渡すと、画像の付帯情報としてその文字列を埋め込む
 * （Exif の eXIf チャンクと、tEXt チャンクの両方。撮影場所などの付帯情報が保存物に残らないことを確かめるための目印）。
 */
export function createPng(width: number, height: number, rgb: [number, number, number], text?: string): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.writeUInt8(8, 8); // 色深度
  header.writeUInt8(2, 9); // RGB
  const row = Buffer.alloc(1 + width * 3);
  for (let x = 0; x < width; x++) row.set(rgb, 1 + x * 3);
  const pixels = Buffer.concat(Array.from({ length: height }, () => row));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    ...(text ? [chunk("eXIf", exifWithDescription(text)), chunk("tEXt", Buffer.from(`Comment\0${text}`, "latin1"))] : []),
    chunk("IDAT", deflateSync(pixels)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** 無音のWAV音源を作る。 */
export function createWav(seconds: number): Buffer {
  const sampleRate = 8000;
  const samples = Math.round(sampleRate * seconds);
  const header = Buffer.alloc(44);
  header.write("RIFF", 0, "latin1");
  header.writeUInt32LE(36 + samples, 4);
  header.write("WAVEfmt ", 8, "latin1");
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // モノラル
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate, 28);
  header.writeUInt16LE(1, 32);
  header.writeUInt16LE(8, 34); // 8bit
  header.write("data", 36, "latin1");
  header.writeUInt32LE(samples, 40);
  return Buffer.concat([header, Buffer.alloc(samples, 0x80)]);
}

/** JPEGのバイト列から画像の寸法を読む（SOF マーカー）。読めなければ null。 */
export function readJpegSize(bytes: Uint8Array): { width: number; height: number } | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 4 || view.getUint16(0) !== 0xffd8) return null;
  let offset = 2;
  while (offset + 9 < bytes.length) {
    if (view.getUint8(offset) !== 0xff) return null;
    const marker = view.getUint8(offset + 1);
    const length = view.getUint16(offset + 2);
    const isFrameHeader = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isFrameHeader) return { height: view.getUint16(offset + 5), width: view.getUint16(offset + 7) };
    offset += 2 + length;
  }
  return null;
}

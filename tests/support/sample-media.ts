/** テスト用の合成メディア（docs/rules/testing.md）。中身は決まった並びのバイト列で、実在の写真・音源ではない。 */

function patternedBytes(size: number, head: number[]): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(size);
  for (let index = 0; index < size; index += 1) bytes[index] = head[index] ?? (index * 31 + 7) % 256;
  return bytes;
}

/** 先頭が JPEG のマーカーで始まる合成バイト列。 */
export function sampleJpegBytes(size = 256): Uint8Array<ArrayBuffer> {
  return patternedBytes(size, [0xff, 0xd8, 0xff, 0xe0]);
}

/** 先頭が MP3（ID3）のマーカーで始まる合成バイト列。 */
export function sampleAudioBytes(size = 512): Uint8Array<ArrayBuffer> {
  return patternedBytes(size, [0x49, 0x44, 0x33, 0x04]);
}

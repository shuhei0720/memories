/**
 * 秘密値の比較。一致する位置の数で処理時間が変わらないように、最後まで比べてから結果を返す。
 * 長さが違う場合はすぐ偽を返す（長さは秘密として扱わない）。
 */
export function constantTimeEqual(a: string, b: string): boolean {
  const encoder = new TextEncoder();
  const left = encoder.encode(a);
  const right = encoder.encode(b);
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) {
    difference |= (left[index] ?? 0) ^ (right[index] ?? 0);
  }
  return difference === 0;
}

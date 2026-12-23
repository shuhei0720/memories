/**
 * 合言葉の正規化。入力時の表記ゆれ（全角/半角・大文字/小文字・空白）を区別しないための変換。
 * 設定時と照合時の両方で必ずこの関数を通す。
 */
export function normalizePassphrase(input: string): string {
  // NFKC で全角英数字・全角空白を半角にそろえてから、空白をすべて除く
  return input.normalize("NFKC").replace(/\s+/gu, "").toLowerCase();
}

/** バイト列と base64url（パディングなし）文字列の相互変換。 */

export function encodeBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

/** 形式が不正なら null を返す（例外にしない）。 */
export function decodeBase64Url(text: string): Uint8Array | null {
  // 4文字ごとの余りが1になる長さは base64 として存在しない
  if (!/^[A-Za-z0-9_-]*$/.test(text) || text.length % 4 === 1) return null;
  const binary = atob(text.replaceAll("-", "+").replaceAll("_", "/"));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

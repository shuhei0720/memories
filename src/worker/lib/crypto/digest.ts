/** SHA-256 を16進文字列で返す。文字列は UTF-8 として扱う。 */
export async function sha256Hex(input: string | Uint8Array): Promise<string> {
  // コピーして渡す（共有バッファの上のビューを WebCrypto に渡さないため）
  const bytes = typeof input === "string" ? new TextEncoder().encode(input) : new Uint8Array(input);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

import { ID_PATTERN } from "../../shared/page/page-content";

const ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";
const ID_LENGTH = 20;

/** ページ内の要素（写真の並びの1件など）に付ける乱数ID。形式は shared の ID_PATTERN に合わせる。 */
export function randomId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(ID_LENGTH));
  const id = Array.from(bytes, (byte) => ALPHABET[byte % ALPHABET.length]).join("");
  if (!ID_PATTERN.test(id)) throw new Error("生成したIDが形式に合わない");
  return id;
}

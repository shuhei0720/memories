import { encodeBase64Url } from "../../../shared/encoding/base64url";

/**
 * 暗号用乱数から、IDや秘密値の文字列を作る。乱数の取得はこのファイルに閉じる
 * （純粋関数の側は、ここで作った値を引数で受け取る。docs/rules/architecture.md）。
 */

const ID_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";
/** 256 を超えない ID_ALPHABET.length の最大の倍数。これ以上のバイトは捨てて偏りをなくす。 */
const UNBIASED_LIMIT = 256 - (256 % ID_ALPHABET.length);

/** `[a-z0-9]` だけからなる、指定した長さの乱数ID（slug・gateId・メディアID用）。 */
export function randomId(length: number): string {
  let id = "";
  while (id.length < length) {
    for (const byte of crypto.getRandomValues(new Uint8Array(length))) {
      if (byte < UNBIASED_LIMIT && id.length < length) id += ID_ALPHABET[byte % ID_ALPHABET.length];
    }
  }
  return id;
}

/** 指定したバイト数の乱数を base64url で返す（署名鍵・salt用）。 */
export function randomSecret(byteLength: number): string {
  return encodeBase64Url(crypto.getRandomValues(new Uint8Array(byteLength)));
}

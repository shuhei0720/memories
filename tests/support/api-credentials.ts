import { encodeBase64Url } from "../../src/shared/encoding/base64url";

/**
 * APIを直接呼ぶテスト用の固定値（docs/rules/testing.md）。
 * サーバーが受け取るのはパスワードそのものではなく導出値（proof）なので、ここでは合成した導出値を使う。
 */

/** 初期設定時にブラウザが作る salt の代わり（16バイト）。 */
export const TEST_SALT = encodeBase64Url(new Uint8Array(16).fill(1));
export const OTHER_SALT = encodeBase64Url(new Uint8Array(16).fill(2));

/** 編集者の導出値（32バイト）。 */
export const TEST_PROOF = encodeBase64Url(new Uint8Array(32).fill(11));
/** 2人目が初期設定を試みるときの導出値。 */
export const OTHER_PROOF = encodeBase64Url(new Uint8Array(32).fill(22));
/** 誤ったパスワードから作られた導出値。 */
export const WRONG_PROOF = encodeBase64Url(new Uint8Array(32).fill(33));

/** 招待された人（メンバー）が初期設定で使う salt と導出値。 */
export const MEMBER_SALT = encodeBase64Url(new Uint8Array(16).fill(4));
export const MEMBER_PROOF = encodeBase64Url(new Uint8Array(32).fill(44));
/** 2人目のメンバーの salt と導出値。 */
export const SECOND_MEMBER_SALT = encodeBase64Url(new Uint8Array(16).fill(5));
export const SECOND_MEMBER_PROOF = encodeBase64Url(new Uint8Array(32).fill(55));

export const TEST_PASSPHRASE = "aikotoba2026";
/** TEST_PASSPHRASE と同じ合言葉を、全角・大文字・空白入りで入力したもの。 */
export const TEST_PASSPHRASE_VARIANT = " Ａｉｋｏｔｏｂａ　２０２６ ";
export const OTHER_PASSPHRASE = "betsuno-aikotoba";
export const WRONG_PASSPHRASE = "chigau-kotoba";
export const TEST_HINT = "テストのヒント";

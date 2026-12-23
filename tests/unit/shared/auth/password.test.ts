import { describe, expect, it } from "vitest";
import { deriveProof, isAcceptablePassword, PASSWORD_MIN_LENGTH } from "../../../../src/shared/auth/password";
import { decodeBase64Url } from "../../../../src/shared/encoding/base64url";

const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

describe("パスワードの方針", () => {
  it("下限より1文字短いと不可、ちょうどなら可", () => {
    expect(isAcceptablePassword("a".repeat(PASSWORD_MIN_LENGTH - 1))).toBe(false);
    expect(isAcceptablePassword("a".repeat(PASSWORD_MIN_LENGTH))).toBe(true);
  });
});

describe("鍵導出", () => {
  it("RFC 7914 の PBKDF2-HMAC-SHA256 既知ベクトル（passwd / salt / 1回）の先頭32バイトと一致する", async () => {
    const proof = await deriveProof("passwd", "salt", 1);
    expect(hex(decodeBase64Url(proof)!)).toBe("55ac046e56e3089fec1691c22544b605f94185216dde0465e68b9d57c20dacbc");
  });

  it("salt が違えば結果が違う", async () => {
    expect(await deriveProof("passwd", "salt-a", 1)).not.toBe(await deriveProof("passwd", "salt-b", 1));
  });

  it("32バイトを base64url（43文字）で返す", async () => {
    expect(await deriveProof("passwd", "salt", 2)).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });
});

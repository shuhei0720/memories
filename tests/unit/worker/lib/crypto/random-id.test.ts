import { describe, expect, it } from "vitest";
import { decodeBase64Url } from "../../../../../src/shared/encoding/base64url";
import { randomId, randomSecret } from "../../../../../src/worker/lib/crypto/random-id";

describe("randomId", () => {
  it("指定した長さの [a-z0-9] だけの文字列を返す", () => {
    expect(randomId(22)).toMatch(/^[a-z0-9]{22}$/);
    expect(randomId(20)).toMatch(/^[a-z0-9]{20}$/);
  });

  it("呼ぶたびに違う値になる", () => {
    const ids = new Set(Array.from({ length: 200 }, () => randomId(20)));
    expect(ids.size).toBe(200);
  });
});

describe("randomSecret", () => {
  it("指定したバイト数の乱数を base64url で返す", () => {
    const secret = randomSecret(32);
    expect(decodeBase64Url(secret)?.length).toBe(32);
    expect(randomSecret(32)).not.toBe(secret);
  });
});

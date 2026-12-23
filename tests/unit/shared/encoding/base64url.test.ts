import { describe, expect, it } from "vitest";
import { decodeBase64Url, encodeBase64Url } from "../../../../src/shared/encoding/base64url";

describe("base64url", () => {
  it("パディングなし・URL安全な文字で符号化する", () => {
    expect(encodeBase64Url(new Uint8Array([0xfb, 0xff, 0xfe]))).toBe("-__-");
    expect(encodeBase64Url(new Uint8Array([0x66]))).toBe("Zg");
    expect(encodeBase64Url(new Uint8Array([]))).toBe("");
  });

  it("符号化した値を元のバイト列に戻せる", () => {
    const bytes = new Uint8Array([0, 1, 2, 250, 251, 252, 253, 254, 255]);
    expect(decodeBase64Url(encodeBase64Url(bytes))).toEqual(bytes);
  });

  it("形式が不正な文字列は例外にせず null を返す", () => {
    expect(decodeBase64Url("abc$")).toBeNull();
    expect(decodeBase64Url("a b")).toBeNull();
    expect(decodeBase64Url("Zg==")).toBeNull();
    expect(decodeBase64Url("A")).toBeNull();
  });
});

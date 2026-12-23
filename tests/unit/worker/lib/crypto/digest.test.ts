import { describe, expect, it } from "vitest";
import { sha256Hex } from "../../../../../src/worker/lib/crypto/digest";

describe("sha256Hex", () => {
  it("既知のベクトル（abc）と一致する", async () => {
    expect(await sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });

  it("空文字のハッシュを返す", async () => {
    expect(await sha256Hex("")).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
  });

  it("バイト列を渡しても同じ値になる", async () => {
    expect(await sha256Hex(new Uint8Array([0x61, 0x62, 0x63]))).toBe(await sha256Hex("abc"));
  });
});

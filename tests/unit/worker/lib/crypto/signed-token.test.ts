import { describe, expect, it } from "vitest";
import { encodeBase64Url } from "../../../../../src/shared/encoding/base64url";
import { issueToken, verifyToken, type TokenPayload } from "../../../../../src/worker/lib/crypto/signed-token";

const KEY = new Uint8Array(32).fill(7);
const OTHER_KEY = new Uint8Array(32).fill(8);
const EXPIRES_AT = 1_800_000_000_000;
const BEFORE_EXPIRY = EXPIRES_AT - 1;

const encodeText = (text: string) => encodeBase64Url(new TextEncoder().encode(text));

describe("署名トークン", () => {
  it("正しい鍵と用途なら検証に成功し、ペイロードを返す", async () => {
    const token = await issueToken({ r: "viewer", exp: EXPIRES_AT, g: "gate0000000000000001" }, KEY);
    expect(await verifyToken(token, KEY, BEFORE_EXPIRY, "viewer")).toEqual({
      r: "viewer",
      exp: EXPIRES_AT,
      g: "gate0000000000000001",
    });
  });

  it("編集者トークンは gateId なしで検証できる", async () => {
    const token = await issueToken({ r: "owner", exp: EXPIRES_AT }, KEY);
    expect(await verifyToken(token, KEY, BEFORE_EXPIRY, "owner")).toEqual({ r: "owner", exp: EXPIRES_AT });
  });

  it("ペイロードを改ざんすると失敗する", async () => {
    const token = await issueToken({ r: "viewer", exp: EXPIRES_AT, g: "gate0000000000000001" }, KEY);
    const signature = token.split(".")[1];
    const forged = `${encodeText(JSON.stringify({ r: "owner", exp: EXPIRES_AT }))}.${signature}`;
    expect(await verifyToken(forged, KEY, BEFORE_EXPIRY, "owner")).toBeNull();
  });

  it("署名を改ざんすると失敗する", async () => {
    const token = await issueToken({ r: "owner", exp: EXPIRES_AT }, KEY);
    const [body, signature = ""] = token.split(".");
    const flipped = (signature.startsWith("A") ? "B" : "A") + signature.slice(1);
    expect(await verifyToken(`${body}.${flipped}`, KEY, BEFORE_EXPIRY, "owner")).toBeNull();
  });

  it("署名の末尾を、同じバイト列を表す別の表記に変えただけでも失敗する（トークンの文字列は1通りだけ）", async () => {
    const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    const token = await issueToken({ r: "owner", exp: EXPIRES_AT }, KEY);
    // 32バイトの署名は43文字で、最後の文字の下位2ビットは復号時に捨てられる
    const last = token.slice(-1);
    const sameBytes = alphabet[alphabet.indexOf(last) ^ 1] ?? "";
    expect(sameBytes).not.toBe(last);
    expect(await verifyToken(`${token.slice(0, -1)}${sameBytes}`, KEY, BEFORE_EXPIRY, "owner")).toBeNull();
  });

  it("別の鍵では失敗する", async () => {
    const token = await issueToken({ r: "owner", exp: EXPIRES_AT }, KEY);
    expect(await verifyToken(token, OTHER_KEY, BEFORE_EXPIRY, "owner")).toBeNull();
  });

  it("期限の1ms前は成功し、期限ちょうどは失敗する", async () => {
    const token = await issueToken({ r: "owner", exp: EXPIRES_AT }, KEY);
    expect(await verifyToken(token, KEY, EXPIRES_AT - 1, "owner")).not.toBeNull();
    expect(await verifyToken(token, KEY, EXPIRES_AT, "owner")).toBeNull();
    expect(await verifyToken(token, KEY, EXPIRES_AT + 1, "owner")).toBeNull();
  });

  it("用途が違うと失敗する（viewer を owner として検証）", async () => {
    const viewer = await issueToken({ r: "viewer", exp: EXPIRES_AT, g: "gate0000000000000001" }, KEY);
    expect(await verifyToken(viewer, KEY, BEFORE_EXPIRY, "owner")).toBeNull();
    const owner = await issueToken({ r: "owner", exp: EXPIRES_AT }, KEY);
    expect(await verifyToken(owner, KEY, BEFORE_EXPIRY, "viewer")).toBeNull();
  });

  it("形式が壊れた文字列は例外にならず失敗する", async () => {
    const valid = await issueToken({ r: "owner", exp: EXPIRES_AT }, KEY);
    const broken = ["", ".", "abc", "a.b.c", "!!!.???", `${valid}.extra`, valid.split(".")[0] ?? "", `.${valid.split(".")[1]}`];
    for (const token of broken) {
      await expect(verifyToken(token, KEY, BEFORE_EXPIRY, "owner")).resolves.toBeNull();
    }
  });

  it("署名が正しくても、ペイロードの形が不正なら失敗する", async () => {
    const wrongShapes = [{ r: "admin", exp: EXPIRES_AT }, { r: "owner", exp: "never" }, { r: "owner" }, { r: "viewer", exp: EXPIRES_AT, g: 1 }];
    for (const payload of wrongShapes) {
      const token = await issueToken(payload as unknown as TokenPayload, KEY);
      await expect(verifyToken(token, KEY, BEFORE_EXPIRY, "owner")).resolves.toBeNull();
      await expect(verifyToken(token, KEY, BEFORE_EXPIRY, "viewer")).resolves.toBeNull();
    }
  });
});

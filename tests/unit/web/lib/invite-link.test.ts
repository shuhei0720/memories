import { describe, expect, it } from "vitest";
import { inviteLink, inviteOfHash } from "../../../../src/web/lib/invite-link";

const SPACE_ID = "abcdefghij012345";
const INVITE = "0123456789abcdefghijkl";

describe("招待リンク", () => {
  it("招待コードは、# より後ろに付ける（サーバーへ送られるURLに載せない）", () => {
    expect(inviteLink("https://example.test", SPACE_ID, INVITE)).toBe(`https://example.test/m/${SPACE_ID}/join#${INVITE}`);
  });

  it("作ったリンクの # より後ろから、招待コードを読み取れる", () => {
    const link = new URL(inviteLink("https://example.test", SPACE_ID, INVITE));
    expect(link.pathname).toBe(`/m/${SPACE_ID}/join`);
    expect(link.search).toBe("");
    expect(inviteOfHash(link.hash)).toBe(INVITE);
  });
});

describe("# より後ろの読み取り", () => {
  it.each([
    ["空", ""],
    ["# だけ", "#"],
  ])("%s なら、招待コードは無い", (_name, hash) => {
    expect(inviteOfHash(hash)).toBeNull();
  });

  it("形式の違う文字列も、そのまま返す（使えるかどうかはサーバーが決める）", () => {
    expect(inviteOfHash("#short")).toBe("short");
    expect(inviteOfHash(`#${INVITE}x`)).toBe(`${INVITE}x`);
  });

  it("長すぎるものは、サーバーが受け取れる長さ（200字）で切る", () => {
    expect(inviteOfHash(`#${"a".repeat(200)}`)).toBe("a".repeat(200));
    expect(inviteOfHash(`#${"a".repeat(201)}`)).toBe("a".repeat(200));
  });
});

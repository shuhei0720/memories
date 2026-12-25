import { describe, expect, it } from "vitest";
import { spaceBase, spaceOfPath } from "../../../../src/shared/spaces/space-path";

const ID = "abcdefghij012345";

describe("spaceOfPath（URLのパスから、どのスペースの画面かを決める）", () => {
  it.each(["/", "/edit", "/s/someslug0123456789ab", "/unknown", "/mx/abcdefghij012345/edit", "/media/abc"])(
    "前置きのないパスは、管理者のスペース: %s",
    (path) => {
      expect(spaceOfPath(path)).toEqual({ kind: "root" });
    },
  );

  it.each([`/m/${ID}`, `/m/${ID}/`, `/m/${ID}/edit`, `/m/${ID}/s/someslug0123456789ab`, `/m/${ID}/join/code`])(
    "/m/<ID> で始まるパスは、そのメンバーのスペース: %s",
    (path) => {
      expect(spaceOfPath(path)).toEqual({ kind: "member", id: ID });
    },
  );

  it.each([
    ["IDが1文字短い", "/m/abcdefghij01234/edit"],
    ["IDが1文字長い", "/m/abcdefghij0123456/edit"],
    ["IDに大文字がある", "/m/Abcdefghij012345/edit"],
    ["IDに記号がある", "/m/abcdefghij01234-/edit"],
    ["IDが無い", "/m/"],
    ["/m だけ", "/m"],
    ["IDが空", "/m//edit"],
  ])("IDの形式に合わない /m/… は、不正として区別する: %s", (_name, path) => {
    expect(spaceOfPath(path)).toEqual({ kind: "invalid" });
  });
});

describe("spaceBase（スペースの画面・APIの前に付けるパス）", () => {
  it("管理者のスペースには何も付けない", () => {
    expect(spaceBase(null)).toBe("");
  });

  it("メンバーのスペースには /m/<ID> を付ける", () => {
    expect(spaceBase(ID)).toBe(`/m/${ID}`);
  });

  it("spaceOfPath と往復できる", () => {
    expect(spaceOfPath(`${spaceBase(ID)}/edit`)).toEqual({ kind: "member", id: ID });
  });
});

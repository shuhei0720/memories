import { afterEach, describe, expect, it } from "vitest";
import { mediaSrc } from "../../../../src/web/lib/media-src";
import { currentSpaceId, setCurrentSpace, withSpace } from "../../../../src/web/lib/space";

const SPACE_ID = "abcdefghij012345";

afterEach(() => {
  setCurrentSpace(null);
});

describe("いまのスペース（画面側）", () => {
  it("設定していなければ、管理者のスペース（パスに何も付けない）", () => {
    expect(currentSpaceId()).toBeNull();
    expect(withSpace("/api/page")).toBe("/api/page");
    expect(withSpace("/")).toBe("/");
    expect(mediaSrc("media000000000000001")).toBe("/media/media000000000000001");
  });

  it("メンバーのスペースを設定すると、APIのパスの前に /m/<ID> が付く", () => {
    setCurrentSpace(SPACE_ID);

    expect(currentSpaceId()).toBe(SPACE_ID);
    expect(withSpace("/api/page")).toBe(`/m/${SPACE_ID}/api/page`);
    expect(withSpace("/s/abc?preview=1")).toBe(`/m/${SPACE_ID}/s/abc?preview=1`);
  });

  it("メンバーのスペースでは、入口のパスは末尾の / なしの /m/<ID> になる", () => {
    setCurrentSpace(SPACE_ID);
    expect(withSpace("/")).toBe(`/m/${SPACE_ID}`);
  });

  it("メンバーのスペースでは、メディアのURLにも /m/<ID> が付く", () => {
    setCurrentSpace(SPACE_ID);
    expect(mediaSrc("media000000000000001")).toBe(`/m/${SPACE_ID}/media/media000000000000001`);
  });

  it("管理者のスペースに戻すと、何も付かなくなる", () => {
    setCurrentSpace(SPACE_ID);
    setCurrentSpace(null);
    expect(withSpace("/api/page")).toBe("/api/page");
  });
});

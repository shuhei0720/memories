import { describe, expect, it } from "vitest";
import {
  exceedsQuota,
  reclaimableMediaIds,
  UNUSED_MEDIA_GRACE_MS,
  usageOf,
  type StoredMedia,
} from "../../../../../src/worker/features/media/media-quota";

const NOW = Date.UTC(2026, 0, 10, 12, 0, 0);
const QUOTA = { maxObjects: 3, maxBytes: 1000 };

const media = (id: string, overrides: Partial<StoredMedia> = {}): StoredMedia => ({
  id,
  size: 100,
  uploadedAt: NOW - UNUSED_MEDIA_GRACE_MS,
  ...overrides,
});

describe("usageOf（保存されている数と、大きさの合計）", () => {
  it("何も無ければ 0", () => {
    expect(usageOf([], false)).toEqual({ objects: 0, bytes: 0, overflowed: false });
  });

  it("数と、大きさの合計を数える", () => {
    const items = [media("a", { size: 300 }), media("b", { size: 200 }), media("c", { size: 1 })];
    expect(usageOf(items, false)).toEqual({ objects: 3, bytes: 501, overflowed: false });
  });

  it("数え切れなかったことを、そのまま伝える", () => {
    expect(usageOf([media("a")], true)).toEqual({ objects: 1, bytes: 100, overflowed: true });
  });
});

describe("exceedsQuota（上限を超えているか）", () => {
  it("数も大きさも、上限ちょうどまでは超えていない", () => {
    expect(exceedsQuota({ objects: 3, bytes: 1000, overflowed: false }, QUOTA)).toBe(false);
  });

  it("数が1つでも多ければ超えている", () => {
    expect(exceedsQuota({ objects: 4, bytes: 1000, overflowed: false }, QUOTA)).toBe(true);
  });

  it("大きさが1バイトでも多ければ超えている", () => {
    expect(exceedsQuota({ objects: 3, bytes: 1001, overflowed: false }, QUOTA)).toBe(true);
  });

  it("数え切れなかったときは、数と大きさが収まって見えても、超えているものとして扱う", () => {
    expect(exceedsQuota({ objects: 1, bytes: 1, overflowed: true }, QUOTA)).toBe(true);
  });
});

describe("reclaimableMediaIds（上限に当たったときに消してよいメディア）", () => {
  it("猶予は1日", () => {
    expect(UNUSED_MEDIA_GRACE_MS).toBe(86_400_000);
  });

  it("ページが参照しておらず、保存からちょうど1日たったものは消してよい", () => {
    expect(reclaimableMediaIds([media("a")], [], NOW)).toEqual(["a"]);
  });

  it("保存から1日に1ミリ秒でも足りないものは、参照していなくても消さない（送ったばかりで、まだページに保存していないもの）", () => {
    expect(reclaimableMediaIds([media("a", { uploadedAt: NOW - UNUSED_MEDIA_GRACE_MS + 1 })], [], NOW)).toEqual([]);
  });

  it("ページが参照しているものは、どれだけ古くても消さない", () => {
    expect(reclaimableMediaIds([media("a", { uploadedAt: 0 })], ["a"], NOW)).toEqual([]);
  });

  it("混ざっていても、参照していない古いものだけを選ぶ", () => {
    const items = [
      media("used-old", { uploadedAt: 0 }),
      media("unused-old", { uploadedAt: 0 }),
      media("unused-new", { uploadedAt: NOW }),
      media("unused-edge"),
    ];
    expect(reclaimableMediaIds(items, ["used-old", "not-stored"], NOW)).toEqual(["unused-old", "unused-edge"]);
  });

  it("保存されているものが無ければ、何も選ばない", () => {
    expect(reclaimableMediaIds([], ["a"], NOW)).toEqual([]);
  });
});

import { describe, expect, it } from "vitest";
import { formatDateTime } from "../../../../src/web/lib/format-date-time";

describe("日時の表示", () => {
  it("指定した地域の時刻で、年.月.日 時:分 の形にする", () => {
    expect(formatDateTime("2026-03-05T11:31:05.000Z", "Asia/Tokyo")).toBe("2026.03.05 20:31");
  });

  it("日付をまたぐ時刻は、その地域の日付になる", () => {
    expect(formatDateTime("2026-03-05T15:05:00.000Z", "Asia/Tokyo")).toBe("2026.03.06 00:05");
    expect(formatDateTime("2026-03-05T15:05:00.000Z", "UTC")).toBe("2026.03.05 15:05");
  });

  it("月・日・時・分は2桁にそろえる", () => {
    expect(formatDateTime("2026-01-02T00:03:00.000Z", "UTC")).toBe("2026.01.02 00:03");
  });

  it("日時として読めない文字列は空文字にする", () => {
    expect(formatDateTime("not-a-date", "UTC")).toBe("");
  });
});

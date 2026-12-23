import { describe, expect, it } from "vitest";
import { createPageDoc, viewerCanRead } from "../../../../../src/worker/features/page/page-doc";

const NOW = new Date("2026-01-01T00:00:00.000Z");
const GATE_ID = "gate0000000000000001";

const pageDoc = (published: boolean) => ({ ...createPageDoc({ slug: "slug000000000000000001", gateId: GATE_ID, now: NOW }), published });

describe("閲覧トークンでページを読めるか", () => {
  it("公開中で、トークンの gateId が現在のページと一致すれば読める", () => {
    expect(viewerCanRead(pageDoc(true), GATE_ID)).toBe(true);
  });

  it("gateId が違う（合言葉やURLが変わった後の）トークンでは読めない", () => {
    expect(viewerCanRead(pageDoc(true), "gate0000000000000002")).toBe(false);
  });

  it("閲覧トークンが無ければ読めない", () => {
    expect(viewerCanRead(pageDoc(true), null)).toBe(false);
  });

  it("非公開のページは、gateId が一致していても読めない", () => {
    expect(viewerCanRead(pageDoc(false), GATE_ID)).toBe(false);
  });
});

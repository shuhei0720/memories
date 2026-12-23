import { describe, expect, it } from "vitest";
import { nextStep } from "../../../../../src/web/features/viewer/stage-flow";

describe("閲覧ページの進行", () => {
  it("オープニングの次は最初の場面", () => {
    expect(nextStep({ at: "opening" }, 3, true)).toEqual({ at: "scene", index: 0 });
  });

  it("場面は順に進み、最後の場面の次は結び", () => {
    expect(nextStep({ at: "scene", index: 0 }, 3, true)).toEqual({ at: "scene", index: 1 });
    expect(nextStep({ at: "scene", index: 2 }, 3, true)).toEqual({ at: "finale" });
  });

  it("結びがなければ、最後の場面でとどまる", () => {
    expect(nextStep({ at: "scene", index: 2 }, 3, false)).toBeNull();
    expect(nextStep({ at: "scene", index: 1 }, 3, false)).toEqual({ at: "scene", index: 2 });
  });

  it("場面が1つもなければ、オープニングの次は結び", () => {
    expect(nextStep({ at: "opening" }, 0, true)).toEqual({ at: "finale" });
  });

  it("場面も結びもなければ、オープニングでとどまる", () => {
    expect(nextStep({ at: "opening" }, 0, false)).toBeNull();
  });

  it("結びの先はない", () => {
    expect(nextStep({ at: "finale" }, 3, true)).toBeNull();
  });
});

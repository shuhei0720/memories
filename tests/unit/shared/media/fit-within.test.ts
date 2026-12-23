import { describe, expect, it } from "vitest";
import { fitWithin } from "../../../../src/shared/media/fit-within";

describe("写真を上限寸法に収める", () => {
  it("長辺が上限以下ならそのまま（拡大しない）", () => {
    expect(fitWithin(2048, 1000, 2048)).toEqual({ width: 2048, height: 1000 });
    expect(fitWithin(300, 200, 2048)).toEqual({ width: 300, height: 200 });
  });

  it("横長は幅を上限に合わせ、比率を保つ", () => {
    expect(fitWithin(4096, 3072, 2048)).toEqual({ width: 2048, height: 1536 });
  });

  it("縦長は高さを上限に合わせ、比率を保つ", () => {
    expect(fitWithin(3024, 4032, 2048)).toEqual({ width: 1536, height: 2048 });
  });

  it("端数は四捨五入し、極端に細長くても1px未満にならない", () => {
    expect(fitWithin(2049, 1000, 2048)).toEqual({ width: 2048, height: 1000 });
    expect(fitWithin(10000, 1, 2048)).toEqual({ width: 2048, height: 1 });
  });
});

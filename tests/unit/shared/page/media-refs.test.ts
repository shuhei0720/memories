import { describe, expect, it } from "vitest";
import { emptyPageContent } from "../../../../src/shared/page/page-content";
import { referencedMediaIds, unreferencedMediaIds } from "../../../../src/shared/page/media-refs";
import { sampleContent, sampleMoment } from "../../../support/sample-content";

const ID_A = "aaaaaaaaaaaaaaaaaaaa";
const ID_B = "bbbbbbbbbbbbbbbbbbbb";
const ID_C = "cccccccccccccccccccc";

describe("ページが参照しているメディア", () => {
  it("写真とBGMのメディアIDを返す", () => {
    const content = {
      ...sampleContent(),
      moments: [sampleMoment({ mediaId: ID_A }), sampleMoment({ id: "m2m2m2m2m2m2m2m2m2m2", mediaId: ID_B })],
      bgmMediaId: ID_C,
    };
    expect(referencedMediaIds(content).sort()).toEqual([ID_A, ID_B, ID_C]);
  });

  it("同じメディアを複数の写真が使っていても1つにまとめる", () => {
    const content = {
      ...sampleContent(),
      moments: [sampleMoment({ mediaId: ID_A }), sampleMoment({ id: "m2m2m2m2m2m2m2m2m2m2", mediaId: ID_A })],
      bgmMediaId: null,
    };
    expect(referencedMediaIds(content)).toEqual([ID_A]);
  });

  it("空のページは何も参照していない", () => {
    expect(referencedMediaIds(emptyPageContent())).toEqual([]);
  });
});

describe("どのページ内容からも参照されなくなったメディア", () => {
  const withPhoto = (mediaId: string) => ({ ...emptyPageContent(), moments: [sampleMoment({ mediaId })] });

  it("候補のうち、どの内容にも出てこないIDだけを返す", () => {
    expect(unreferencedMediaIds([ID_A, ID_B, ID_C], [withPhoto(ID_A), { ...emptyPageContent(), bgmMediaId: ID_C }])).toEqual([ID_B]);
  });

  it("内容が1つでも参照していれば残す（保存済みと編集中の両方を見る）", () => {
    expect(unreferencedMediaIds([ID_A], [emptyPageContent(), withPhoto(ID_A)])).toEqual([]);
  });

  it("候補が空なら空を返す", () => {
    expect(unreferencedMediaIds([], [withPhoto(ID_A)])).toEqual([]);
  });
});

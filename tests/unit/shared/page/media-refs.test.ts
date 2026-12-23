import { describe, expect, it } from "vitest";
import { emptyPageContent } from "../../../../src/shared/page/page-content";
import { referencedMediaIds, unreferencedMediaIds, withoutMedia } from "../../../../src/shared/page/media-refs";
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

describe("メディアを外したページ内容", () => {
  const content = {
    ...sampleContent(),
    moments: [
      sampleMoment({ id: "m1m1m1m1m1m1m1m1m1m1", mediaId: ID_A }),
      sampleMoment({ id: "m2m2m2m2m2m2m2m2m2m2", mediaId: ID_B }),
      sampleMoment({ id: "m3m3m3m3m3m3m3m3m3m3", mediaId: ID_A }),
    ],
    bgmMediaId: ID_C,
  };

  it("指定したメディアを使う写真だけを、順序を保ったまま外す", () => {
    const result = withoutMedia(content, [ID_A]);
    expect(result.moments.map((moment) => moment.mediaId)).toEqual([ID_B]);
    expect(result.bgmMediaId).toBe(ID_C);
  });

  it("指定したメディアがBGMなら、BGMなしにする", () => {
    const result = withoutMedia(content, [ID_C]);
    expect(result.bgmMediaId).toBeNull();
    expect(result.moments).toHaveLength(3);
  });

  it("写真とBGM以外（文章など）は変えない", () => {
    const result = withoutMedia(content, [ID_A, ID_C]);
    expect({ ...result, moments: [], bgmMediaId: null }).toEqual({ ...content, moments: [], bgmMediaId: null });
  });

  it("外すものがなければ、同じ内容を返す", () => {
    expect(withoutMedia(content, [])).toEqual(content);
  });
});

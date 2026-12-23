import type { PageContent } from "./page-content";

/** ページ内容が参照しているメディアID（写真とBGM）を、重複なしで返す。 */
export function referencedMediaIds(content: PageContent): string[] {
  const ids = new Set(content.moments.map((moment) => moment.mediaId));
  if (content.bgmMediaId !== null) ids.add(content.bgmMediaId);
  return [...ids];
}

/** 候補のうち、渡したどのページ内容からも参照されていないメディアIDを返す。 */
export function unreferencedMediaIds(candidates: Iterable<string>, contents: PageContent[]): string[] {
  const referenced = new Set(contents.flatMap(referencedMediaIds));
  return [...candidates].filter((id) => !referenced.has(id));
}

/** 指定したメディアを使っている写真を外し、BGMが該当すればBGMなしにしたページ内容を返す。 */
export function withoutMedia(content: PageContent, mediaIds: Iterable<string>): PageContent {
  const removed = new Set(mediaIds);
  return {
    ...content,
    moments: content.moments.filter((moment) => !removed.has(moment.mediaId)),
    bgmMediaId: content.bgmMediaId !== null && removed.has(content.bgmMediaId) ? null : content.bgmMediaId,
  };
}

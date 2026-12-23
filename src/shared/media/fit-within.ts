/** 保存する写真の長辺の上限（px）。 */
export const IMAGE_MAX_EDGE = 2048;

/** 縦横比を保ったまま、長辺が maxEdge 以下になる寸法を返す。拡大はしない。 */
export function fitWithin(width: number, height: number, maxEdge: number): { width: number; height: number } {
  const longEdge = Math.max(width, height);
  if (longEdge <= maxEdge) return { width, height };
  const scale = maxEdge / longEdge;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

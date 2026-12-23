export const MOMENT_MIN_MS = 4500;
export const MOMENT_MAX_MS = 9000;

const MS_PER_CHAR = 60;

/** ムービーで1枚を表示する時間。添えた言葉が長いほど、読めるように長くする。 */
export function momentDurationMs(caption: string): number {
  return Math.min(MOMENT_MAX_MS, MOMENT_MIN_MS + caption.length * MS_PER_CHAR);
}

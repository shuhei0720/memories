/** 閲覧ページの進行位置。opening → 途中の場面（番号）→ finale の順に進む。 */
export type Step = { at: "opening" } | { at: "scene"; index: number } | { at: "finale" };

/**
 * 次の進行位置を返す。進む先がなければ null（その場にとどまる）。
 * sceneCount は opening と finale を除いた場面の数。
 */
export function nextStep(current: Step, sceneCount: number, hasFinale: boolean): Step | null {
  if (current.at === "finale") return null;
  const nextIndex = current.at === "opening" ? 0 : current.index + 1;
  if (nextIndex < sceneCount) return { at: "scene", index: nextIndex };
  return hasFinale ? { at: "finale" } : null;
}

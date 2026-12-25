import { SPACE_ID_PATTERN } from "./space-rules";

/** メンバーのスペースの画面・API・メディアは、この前置きの下に置く。 */
const MEMBER_ROOT = "/m";

export type SpaceOfPath =
  /** 管理者のスペース（前置きなし）。 */
  | { kind: "root" }
  | { kind: "member"; id: string }
  /** /m/… の形だが、IDの形式に合わない（どのスペースでもない）。 */
  | { kind: "invalid" };

/** URLのパスから、どのスペースの画面かを決める。 */
export function spaceOfPath(pathname: string): SpaceOfPath {
  if (pathname !== MEMBER_ROOT && !pathname.startsWith(`${MEMBER_ROOT}/`)) return { kind: "root" };
  const id = pathname.split("/")[2] ?? "";
  return SPACE_ID_PATTERN.test(id) ? { kind: "member", id } : { kind: "invalid" };
}

/** スペースの画面・API・メディアのパスの前に付ける部分。管理者のスペース（null）には何も付けない。 */
export function spaceBase(id: string | null): string {
  return id === null ? "" : `${MEMBER_ROOT}/${id}`;
}

import { spaceBase } from "../../shared/spaces/space-path";

/**
 * いま開いている画面のスペース。main.tsx が、開いたときのパスから一度だけ決める。
 * 決めていなければ、管理者のスペース（読み込み時に location を読まない。単体テストは Node で動く）。
 */
let current: string | null = null;

/** メンバーのスペースのID。管理者のスペースは null。 */
export function setCurrentSpace(id: string | null): void {
  current = id;
}

export function currentSpaceId(): string | null {
  return current;
}

/**
 * パスの前に、いまのスペースの前置き（/m/<ID>）を付ける。
 * 画面内の移動（wouter）は自動で付くので通さない。通すのは、API・メディア・ページを読み込み直す移動・人に渡すURL。
 */
export function withSpace(path: string): string {
  const base = spaceBase(current);
  return path === "/" ? base || "/" : `${base}${path}`;
}

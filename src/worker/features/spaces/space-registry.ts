import type { SpaceState } from "../../../shared/spaces/spaces-api";
import { SPACE_LIMITS } from "../../../shared/spaces/space-rules";
import type { SpaceEntry, SpaceRegistry } from "./spaces.types";

/**
 * メンバーの台帳の状態遷移（純粋関数）。保存・乱数・時刻は呼び出し側が受け持つ。
 * どの関数も、渡された台帳を書き換えずに新しい台帳を返す。変わらないときは、渡された台帳そのものを返す。
 */

export const EMPTY_REGISTRY: SpaceRegistry = { schemaVersion: 1, spaces: [] };

export function findSpace(registry: SpaceRegistry, id: string): SpaceEntry | null {
  return registry.spaces.find((space) => space.id === id) ?? null;
}

/** 開いている（＝入口を通してよい）のは、台帳に載っていて削除中でないものだけ。 */
export function isOpen(entry: SpaceEntry | null): entry is SpaceEntry {
  return entry !== null && !entry.removing;
}

export function stateOf(entry: SpaceEntry): SpaceState {
  if (entry.removing) return "removing";
  return entry.joinedAt === null ? "invited" : "active";
}

function replaceSpace(registry: SpaceRegistry, next: SpaceEntry): SpaceRegistry {
  return { ...registry, spaces: registry.spaces.map((space) => (space.id === next.id ? next : space)) };
}

export type AddResult = { ok: true; registry: SpaceRegistry } | { ok: false; reason: "full" | "duplicate" };

const sameEntry = (a: SpaceEntry, b: SpaceEntry) =>
  a.id === b.id &&
  a.label === b.label &&
  a.createdAt === b.createdAt &&
  a.epoch === b.epoch &&
  a.inviteHash === b.inviteHash &&
  a.joinedAt === b.joinedAt &&
  a.removing === b.removing;

/**
 * 招待を作る。削除中のものも人数に数える（消し切るまで枠は空かない）。
 * まったく同じ招待がすでに載っていたら（書き込めたのに応答だけ失われて、やり直したとき）、渡された台帳をそのまま返す。
 */
export function addSpace(registry: SpaceRegistry, entry: SpaceEntry): AddResult {
  const existing = findSpace(registry, entry.id);
  if (existing !== null) return sameEntry(existing, entry) ? { ok: true, registry } : { ok: false, reason: "duplicate" };
  if (registry.spaces.length >= SPACE_LIMITS.spaces) return { ok: false, reason: "full" };
  return { ok: true, registry: { ...registry, spaces: [...registry.spaces, entry] } };
}

/**
 * 招待リンクの作り直し。世代が替わるので、前の世代の認証情報（パスワード・署名鍵）はこの時点で無効になる。
 * 無いID・削除中のものは null。
 * すでに同じ世代とハッシュに替わっていたら（書き込めたのに応答だけ失われて、やり直したとき）、渡された台帳をそのまま返す。
 */
export function renewInvite(
  registry: SpaceRegistry,
  id: string,
  next: { epoch: string; inviteHash: string },
): SpaceRegistry | null {
  const entry = findSpace(registry, id);
  if (!isOpen(entry)) return null;
  if (entry.epoch === next.epoch && entry.inviteHash === next.inviteHash) return registry;
  return replaceSpace(registry, { ...entry, epoch: next.epoch, inviteHash: next.inviteHash, joinedAt: null });
}

/**
 * 初期設定の完了。verified には、招待コードを照合したときの世代とハッシュを渡す。
 * - 世代もハッシュも今と同じ: 招待を使用済みにして、利用中にする
 * - 世代が同じで、すでに完了している: 渡された台帳をそのまま返す（成功として扱う）
 * - それ以外（作り直されて世代が違う・削除中・無いID）: null
 */
export function completeJoin(
  registry: SpaceRegistry,
  id: string,
  verified: { epoch: string; inviteHash: string },
  joinedAt: string,
): SpaceRegistry | null {
  const entry = findSpace(registry, id);
  if (!isOpen(entry) || entry.epoch !== verified.epoch) return null;
  if (entry.joinedAt !== null) return registry;
  if (entry.inviteHash !== verified.inviteHash) return null;
  return replaceSpace(registry, { ...entry, inviteHash: null, joinedAt });
}

/** 削除を始める。この時点で入口は閉じ、招待も無効になる。無いIDは null。 */
export function startRemoval(registry: SpaceRegistry, id: string): SpaceRegistry | null {
  const entry = findSpace(registry, id);
  if (entry === null) return null;
  if (entry.removing) return registry;
  return replaceSpace(registry, { ...entry, removing: true, inviteHash: null });
}

/** 削除を終える（台帳から外す）。 */
export function finishRemoval(registry: SpaceRegistry, id: string): SpaceRegistry {
  if (findSpace(registry, id) === null) return registry;
  return { ...registry, spaces: registry.spaces.filter((space) => space.id !== id) };
}

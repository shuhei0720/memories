import { describe, expect, it } from "vitest";
import { SPACE_LIMITS } from "../../../../../src/shared/spaces/space-rules";
import {
  addSpace,
  completeJoin,
  EMPTY_REGISTRY,
  findSpace,
  finishRemoval,
  isOpen,
  renewInvite,
  startRemoval,
  stateOf,
} from "../../../../../src/worker/features/spaces/space-registry";
import type { SpaceEntry, SpaceRegistry } from "../../../../../src/worker/features/spaces/spaces.types";

const HASH_1 = "1".repeat(64);
const HASH_2 = "2".repeat(64);
const CREATED = "2026-01-01T00:00:00.000Z";
const JOINED = "2026-01-02T00:00:00.000Z";

const idOf = (index: number) => `space${String(index).padStart(11, "0")}`;

function entry(index: number, overrides: Partial<SpaceEntry> = {}): SpaceEntry {
  return {
    id: idOf(index),
    label: `メンバー${index}`,
    createdAt: CREATED,
    epoch: `epoch${String(index).padStart(11, "0")}`,
    inviteHash: HASH_1,
    joinedAt: null,
    removing: false,
    ...overrides,
  };
}

const registryOf = (...spaces: SpaceEntry[]): SpaceRegistry => ({ schemaVersion: 1, spaces });

describe("findSpace / isOpen / stateOf", () => {
  it("IDが一致するものを返し、無ければ null", () => {
    const registry = registryOf(entry(1), entry(2));
    expect(findSpace(registry, idOf(2))).toEqual(entry(2));
    expect(findSpace(registry, idOf(3))).toBeNull();
  });

  it("開いているのは、台帳に載っていて削除中でないものだけ", () => {
    expect(isOpen(entry(1))).toBe(true);
    expect(isOpen(entry(1, { joinedAt: JOINED, inviteHash: null }))).toBe(true);
    expect(isOpen(entry(1, { removing: true }))).toBe(false);
    expect(isOpen(null)).toBe(false);
  });

  it("状態は、招待中・利用中・削除中のどれか（削除中が最優先）", () => {
    expect(stateOf(entry(1))).toBe("invited");
    expect(stateOf(entry(1, { joinedAt: JOINED, inviteHash: null }))).toBe("active");
    expect(stateOf(entry(1, { joinedAt: JOINED, inviteHash: null, removing: true }))).toBe("removing");
    expect(stateOf(entry(1, { removing: true }))).toBe("removing");
  });
});

describe("addSpace（招待を作る）", () => {
  it("空の台帳に足せる", () => {
    expect(addSpace(EMPTY_REGISTRY, entry(1))).toEqual({ ok: true, registry: registryOf(entry(1)) });
  });

  it("元の台帳は書き換えない", () => {
    const before = registryOf(entry(1));
    addSpace(before, entry(2));
    expect(before).toEqual(registryOf(entry(1)));
  });

  it("上限の人数までは足せて、1人でも超えると拒否する", () => {
    const almostFull = registryOf(...Array.from({ length: SPACE_LIMITS.spaces - 1 }, (_, index) => entry(index)));
    const added = addSpace(almostFull, entry(900));
    expect(added.ok).toBe(true);
    if (!added.ok) return;
    expect(added.registry.spaces).toHaveLength(SPACE_LIMITS.spaces);

    expect(addSpace(added.registry, entry(901))).toEqual({ ok: false, reason: "full" });
  });

  it("削除中のものも人数に数える（消し切るまで枠は空かない）", () => {
    const full = registryOf(
      ...Array.from({ length: SPACE_LIMITS.spaces }, (_, index) => entry(index, { removing: index === 0 })),
    );
    expect(addSpace(full, entry(900))).toEqual({ ok: false, reason: "full" });
  });

  it("同じ招待をもう一度足そうとしたら、渡された台帳をそのまま返す（書き込めたのに応答だけ失われて、やり直したとき）", () => {
    const registry = registryOf(entry(1), entry(2));
    const again = addSpace(registry, entry(2));
    expect(again.ok && again.registry).toBe(registry);
  });

  it("IDが同じでも、招待コードのハッシュや世代が違えば、別の招待として拒否する", () => {
    const registry = registryOf(entry(1));
    expect(addSpace(registry, entry(1, { inviteHash: HASH_2 }))).toEqual({ ok: false, reason: "duplicate" });
    expect(addSpace(registry, entry(1, { epoch: "epoch00000000099" }))).toEqual({ ok: false, reason: "duplicate" });
  });

  it("同じIDは足せない", () => {
    expect(addSpace(registryOf(entry(1)), entry(1, { label: "別の人" }))).toEqual({ ok: false, reason: "duplicate" });
  });
});

describe("renewInvite（招待リンクの作り直し）", () => {
  const next = { epoch: "newepoch00000000", inviteHash: HASH_2 };

  it("招待中のものは、招待コードのハッシュと世代が替わる", () => {
    const renewed = renewInvite(registryOf(entry(1), entry(2)), idOf(1), next);
    expect(renewed).toEqual(registryOf(entry(1, next), entry(2)));
  });

  it("利用中のものは、招待中に戻る（世代が替わるので、前のパスワードは使えなくなる）", () => {
    const active = entry(1, { inviteHash: null, joinedAt: JOINED });
    const renewed = renewInvite(registryOf(active), idOf(1), next);
    expect(renewed).toEqual(registryOf(entry(1, { ...next, joinedAt: null })));
  });

  it("同じ世代とハッシュでもう一度作り直そうとしたら、渡された台帳をそのまま返す（書き込めたのに応答だけ失われて、やり直したとき）", () => {
    const registry = registryOf(entry(1, { joinedAt: JOINED, inviteHash: null }));
    const renewed = renewInvite(registry, idOf(1), next);
    if (renewed === null) throw new Error("作り直せなかった");
    expect(renewInvite(renewed, idOf(1), next)).toBe(renewed);
  });

  it("無いIDは null", () => {
    expect(renewInvite(registryOf(entry(1)), idOf(2), next)).toBeNull();
  });

  it("削除中のものは作り直せない", () => {
    expect(renewInvite(registryOf(entry(1, { removing: true, inviteHash: null })), idOf(1), next)).toBeNull();
  });
});

describe("completeJoin（初期設定の完了）", () => {
  const verified = { epoch: entry(1).epoch, inviteHash: HASH_1 };

  it("照合したときの世代とハッシュが今も同じなら、招待を使用済みにして利用中にする", () => {
    const completed = completeJoin(registryOf(entry(1), entry(2)), idOf(1), verified, JOINED);
    expect(completed).toEqual(registryOf(entry(1, { inviteHash: null, joinedAt: JOINED }), entry(2)));
  });

  it("同じ世代ですでに完了していたら、書き換えずに成功として扱う（同時の初期設定で、先に台帳をそろえた側がいたとき）", () => {
    const done = registryOf(entry(1, { inviteHash: null, joinedAt: JOINED }));
    expect(completeJoin(done, idOf(1), verified, "2026-02-01T00:00:00.000Z")).toBe(done);
  });

  it("照合のあとで招待が作り直されていたら（世代が違う）完了しない", () => {
    const renewed = registryOf(entry(1, { inviteHash: HASH_2, epoch: "newepoch00000000" }));
    expect(completeJoin(renewed, idOf(1), verified, JOINED)).toBeNull();
  });

  it("作り直されたあとの世代で完了済みでも、前の世代で照合したものは完了しない", () => {
    const rejoined = registryOf(entry(1, { inviteHash: null, joinedAt: JOINED, epoch: "newepoch00000000" }));
    expect(completeJoin(rejoined, idOf(1), verified, JOINED)).toBeNull();
  });

  it("世代が同じでも、ハッシュが違えば完了しない", () => {
    expect(completeJoin(registryOf(entry(1, { inviteHash: HASH_2 })), idOf(1), verified, JOINED)).toBeNull();
  });

  it("削除中なら完了しない", () => {
    expect(completeJoin(registryOf(entry(1, { removing: true })), idOf(1), verified, JOINED)).toBeNull();
    const removingDone = registryOf(entry(1, { removing: true, inviteHash: null, joinedAt: JOINED }));
    expect(completeJoin(removingDone, idOf(1), verified, JOINED)).toBeNull();
  });

  it("無いIDは null", () => {
    expect(completeJoin(registryOf(entry(1)), idOf(2), verified, JOINED)).toBeNull();
  });
});

describe("startRemoval / finishRemoval（削除）", () => {
  it("削除を始めると、削除中になり、招待も無効になる", () => {
    const started = startRemoval(registryOf(entry(1), entry(2)), idOf(1));
    expect(started).toEqual(registryOf(entry(1, { removing: true, inviteHash: null }), entry(2)));
  });

  it("利用中のものも削除を始められる（いつ使い始めたかは残す）", () => {
    const active = entry(1, { inviteHash: null, joinedAt: JOINED });
    expect(startRemoval(registryOf(active), idOf(1))).toEqual(registryOf({ ...active, removing: true }));
  });

  it("すでに削除中なら、そのまま（やり直しのとき）", () => {
    const removing = registryOf(entry(1, { removing: true, inviteHash: null }));
    expect(startRemoval(removing, idOf(1))).toBe(removing);
  });

  it("無いIDの削除は始められない", () => {
    expect(startRemoval(registryOf(entry(1)), idOf(2))).toBeNull();
  });

  it("削除を終えると台帳から外れ、ほかは残る", () => {
    const registry = registryOf(entry(1, { removing: true, inviteHash: null }), entry(2));
    expect(finishRemoval(registry, idOf(1))).toEqual(registryOf(entry(2)));
  });

  it("無いIDを外そうとしても、そのまま", () => {
    const registry = registryOf(entry(1));
    expect(finishRemoval(registry, idOf(2))).toBe(registry);
  });
});

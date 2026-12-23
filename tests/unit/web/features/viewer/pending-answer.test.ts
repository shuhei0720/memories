import { describe, expect, it } from "vitest";
import {
  clearPendingAnswer,
  loadPendingAnswer,
  savePendingAnswer,
} from "../../../../../src/web/features/viewer/pending-answer";

function memoryStorage(): Pick<Storage, "getItem" | "setItem" | "removeItem"> & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  };
}

const brokenStorage: Pick<Storage, "getItem" | "setItem" | "removeItem"> = {
  getItem: () => {
    throw new Error("denied");
  },
  setItem: () => {
    throw new Error("denied");
  },
  removeItem: () => {
    throw new Error("denied");
  },
};

const PENDING = { choice: 1, label: "いいえ", answeredAt: "2026-03-05T11:31:05.000Z" };
const ANSWERS = ["はい", "いいえ"];

describe("まだ送れていない回答の控え", () => {
  it("保存した控えを、そのまま読み出せる", () => {
    const storage = memoryStorage();
    savePendingAnswer(storage, PENDING);
    expect(loadPendingAnswer(storage, ANSWERS)).toEqual(PENDING);
  });

  it("控えがなければ null", () => {
    expect(loadPendingAnswer(memoryStorage(), ANSWERS)).toBeNull();
  });

  it("消したあとは読み出せない", () => {
    const storage = memoryStorage();
    savePendingAnswer(storage, PENDING);
    clearPendingAnswer(storage);
    expect(loadPendingAnswer(storage, ANSWERS)).toBeNull();
  });

  it("答えのボタンが作り直されて文言が変わっていたら、控えを使わない", () => {
    const storage = memoryStorage();
    savePendingAnswer(storage, PENDING);
    expect(loadPendingAnswer(storage, ["はい", "べつの答え"])).toBeNull();
    expect(loadPendingAnswer(storage, ["はい"])).toBeNull();
  });

  it.each(["", "not json", "null", '{"choice":"1"}', '{"choice":1,"label":"いいえ"}', "[1,2]"])(
    "壊れた控え（%s）は無視する",
    (raw) => {
      const storage = memoryStorage();
      const [key] = (savePendingAnswer(storage, PENDING), [...storage.data.keys()]);
      storage.data.set(key ?? "", raw);
      expect(loadPendingAnswer(storage, ANSWERS)).toBeNull();
    },
  );

  it("端末の保存領域が使えなくても、例外にしない", () => {
    expect(() => savePendingAnswer(brokenStorage, PENDING)).not.toThrow();
    expect(loadPendingAnswer(brokenStorage, ANSWERS)).toBeNull();
    expect(() => clearPendingAnswer(brokenStorage)).not.toThrow();
  });
});

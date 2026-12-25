import { afterEach, describe, expect, it } from "vitest";
import {
  clearPendingAnswer,
  hasPendingAnswer,
  isPendingAnswerFresh,
  loadPendingAnswer,
  pendingAnswerKey,
  savePendingAnswer,
} from "../../../../src/web/lib/pending-answer";
import { setCurrentSpace } from "../../../../src/web/lib/space";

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
/** 控えを残してから10分後。 */
const NOW = new Date("2026-03-05T11:41:05.000Z");
const HOUR_MS = 60 * 60 * 1000;

describe("まだ送れていない回答の控え", () => {
  it("保存した控えを、そのまま読み出せる", () => {
    const storage = memoryStorage();
    savePendingAnswer(storage, PENDING);
    expect(loadPendingAnswer(storage, ANSWERS, NOW)).toEqual(PENDING);
  });

  it("控えがなければ null", () => {
    expect(loadPendingAnswer(memoryStorage(), ANSWERS, NOW)).toBeNull();
  });

  it("消したあとは読み出せない", () => {
    const storage = memoryStorage();
    savePendingAnswer(storage, PENDING);
    clearPendingAnswer(storage);
    expect(loadPendingAnswer(storage, ANSWERS, NOW)).toBeNull();
  });

  it("答えのボタンが作り直されて文言が変わっていたら、控えを使わない", () => {
    const storage = memoryStorage();
    savePendingAnswer(storage, PENDING);
    expect(loadPendingAnswer(storage, ["はい", "べつの答え"], NOW)).toBeNull();
    expect(loadPendingAnswer(storage, ["はい"], NOW)).toBeNull();
  });

  it.each(["", "not json", "null", '{"choice":"1"}', '{"choice":1,"label":"いいえ"}', "[1,2]"])(
    "壊れた控え（%s）は無視する",
    (raw) => {
      const storage = memoryStorage();
      const [key] = (savePendingAnswer(storage, PENDING), [...storage.data.keys()]);
      storage.data.set(key ?? "", raw);
      expect(loadPendingAnswer(storage, ANSWERS, NOW)).toBeNull();
    },
  );

  it("答えてから6時間までの控えは使い、それより古い控えは使わない（昔のリハーサルの答えを、後日送ってしまわないため）", () => {
    const storage = memoryStorage();
    savePendingAnswer(storage, PENDING);
    const answeredAt = new Date(PENDING.answeredAt).getTime();
    expect(loadPendingAnswer(storage, ANSWERS, new Date(answeredAt + 6 * HOUR_MS))).toEqual(PENDING);
    expect(loadPendingAnswer(storage, ANSWERS, new Date(answeredAt + 6 * HOUR_MS + 1))).toBeNull();
  });

  it("日時が読めない控えや、未来の日時の控えは使わない", () => {
    const storage = memoryStorage();
    savePendingAnswer(storage, { ...PENDING, answeredAt: "いつか" });
    expect(loadPendingAnswer(storage, ANSWERS, NOW)).toBeNull();
    savePendingAnswer(storage, { ...PENDING, answeredAt: "2026-03-06T11:31:05.000Z" });
    expect(loadPendingAnswer(storage, ANSWERS, NOW)).toBeNull();
  });

  it("期限の判定は、送り直すたびに使える（開いたままのタブでも、古くなった控えは送らない）", () => {
    const answeredAt = new Date(PENDING.answeredAt).getTime();
    expect(isPendingAnswerFresh(PENDING, new Date(answeredAt))).toBe(true);
    expect(isPendingAnswerFresh(PENDING, new Date(answeredAt + 6 * HOUR_MS))).toBe(true);
    expect(isPendingAnswerFresh(PENDING, new Date(answeredAt + 6 * HOUR_MS + 1))).toBe(false);
  });

  it("控えが残っているかどうかを、答えのボタンや期限に関係なく確かめられる（編集画面で消せるように）", () => {
    const storage = memoryStorage();
    expect(hasPendingAnswer(storage)).toBe(false);
    savePendingAnswer(storage, { ...PENDING, answeredAt: "2020-01-01T00:00:00.000Z" });
    expect(hasPendingAnswer(storage)).toBe(true);
    clearPendingAnswer(storage);
    expect(hasPendingAnswer(storage)).toBe(false);
    expect(hasPendingAnswer(brokenStorage)).toBe(false);
  });

  it("端末の保存領域が使えなくても、例外にしない", () => {
    expect(() => savePendingAnswer(brokenStorage, PENDING)).not.toThrow();
    expect(loadPendingAnswer(brokenStorage, ANSWERS, NOW)).toBeNull();
    expect(() => clearPendingAnswer(brokenStorage)).not.toThrow();
  });
});

describe("控えの保存名（スペースごとに分ける）", () => {
  const SPACE_ID = "abcdefghij012345";
  const OTHER_ID = "zyxwvutsrq987654";

  afterEach(() => {
    setCurrentSpace(null);
  });

  it("管理者のスペースは、これまでの名前のまま", () => {
    expect(pendingAnswerKey(null)).toBe("special-page:pending-answer");
  });

  it("メンバーのスペースは、IDの入った名前", () => {
    expect(pendingAnswerKey(SPACE_ID)).toBe(`special-page:pending-answer:${SPACE_ID}`);
  });

  it("控えは、いまのスペースの名前で保存される", () => {
    const storage = memoryStorage();
    savePendingAnswer(storage, PENDING);
    expect([...storage.data.keys()]).toEqual(["special-page:pending-answer"]);

    setCurrentSpace(SPACE_ID);
    savePendingAnswer(storage, PENDING);
    expect([...storage.data.keys()]).toEqual(["special-page:pending-answer", `special-page:pending-answer:${SPACE_ID}`]);
  });

  it("ほかのスペースで残した控えは、読まれない・消されない", () => {
    const storage = memoryStorage();
    setCurrentSpace(SPACE_ID);
    savePendingAnswer(storage, PENDING);

    setCurrentSpace(OTHER_ID);
    expect(hasPendingAnswer(storage)).toBe(false);
    expect(loadPendingAnswer(storage, ANSWERS, NOW)).toBeNull();
    clearPendingAnswer(storage);

    setCurrentSpace(null);
    expect(hasPendingAnswer(storage)).toBe(false);
    expect(loadPendingAnswer(storage, ANSWERS, NOW)).toBeNull();

    setCurrentSpace(SPACE_ID);
    expect(loadPendingAnswer(storage, ANSWERS, NOW)).toEqual(PENDING);
  });
});

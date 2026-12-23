import { z } from "zod";

/** まだサーバーに記録できていない回答。画面を閉じても残し、次に開いたときに送り直す。 */
export type PendingAnswer = { choice: number; label: string; answeredAt: string };

type AnswerStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const STORAGE_KEY = "special-page:pending-answer";

const pendingAnswerSchema = z.object({
  choice: z.number().int().min(0),
  label: z.string().min(1),
  answeredAt: z.string().min(1),
});

/** 控えを端末に残す。保存領域が使えない端末でも、進行は止めない。 */
export function savePendingAnswer(storage: AnswerStorage, pending: PendingAnswer): void {
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(pending));
  } catch {
    // 残せなくても、開いている間の送り直しは続く
  }
}

/**
 * 控えを読み出す。いまの答えのボタン（answers）と文言が合わない控えは使わない
 * （答えのボタンが作り直されたあとに、別の答えとして記録しないため）。
 */
export function loadPendingAnswer(storage: AnswerStorage, answers: readonly string[]): PendingAnswer | null {
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (raw === null) return null;
    const parsed = pendingAnswerSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) return null;
    return answers[parsed.data.choice] === parsed.data.label ? parsed.data : null;
  } catch {
    return null;
  }
}

export function clearPendingAnswer(storage: AnswerStorage): void {
  try {
    storage.removeItem(STORAGE_KEY);
  } catch {
    // 消せなくても、次に開いたときに記録済みなら使われない
  }
}

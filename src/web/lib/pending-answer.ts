import { z } from "zod";
import type { AnswerRecord } from "../../shared/viewing/viewing-api";
import { currentSpaceId } from "./space";

/**
 * まだサーバーに記録できていない回答の控え。閲覧ページが端末に残し、次に開いたときに送り直す。
 * 編集画面からも、同じ端末に残った控え（リハーサルのもの）を確かめて消せる。
 */
export type PendingAnswer = AnswerRecord;

type AnswerStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const STORAGE_KEY = "special-page:pending-answer";

/**
 * 控えの保存名。スペースごとに分ける（同じ端末で、別のスペースのページの答えを送ってしまわないため）。
 * 管理者のスペース（null）は、これまでの名前のまま。
 */
export function pendingAnswerKey(spaceId: string | null): string {
  return spaceId === null ? STORAGE_KEY : `${STORAGE_KEY}:${spaceId}`;
}

const currentKey = () => pendingAnswerKey(currentSpaceId());
/** 控えを使う期限。これより前に答えたものは送らない（昔のリハーサルの答えを、後日送ってしまわないため）。 */
const MAX_AGE_MS = 6 * 60 * 60 * 1000;
/** 端末の時計のずれとして許す幅。これを超えて未来の日時の控えは使わない。 */
const CLOCK_SKEW_MS = 5 * 60 * 1000;

const pendingAnswerSchema: z.ZodType<PendingAnswer> = z.object({
  choice: z.number().int().min(0),
  label: z.string().min(1),
  answeredAt: z.string().min(1),
});

/** この端末の保存領域。使えない端末（設定で無効など）では null。 */
export function pendingAnswerStorage(): AnswerStorage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** 控えを端末に残す。保存領域が使えない端末でも、進行は止めない。 */
export function savePendingAnswer(storage: AnswerStorage, pending: PendingAnswer): void {
  try {
    storage.setItem(currentKey(), JSON.stringify(pending));
  } catch {
    // 残せなくても、開いている間の送り直しは続く
  }
}

/** 控えがまだ送ってよい新しさかどうか。日時が読めないものは古いものとして扱う。 */
export function isPendingAnswerFresh(pending: PendingAnswer, now: Date): boolean {
  const ageMs = now.getTime() - new Date(pending.answeredAt).getTime();
  return ageMs >= -CLOCK_SKEW_MS && ageMs <= MAX_AGE_MS;
}

/**
 * 控えを読み出す。次の控えは使わない。
 * - いまの答えのボタン（answers）と文言が合わない（答えのボタンが作り直されたあとに、別の答えとして記録しないため）
 * - 答えてから時間が経ちすぎている・日時が読めない
 */
export function loadPendingAnswer(storage: AnswerStorage, answers: readonly string[], now: Date): PendingAnswer | null {
  try {
    const raw = storage.getItem(currentKey());
    if (raw === null) return null;
    const parsed = pendingAnswerSchema.safeParse(JSON.parse(raw));
    if (!parsed.success || !isPendingAnswerFresh(parsed.data, now)) return null;
    return answers[parsed.data.choice] === parsed.data.label ? parsed.data : null;
  } catch {
    return null;
  }
}

/** 控えが残っているかどうか（中身が使えるかどうかは問わない）。 */
export function hasPendingAnswer(storage: AnswerStorage): boolean {
  try {
    return storage.getItem(currentKey()) !== null;
  } catch {
    return false;
  }
}

export function clearPendingAnswer(storage: AnswerStorage): void {
  try {
    storage.removeItem(currentKey());
  } catch {
    // 消せなくても、次に開いたときに記録済みなら使われない
  }
}

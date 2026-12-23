import type { AnswerRecord } from "../../../shared/viewing/viewing-api";
import { ApiError } from "../../lib/api/http";
import { sendAnswer } from "./viewer-api";

/** 送り直すまでの待ち時間。合計で約1分ねばる（電波の悪い場所でも記録を残せるように）。 */
const RETRY_DELAYS_MS = [1000, 3000, 6000, 10000, 20000, 30000];

/**
 * 回答を送る。通信の失敗や一時的なエラーは間隔をあけて送り直す
 * （記録されるのは最初の一回だけなので、送り直しても結果は変わらない）。
 * 記録できなかったときは null を返す。画面の進行はこの結果を待たない。
 */
export async function submitAnswer(choice: number): Promise<AnswerRecord | null> {
  for (let attempt = 0; ; attempt++) {
    try {
      return (await sendAnswer(choice)).answer;
    } catch (cause) {
      const retryable = !(cause instanceof ApiError) || cause.status >= 500 || cause.status === 429;
      const delay = RETRY_DELAYS_MS[attempt];
      if (!retryable || delay === undefined) return null;
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
}

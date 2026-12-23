import type { AnswerRecord, AnswerResponse } from "../../../shared/viewing/viewing-api";
import { ApiError } from "../../lib/api/http";

/** 送り直すまでの待ち時間。使い切ったあとは MAX_DELAY_MS おきに、送れるまで続ける。 */
const RETRY_DELAYS_MS = [1000, 2000, 4000, 8000];
const MAX_DELAY_MS = 15000;

export type DeliveryResult =
  | { status: "recorded"; answer: AnswerRecord }
  /** サーバーが受け付けなかった（合言葉が変わった・非公開になった・選択肢がなくなった）。送り直しても変わらない。 */
  | { status: "rejected"; httpStatus: number }
  | { status: "cancelled" };

type Deps = {
  send: (choice: number) => Promise<AnswerResponse>;
  /** 次に送り直すまで待つ。電波が戻ったときなどに早く切り上げてよい。 */
  wait: (ms: number) => Promise<void>;
  isCancelled: () => boolean;
  /** 送信に失敗し、送り直しを待ちはじめるときに呼ぶ。 */
  onRetry?: () => void;
};

/**
 * 回答を、記録できるまで送り続ける。通信の失敗や一時的なエラーは、間隔を広げながら回数の上限なく送り直す
 * （記録されるのは最初の一回だけなので、送り直しても結果は変わらない）。
 */
export async function deliverAnswer(choice: number, deps: Deps): Promise<DeliveryResult> {
  for (let attempt = 0; ; attempt++) {
    if (deps.isCancelled()) return { status: "cancelled" };
    try {
      return { status: "recorded", answer: (await deps.send(choice)).answer };
    } catch (cause) {
      if (cause instanceof ApiError && cause.status < 500 && cause.status !== 429) {
        return { status: "rejected", httpStatus: cause.status };
      }
      deps.onRetry?.();
      await deps.wait(RETRY_DELAYS_MS[attempt] ?? MAX_DELAY_MS);
    }
  }
}

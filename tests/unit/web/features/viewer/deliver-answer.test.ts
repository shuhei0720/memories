import { describe, expect, it } from "vitest";
import type { AnswerResponse } from "../../../../../src/shared/viewing/viewing-api";
import { deliverAnswer } from "../../../../../src/web/features/viewer/deliver-answer";
import { ApiError, NetworkError } from "../../../../../src/web/lib/api/http";

const RECORDED: AnswerResponse = { answer: { choice: 0, label: "はい", answeredAt: "2026-03-05T11:31:05.000Z" } };

function apiError(status: number, code = "unknown"): ApiError {
  return new ApiError(status, code, { code, message: "x" });
}

/** 決めた順に失敗し、最後に成功する送信。 */
function sender(failures: unknown[]) {
  const sent: number[] = [];
  const send = async (choice: number) => {
    sent.push(choice);
    const failure = failures.shift();
    if (failure !== undefined) throw failure;
    return RECORDED;
  };
  return { send, sent };
}

function deps(failures: unknown[]) {
  const { send, sent } = sender(failures);
  const waits: number[] = [];
  let retries = 0;
  return {
    sent,
    waits,
    retries: () => retries,
    deps: {
      send,
      wait: async (ms: number) => void waits.push(ms),
      isCancelled: () => false,
      onRetry: () => void (retries += 1),
    },
  };
}

describe("回答の送信", () => {
  it("送れたら、サーバーが返した記録を返す", async () => {
    const t = deps([]);
    await expect(deliverAnswer(1, t.deps)).resolves.toEqual({ status: "recorded", answer: RECORDED.answer });
    expect(t.sent).toEqual([1]);
    expect(t.retries()).toBe(0);
  });

  it("通信の失敗は、間隔を広げながら送り直す", async () => {
    const t = deps([new NetworkError(), new NetworkError(), new NetworkError()]);
    await expect(deliverAnswer(0, t.deps)).resolves.toMatchObject({ status: "recorded" });
    expect(t.sent).toHaveLength(4);
    expect(t.waits).toEqual([1000, 2000, 4000]);
    expect(t.retries()).toBe(3);
  });

  it("回数の上限なく送り直し、間隔は15秒より長くしない", async () => {
    const t = deps(Array.from({ length: 30 }, () => new NetworkError()));
    await expect(deliverAnswer(0, t.deps)).resolves.toMatchObject({ status: "recorded" });
    expect(t.sent).toHaveLength(31);
    expect(Math.max(...t.waits)).toBe(15000);
    expect(t.waits.at(-1)).toBe(15000);
  });

  it.each([500, 503, 429])("一時的なエラー（%i）は送り直す", async (status) => {
    const t = deps([apiError(status)]);
    await expect(deliverAnswer(0, t.deps)).resolves.toMatchObject({ status: "recorded" });
    expect(t.sent).toHaveLength(2);
  });

  it.each([
    [400, "invalid_choice"],
    [401, "locked"],
    [404, "not_found"],
  ])("このアプリが返した「受け付けられない」（%i %s）は、送り直さずに rejected を返す", async (status, code) => {
    const t = deps([apiError(status, code)]);
    await expect(deliverAnswer(0, t.deps)).resolves.toEqual({ status: "rejected", code });
    expect(t.sent).toHaveLength(1);
    expect(t.waits).toEqual([]);
  });

  it.each([400, 403, 408])(
    "このアプリのものではない 4xx（%i。公衆Wi-Fiの認証画面など）は、受け付けられないと決めつけずに送り直す",
    async (status) => {
      const t = deps([apiError(status)]);
      await expect(deliverAnswer(0, t.deps)).resolves.toMatchObject({ status: "recorded" });
      expect(t.sent).toHaveLength(2);
    },
  );

  it("画面を離れたら、送り直しをやめる", async () => {
    const { send, sent } = sender([new NetworkError(), new NetworkError()]);
    let cancelled = false;
    const result = await deliverAnswer(0, {
      send,
      wait: async () => void (cancelled = true),
      isCancelled: () => cancelled,
    });
    expect(result).toEqual({ status: "cancelled" });
    expect(sent).toHaveLength(1);
  });
});

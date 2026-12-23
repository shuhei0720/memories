import { expect } from "vitest";
import type { AnswerStatus } from "../../../src/shared/viewing/viewing-api";
import { TEST_PASSPHRASE } from "../../support/api-credentials";
import { TestClient } from "./client";

/** 閲覧まわりの結合テストの共通操作。slug は本文でだけ送る（docs/rules/security.md）。 */

export function openView(client: TestClient, slug: string, preview?: boolean): Promise<Response> {
  return client.post("/api/view/open", { json: preview === undefined ? { slug } : { slug, preview } });
}

export function unlockView(client: TestClient, slug: string, passphrase: string): Promise<Response> {
  return client.post("/api/view/unlock", { json: { slug, passphrase } });
}

/** 合言葉を通して閲覧Cookieを得た閲覧者のブラウザを返す。 */
export async function unlockedViewer(slug: string, passphrase = TEST_PASSPHRASE): Promise<TestClient> {
  const viewer = new TestClient();
  const response = await unlockView(viewer, slug, passphrase);
  expect(response.status).toBe(200);
  expect(viewer.cookies.has("mem_view")).toBe(true);
  return viewer;
}

/** 編集者として、記録されている回答を確認する。 */
export async function recordedAnswer(owner: TestClient): Promise<AnswerStatus["answer"]> {
  const response = await owner.get("/api/answer");
  expect(response.status).toBe(200);
  return (await response.json<AnswerStatus>()).answer;
}

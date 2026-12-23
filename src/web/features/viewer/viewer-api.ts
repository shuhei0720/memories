import type { AnswerResponse, ViewContent, ViewInfo } from "../../../shared/viewing/viewing-api";
import { api } from "../../lib/api/http";

// slug は本文でだけ送る（docs/rules/security.md: Worker が受けるURLに載せない）

export function openView(slug: string, preview: boolean): Promise<ViewInfo> {
  return api<ViewInfo>("/api/view/open", { method: "POST", json: preview ? { slug, preview: true } : { slug } });
}

export function unlockView(slug: string, passphrase: string): Promise<ViewInfo> {
  return api<ViewInfo>("/api/view/unlock", { method: "POST", json: { slug, passphrase } });
}

export function getViewContent(): Promise<ViewContent> {
  return api<ViewContent>("/api/view/content");
}

/** 回答を送る。画面を閉じた直後でも届くよう、送信を続けさせる。 */
export function sendAnswer(choice: number): Promise<AnswerResponse> {
  return api<AnswerResponse>("/api/view/answer", { method: "POST", json: { choice }, keepalive: true });
}

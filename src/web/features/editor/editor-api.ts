import type { UploadedMedia } from "../../../shared/media/media-api";
import type { MediaKind } from "../../../shared/media/media-rules";
import type {
  AccessRequest,
  AccessResponse,
  EditorPage,
  PublishedResponse,
  SaveContentResponse,
  SlugResponse,
} from "../../../shared/page/page-api";
import type { PageContent } from "../../../shared/page/page-content";
import type { AnswerStatus } from "../../../shared/viewing/viewing-api";
import { api, ApiError } from "../../lib/api/http";
import { mediaSrc } from "../../lib/media-src";

export function getPage(): Promise<EditorPage> {
  return api<EditorPage>("/api/page");
}

export function saveContent(baseRevision: number, content: PageContent): Promise<SaveContentResponse> {
  return api<SaveContentResponse>("/api/page/content", { method: "PUT", json: { baseRevision, content } });
}

export function updateAccess(request: AccessRequest): Promise<AccessResponse> {
  return api<AccessResponse>("/api/page/access", { method: "PUT", json: request });
}

export function setPublished(published: boolean): Promise<PublishedResponse> {
  return api<PublishedResponse>("/api/page/published", { method: "PUT", json: { published } });
}

export function regenerateSlug(): Promise<SlugResponse> {
  return api<SlugResponse>("/api/page/slug", { method: "POST" });
}

/** 写真・音楽の保存が、スペースの上限（数・大きさの合計）で断られたか。通信の失敗と区別して伝える。 */
export function isStorageFull(cause: unknown): boolean {
  return cause instanceof ApiError && cause.code === "storage_full";
}

export const STORAGE_FULL_MESSAGE =
  "保存できる写真・音楽の数か大きさの上限に達しました。ページで使っていない写真や音楽をはずすと、空きができます。はずしても変わらないときは、1日ほどおいてから、もう一度お試しください。";

/** メディアを送る。blob.type が Content-Type になる。写真以外は width・height に 0 を渡す。 */
export function uploadMedia(kind: MediaKind, blob: Blob, width: number, height: number): Promise<UploadedMedia> {
  const query = new URLSearchParams({ kind, width: String(width), height: String(height) });
  return api<UploadedMedia>(`/api/media?${query.toString()}`, { method: "POST", body: blob });
}

export function deleteMedia(id: string): Promise<void> {
  return api<void>(`/api/media/${id}`, { method: "DELETE" });
}

/** 存在の確認を同時に送る本数。 */
const CHECK_CONCURRENCY = 6;
/** 存在の確認を1件あたり待つ上限。応答が来なければ、確かめられなかったものとして扱う。 */
const CHECK_TIMEOUT_MS = 5000;
/** 存在の確認の全体を待つ上限。過ぎたら、残りは確かめられなかったものとして扱う。 */
const CHECK_TOTAL_TIMEOUT_MS = 12_000;

/**
 * 渡したメディアのうち、保存先にもう無いものを返す（ほかの端末で削除された写真・音楽）。
 * 確かめられなかったものは「ある」とみなす（通信の失敗で、あるものを外してしまわないため）。
 */
export async function findMissingMedia(ids: readonly string[]): Promise<string[]> {
  const queue = [...ids];
  const missing = new Set<string>();
  const deadline = performance.now() + CHECK_TOTAL_TIMEOUT_MS;
  const check = async () => {
    for (let id = queue.shift(); id !== undefined; id = queue.shift()) {
      if (performance.now() > deadline) return;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), CHECK_TIMEOUT_MS);
      try {
        // 先頭の1バイトだけ求める。ブラウザに残っている写しではなく、保存先に確かめる
        const response = await fetch(mediaSrc(id), {
          headers: { Range: "bytes=0-0" },
          credentials: "same-origin",
          cache: "no-store",
          signal: controller.signal,
        });
        await response.body?.cancel();
        if (response.status === 404) missing.add(id);
      } catch {
        // 確かめられなかったもの（通信の失敗・時間切れ）は、あるものとして扱う
      } finally {
        clearTimeout(timer);
      }
    }
  };
  await Promise.all(Array.from({ length: CHECK_CONCURRENCY }, check));
  return ids.filter((id) => missing.has(id));
}

export function getAnswer(): Promise<AnswerStatus> {
  return api<AnswerStatus>("/api/answer");
}

export function resetAnswer(): Promise<void> {
  return api<void>("/api/answer", { method: "DELETE" });
}

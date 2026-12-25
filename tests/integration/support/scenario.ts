import { env } from "cloudflare:workers";
import { expect } from "vitest";
import type { UploadedMedia } from "../../../src/shared/media/media-api";
import type { MediaKind } from "../../../src/shared/media/media-rules";
import type { AccessRequest, AccessResponse, EditorPage, SaveContentResponse } from "../../../src/shared/page/page-api";
import type { PageContent } from "../../../src/shared/page/page-content";
import { issueViewerSession } from "../../../src/worker/features/auth/auth.service";
import { TEST_HINT, TEST_PASSPHRASE, TEST_PROOF, TEST_SALT } from "../../support/api-credentials";
import { sampleContent, sampleMoment } from "../../support/sample-content";
import { sampleAudioBytes, sampleJpegBytes } from "../../support/sample-media";
import { TestClient } from "./client";
import { STORAGE_KEYS } from "./storage-keys";

/** 初期設定を済ませた編集者のブラウザを返す。 */
export async function setUpOwner(proof = TEST_PROOF, salt = TEST_SALT): Promise<TestClient> {
  const owner = new TestClient();
  const response = await owner.post("/api/auth/setup", { json: { salt, proof } });
  expect(response.status).toBe(201);
  return owner;
}

export async function getPage(owner: TestClient): Promise<EditorPage> {
  const response = await owner.get("/api/page");
  expect(response.status).toBe(200);
  return response.json<EditorPage>();
}

/** 現在の revision を基準に内容を保存する。 */
export async function saveContent(owner: TestClient, content: PageContent): Promise<SaveContentResponse> {
  const { revision } = await getPage(owner);
  const response = await owner.put("/api/page/content", { json: { baseRevision: revision, content } });
  expect(response.status).toBe(200);
  return response.json<SaveContentResponse>();
}

export async function setAccess(owner: TestClient, access: AccessRequest): Promise<AccessResponse> {
  const response = await owner.put("/api/page/access", { json: access });
  expect(response.status).toBe(200);
  return response.json<AccessResponse>();
}

export async function setPublished(owner: TestClient, published: boolean): Promise<void> {
  const response = await owner.put("/api/page/published", { json: { published } });
  expect(response.status).toBe(200);
}

export async function regenerateSlug(owner: TestClient): Promise<string> {
  const response = await owner.post("/api/page/slug");
  expect(response.status).toBe(200);
  return (await response.json<{ slug: string }>()).slug;
}

export type UploadInput = {
  kind?: string;
  contentType?: string;
  bytes?: Uint8Array<ArrayBuffer>;
  width?: string | number;
  height?: string | number;
  /** false にすると Content-Length を付けない。 */
  withContentLength?: boolean;
};

/** メディアをアップロードし、応答をそのまま返す（失敗系の確認用）。 */
export function sendUpload(client: TestClient, input: UploadInput = {}): Promise<Response> {
  const bytes = input.bytes ?? sampleJpegBytes();
  const query = new URLSearchParams({ kind: input.kind ?? "image" });
  if (input.width !== undefined) query.set("width", String(input.width));
  if (input.height !== undefined) query.set("height", String(input.height));
  const headers: Record<string, string> = { "Content-Type": input.contentType ?? "image/jpeg" };
  if (input.withContentLength !== false) headers["Content-Length"] = String(bytes.byteLength);
  return client.post(`/api/media?${query.toString()}`, { body: bytes, headers });
}

export async function uploadJpeg(owner: TestClient, bytes = sampleJpegBytes()): Promise<UploadedMedia> {
  const response = await sendUpload(owner, { bytes, width: 1200, height: 800 });
  expect(response.status).toBe(201);
  return response.json<UploadedMedia>();
}

export async function uploadAudio(owner: TestClient, bytes = sampleAudioBytes()): Promise<UploadedMedia> {
  const kind: MediaKind = "audio";
  const response = await sendUpload(owner, { kind, contentType: "audio/mpeg", bytes });
  expect(response.status).toBe(201);
  return response.json<UploadedMedia>();
}

export type PreparedPage = {
  owner: TestClient;
  slug: string;
  /** ページの写真として参照されているメディア。 */
  mediaId: string;
  mediaBytes: Uint8Array<ArrayBuffer>;
  content: PageContent;
};

/**
 * 写真1枚つきの内容を保存したページを用意する。
 * passphrase: 文字列=その合言葉つき / null=合言葉なし。published: 公開するか（既定は公開）。
 */
export async function preparePage(options: PageOptions = {}): Promise<PreparedPage> {
  return preparePageFor(await setUpOwner(), options);
}

export type PageOptions = { passphrase?: string | null; published?: boolean; content?: Partial<PageContent> };

/** すでにログインしている編集者（管理者でもメンバーでも）のスペースに、同じページを用意する。 */
export async function preparePageFor(owner: TestClient, options: PageOptions = {}): Promise<PreparedPage> {
  const mediaBytes = sampleJpegBytes();
  const media = await uploadJpeg(owner, mediaBytes);
  const content = sampleContent({ moments: [sampleMoment({ mediaId: media.id })], ...options.content });
  await saveContent(owner, content);

  const passphrase = options.passphrase === undefined ? TEST_PASSPHRASE : options.passphrase;
  if (passphrase !== null) await setAccess(owner, { passphrase, hint: TEST_HINT });
  if (options.published !== false) await setPublished(owner, true);

  const { slug } = await getPage(owner);
  return { owner, slug, mediaId: media.id, mediaBytes, content };
}

/** 現在のページの gateId（保存文書から読む）。 */
export async function currentGateId(): Promise<string> {
  const doc = await (await env.BUCKET.get(STORAGE_KEYS.pageDoc))?.json<{ gateId: string }>();
  if (doc === undefined) throw new Error("ページ文書が保存されていない");
  return doc.gateId;
}

/**
 * 閲覧Cookieを持つ閲覧者のブラウザを返す。閲覧API（viewing）は通さず、
 * 指定した gateId（省略時は現在のページのもの）に結び付いた閲覧トークンを直接発行する。
 */
export async function viewerWithToken(options: { gateId?: string; issuedAt?: Date } = {}): Promise<TestClient> {
  const gateId = options.gateId ?? (await currentGateId());
  const session = await issueViewerSession(env.BUCKET, gateId, options.issuedAt ?? new Date());
  const viewer = new TestClient();
  viewer.cookies.set("mem_view", session.token);
  return viewer;
}

/** 回答の記録を保存先に直接置く（回答APIは viewing の担当なので、ここでは呼ばない）。 */
export async function seedAnswer(): Promise<void> {
  const record = { schemaVersion: 1, choice: 0, label: "はい", answeredAt: "2026-01-01T00:00:00.000Z" };
  await env.BUCKET.put(STORAGE_KEYS.answer, JSON.stringify(record));
}

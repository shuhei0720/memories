import { OTHER_PASSPHRASE, TEST_HINT, TEST_PROOF } from "../../support/api-credentials";
import { sampleContent } from "../../support/sample-content";
import { sampleJpegBytes } from "../../support/sample-media";
import type { SendOptions } from "./client";

/**
 * docs/rules/security.md: 編集者専用のルートの一覧。ルートを足したら、この表にも足すこと。
 * 認可のテスト（owner-only.test.ts）と、スペースをまたぐ分離のテスト（spaces-isolation.test.ts）が使う。
 */

/** リクエストを組み立てるのに要る、相手のスペースの値。 */
export type OwnerOnlyTarget = {
  /** ページが参照していない（削除できる）メディア。 */
  spareMediaId: string;
  revision: number;
};

export type OwnerOnlyRoute = {
  name: string;
  method: "GET" | "POST" | "PUT" | "DELETE";
  path: (target: OwnerOnlyTarget) => string;
  options?: (target: OwnerOnlyTarget) => SendOptions;
};

const jpeg = sampleJpegBytes();

/** どのスペースにもある、編集者専用のルート（メンバーのスペースでは、前に /m/<ID> が付く）。 */
export const OWNER_ONLY_ROUTES: OwnerOnlyRoute[] = [
  { name: "GET /api/page", method: "GET", path: () => "/api/page" },
  {
    name: "PUT /api/page/content",
    method: "PUT",
    path: () => "/api/page/content",
    options: ({ revision }) => ({ json: { baseRevision: revision, content: sampleContent({ moments: [] }) } }),
  },
  {
    name: "PUT /api/page/access",
    method: "PUT",
    path: () => "/api/page/access",
    options: () => ({ json: { passphrase: OTHER_PASSPHRASE, hint: TEST_HINT } }),
  },
  {
    name: "PUT /api/page/published",
    method: "PUT",
    path: () => "/api/page/published",
    options: () => ({ json: { published: false } }),
  },
  { name: "POST /api/page/slug", method: "POST", path: () => "/api/page/slug" },
  {
    name: "POST /api/media",
    method: "POST",
    path: () => "/api/media?kind=image&width=100&height=100",
    options: () => ({ body: jpeg, headers: { "Content-Type": "image/jpeg", "Content-Length": String(jpeg.byteLength) } }),
  },
  { name: "DELETE /api/media/:id", method: "DELETE", path: ({ spareMediaId }) => `/api/media/${spareMediaId}` },
  { name: "GET /api/answer", method: "GET", path: () => "/api/answer" },
  { name: "DELETE /api/answer", method: "DELETE", path: () => "/api/answer" },
];

/** 管理者専用のルート（管理者のスペースにだけある）。spaceId は、操作の対象にするメンバーのスペース。 */
export const adminOnlyRoutes = (spaceId: string): OwnerOnlyRoute[] => [
  { name: "GET /api/spaces", method: "GET", path: () => "/api/spaces" },
  { name: "POST /api/spaces", method: "POST", path: () => "/api/spaces", options: () => ({ json: { label: "追加の人" } }) },
  {
    name: "POST /api/spaces/:id/invite",
    method: "POST",
    path: () => `/api/spaces/${spaceId}/invite`,
    options: () => ({ json: { proof: TEST_PROOF } }),
  },
  {
    name: "POST /api/spaces/:id/removal",
    method: "POST",
    path: () => `/api/spaces/${spaceId}/removal`,
    options: () => ({ json: { proof: TEST_PROOF } }),
  },
];

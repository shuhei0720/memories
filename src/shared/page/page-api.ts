import { z } from "zod";
import { PAGE_LIMITS, pageContentSchema, type PageContent } from "./page-content";

/** 編集画面が受け取るページの状態（`GET /api/page`）。合言葉そのものやそのハッシュは含めない。 */
export type EditorPage = {
  revision: number;
  slug: string;
  published: boolean;
  passphraseSet: boolean;
  passphraseHint: string;
  content: PageContent;
  updatedAt: string;
};

export const saveContentRequestSchema = z.object({
  baseRevision: z.number().int().min(0),
  content: pageContentSchema,
});
export type SaveContentRequest = z.infer<typeof saveContentRequestSchema>;
export type SaveContentResponse = { revision: number; updatedAt: string };

/** passphrase: 省略=今のまま、null=合言葉なしにする、文字列=その合言葉にする。 */
export const accessRequestSchema = z.object({
  passphrase: z.string().max(PAGE_LIMITS.passphrase).nullable().optional(),
  hint: z.string().max(PAGE_LIMITS.passphraseHint),
});
export type AccessRequest = z.infer<typeof accessRequestSchema>;
export type AccessResponse = { passphraseSet: boolean; passphraseHint: string };

export const publishedRequestSchema = z.object({ published: z.boolean() });
export type PublishedRequest = z.infer<typeof publishedRequestSchema>;
export type PublishedResponse = { published: boolean };

export type SlugResponse = { slug: string };

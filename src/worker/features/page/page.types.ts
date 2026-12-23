import { z } from "zod";
import { pageContentSchema } from "../../../shared/page/page-content";

/** 合言葉の保存形式。hash = SHA-256(salt + ":" + 正規化済みの合言葉) の16進。合言葉そのものは保存しない。 */
const passphraseRecordSchema = z.object({ salt: z.string().min(1), hash: z.string().regex(/^[0-9a-f]{64}$/) });
export type PassphraseRecord = z.infer<typeof passphraseRecordSchema>;

/** `page/doc.json` の形（docs/rules/storage.md）。 */
export const pageDocSchema = z.object({
  schemaVersion: z.literal(1),
  /** 内容保存のたびに +1（楽観ロック）。 */
  revision: z.number().int().min(0),
  /** 秘密URLの一部。 */
  slug: z.string().min(1),
  /** 合言葉・slug の変更で作り直す。発行済みの閲覧トークンの失効に使う。 */
  gateId: z.string().min(1),
  published: z.boolean(),
  passphrase: passphraseRecordSchema.nullable(),
  passphraseHint: z.string(),
  content: pageContentSchema,
  updatedAt: z.string(),
});
export type PageDoc = z.infer<typeof pageDocSchema>;

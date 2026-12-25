import { z } from "zod";
import { SPACE_ID_PATTERN, SPACE_LIMITS } from "../../../shared/spaces/space-rules";

/** 認証の世代。招待を作る・作り直すたびにサーバーが作る乱数（docs/rules/storage.md）。 */
export const EPOCH_LENGTH = 16;
const EPOCH_PATTERN = new RegExp(`^[a-z0-9]{${EPOCH_LENGTH}}$`);

const SHA256_HEX_PATTERN = /^[0-9a-f]{64}$/;

/** 台帳の1件（メンバーのスペース1つ）。 */
export const spaceEntrySchema = z.object({
  id: z.string().regex(SPACE_ID_PATTERN),
  /** 管理者が付けた名前（メモ）。 */
  label: z.string().min(1).max(SPACE_LIMITS.label),
  createdAt: z.string().min(1),
  /** いま有効な認証の世代。この世代の保存先にある認証情報だけが有効。 */
  epoch: z.string().regex(EPOCH_PATTERN),
  /** 招待コードの SHA-256（16進）。使われたら null。招待コードそのものは保存しない。 */
  inviteHash: z.string().regex(SHA256_HEX_PATTERN).nullable(),
  /** 初期設定（パスワードの決定）が済んだ日時。 */
  joinedAt: z.string().min(1).nullable(),
  /** 削除を始めた（消し切るまで台帳に残す）。 */
  removing: z.boolean(),
});

/** メンバーの台帳（`admin/spaces.json`）。 */
export const spaceRegistrySchema = z.object({
  schemaVersion: z.literal(1),
  spaces: z.array(spaceEntrySchema),
});

export type SpaceEntry = z.infer<typeof spaceEntrySchema>;
export type SpaceRegistry = z.infer<typeof spaceRegistrySchema>;

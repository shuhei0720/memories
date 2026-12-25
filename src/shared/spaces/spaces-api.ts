import { z } from "zod";
import { setupRequestSchema } from "../auth/auth-api";
import { INVITE_INPUT_MAX_LENGTH, SPACE_LIMITS } from "./space-rules";

/** 招待した人（メンバーのスペース）の状態。 */
export type SpaceState =
  /** 招待リンクを渡したが、まだパスワードが決まっていない。 */
  | "invited"
  | "active"
  /** 削除を始めたが、消し切れていない（やり直せる）。 */
  | "removing";

/** 管理者の画面に出す、招待した人の1件。秘密値（招待コードのハッシュ・認証の世代）は含めない。 */
export type SpaceSummary = { id: string; label: string; createdAt: string; state: SpaceState };

/** `GET /api/spaces` の応答。 */
export type SpaceList = { spaces: SpaceSummary[]; limit: number };

/** `POST /api/spaces`・`POST /api/spaces/:id/invite` の応答。invite は、この応答でだけ返す招待コード。 */
export type InviteResponse = { space: SpaceSummary; invite: string };

/** 制御文字（改行・NUL など）。名前には使えない。 */
const CONTROL_CHARACTER = /\p{Cc}/u;

/** 目に見える文字（空白・制御文字・ゼロ幅などの書式文字のどれでもないもの）。名前に1つは要る。 */
const VISIBLE_CHARACTER = /[^\p{Z}\p{C}]/u;

/** `POST /api/spaces` の本文。名前は、一覧で見分けられるもの（見えない文字だけ・改行入りは受け付けない）。 */
export const createSpaceRequestSchema = z.object({
  label: z
    .string()
    .trim()
    .min(1)
    .max(SPACE_LIMITS.label)
    .refine((label) => !CONTROL_CHARACTER.test(label) && VISIBLE_CHARACTER.test(label)),
});
export type CreateSpaceRequest = z.infer<typeof createSpaceRequestSchema>;

/**
 * メンバーの初期設定（`POST /m/<ID>/api/auth/setup`）の本文。招待コードは必須。
 * 形式の検査はここでは行わない（形式違いも「使えない招待」として同じ応答にするため、service が判定する）。
 */
export const joinRequestSchema = setupRequestSchema.extend({ invite: z.string().min(1).max(INVITE_INPUT_MAX_LENGTH) });
export type JoinRequest = z.infer<typeof joinRequestSchema>;

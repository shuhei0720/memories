import { z } from "zod";
import type { PageContent } from "../page/page-content";

/**
 * 閲覧URLを開いたときの状態（`POST /api/view/open`）。locked のときは内容に関する情報を一切含めない。
 * preview は、編集者がプレビューとして開いたときだけ true（このとき回答は記録されない）。
 */
export type ViewInfo = { state: "locked"; hint: string } | { state: "open"; preview: boolean };

/** slug は Worker が受けるURLに載せず、必ず本文で送る（アクセスログに残さないため）。 */
const slugSchema = z.string().min(1).max(100);

export const openRequestSchema = z.object({ slug: slugSchema, preview: z.boolean().optional() });
export type OpenRequest = z.infer<typeof openRequestSchema>;

export const unlockRequestSchema = z.object({ slug: slugSchema, passphrase: z.string().max(200) });
export type UnlockRequest = z.infer<typeof unlockRequestSchema>;

/** 回答の記録。choice は content.question.answers の番号、label はその時点の文言。 */
export type AnswerRecord = { choice: number; label: string; answeredAt: string };

export type ViewContent = { content: PageContent; answer: AnswerRecord | null };

export const answerRequestSchema = z.object({ choice: z.number().int().min(0) });
export type AnswerRequest = z.infer<typeof answerRequestSchema>;
export type AnswerResponse = { answer: AnswerRecord };

/** 編集者が回答を確認するための応答（`GET /api/answer`）。 */
export type AnswerStatus = { answer: AnswerRecord | null };

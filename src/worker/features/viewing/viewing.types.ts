import { z } from "zod";

/** `page/answer.json` の形（docs/rules/storage.md）。回答の記録。最初の一回だけ作られる。 */
export const answerDocSchema = z.object({
  schemaVersion: z.literal(1),
  /** 選んだ答えの番号。 */
  choice: z.number().int().min(0),
  /** 答えた時点の文言（あとで文言を編集しても、記録は変わらない）。 */
  label: z.string(),
  answeredAt: z.string(),
});
export type AnswerDoc = z.infer<typeof answerDocSchema>;

/** `page/unlock-attempts.json` の形。合言葉の試行回数の窓。gateId は、どの合言葉に対する記録かを表す。 */
export const unlockAttemptsDocSchema = z.object({
  schemaVersion: z.literal(1),
  gateId: z.string().min(1),
  windowStartedAt: z.number(),
  attempts: z.number().int().min(0),
});
export type UnlockAttemptsDoc = z.infer<typeof unlockAttemptsDocSchema>;

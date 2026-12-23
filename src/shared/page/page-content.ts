import { z } from "zod";
import { IMAGE_MAX_DIMENSION } from "../media/media-rules";

/** ページ内容の文字数・件数の上限（worker の検証と web のフォームの共通の情報源）。 */
export const PAGE_LIMITS = {
  recipientName: 40,
  senderName: 40,
  openingTitle: 60,
  openingSubtitle: 120,
  moments: 60,
  momentLabel: 30,
  momentCaption: 140,
  letterBody: 5000,
  letterSignature: 60,
  questionLead: 120,
  questionText: 120,
  answers: 2,
  answerLabel: 20,
  finaleTitle: 60,
  finaleMessage: 600,
  passphrase: 64,
  passphraseHint: 60,
} as const;

/** メディアID・moment の id の形式。R2 のキーに使うため、この形式以外は受け付けない。 */
export const ID_PATTERN = /^[a-z0-9]{16,40}$/;

const idSchema = z.string().regex(ID_PATTERN);

const dimensionSchema = z.number().int().min(1).max(IMAGE_MAX_DIMENSION);

const momentSchema = z.object({
  id: idSchema,
  mediaId: idSchema,
  width: dimensionSchema,
  height: dimensionSchema,
  label: z.string().max(PAGE_LIMITS.momentLabel),
  caption: z.string().max(PAGE_LIMITS.momentCaption),
});

export const pageContentSchema = z.object({
  recipientName: z.string().max(PAGE_LIMITS.recipientName),
  senderName: z.string().max(PAGE_LIMITS.senderName),
  opening: z.object({
    title: z.string().max(PAGE_LIMITS.openingTitle),
    subtitle: z.string().max(PAGE_LIMITS.openingSubtitle),
  }),
  moments: z
    .array(momentSchema)
    .max(PAGE_LIMITS.moments)
    .refine((moments) => new Set(moments.map((moment) => moment.id)).size === moments.length, {
      message: "moment の id が重複している",
    }),
  letter: z.object({
    body: z.string().max(PAGE_LIMITS.letterBody),
    signature: z.string().max(PAGE_LIMITS.letterSignature),
  }),
  question: z.object({
    lead: z.string().max(PAGE_LIMITS.questionLead),
    text: z.string().max(PAGE_LIMITS.questionText),
    // 空白だけの答えは保存させない（答えの番号がそのまま回答の記録になるため）
    answers: z
      .array(z.string().max(PAGE_LIMITS.answerLabel).refine((label) => label.trim().length > 0))
      .max(PAGE_LIMITS.answers),
  }),
  finale: z.object({
    title: z.string().max(PAGE_LIMITS.finaleTitle),
    message: z.string().max(PAGE_LIMITS.finaleMessage),
  }),
  bgmMediaId: idSchema.nullable(),
});

export type PageContent = z.infer<typeof pageContentSchema>;
export type Moment = PageContent["moments"][number];

export function emptyPageContent(): PageContent {
  return {
    recipientName: "",
    senderName: "",
    opening: { title: "", subtitle: "" },
    moments: [],
    letter: { body: "", signature: "" },
    question: { lead: "", text: "", answers: [] },
    finale: { title: "", message: "" },
    bgmMediaId: null,
  };
}

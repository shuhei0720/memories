import type { EditorPage } from "../../../shared/page/page-api";
import { emptyPageContent, type PageContent } from "../../../shared/page/page-content";
import type { PageDoc, PassphraseRecord } from "./page.types";

/**
 * ページ文書の状態遷移（純粋関数）。乱数（slug・gateId）と現在時刻は呼び出し側が引数で渡す。
 */

export function createPageDoc(input: { slug: string; gateId: string; now: Date }): PageDoc {
  return {
    schemaVersion: 1,
    revision: 0,
    slug: input.slug,
    gateId: input.gateId,
    published: false,
    passphrase: null,
    passphraseHint: "",
    content: emptyPageContent(),
    updatedAt: input.now.toISOString(),
  };
}

export type ContentSaveResult =
  | { kind: "saved"; doc: PageDoc }
  /** 応答だけが失われた保存の再送。書き換えずに、保存済みの文書をそのまま返す。 */
  | { kind: "already_saved"; doc: PageDoc }
  | { kind: "conflict"; currentRevision: number };

/** JSON として同じ値か（キーの順序は問わない）。 */
function isSameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const keys = Object.keys(left);
  if (keys.length !== Object.keys(right).length) return false;
  return keys.every((key) => key in right && isSameJson(left[key], right[key]));
}

export function applyContentSave(
  doc: PageDoc,
  request: { baseRevision: number; content: PageContent },
  now: Date,
): ContentSaveResult {
  if (request.baseRevision === doc.revision) {
    return {
      kind: "saved",
      doc: { ...doc, revision: doc.revision + 1, content: request.content, updatedAt: now.toISOString() },
    };
  }
  if (doc.revision === request.baseRevision + 1 && isSameJson(doc.content, request.content)) {
    return { kind: "already_saved", doc };
  }
  return { kind: "conflict", currentRevision: doc.revision };
}

/**
 * 合言葉とヒントの変更。passphrase は 省略=今のまま / null=合言葉なしにする / 値=その合言葉にする。
 * 合言葉が変わったときだけ gateId を newGateId に替える（発行済みの閲覧トークンを無効にする）。
 */
export function applyAccessChange(
  doc: PageDoc,
  change: { passphrase?: PassphraseRecord | null; hint: string },
  newGateId: string,
  now: Date,
): PageDoc {
  const base = { ...doc, passphraseHint: change.hint, updatedAt: now.toISOString() };
  if (change.passphrase === undefined) return base;
  if (change.passphrase === null && doc.passphrase === null) return base;
  return { ...base, passphrase: change.passphrase, gateId: newGateId };
}

export function applyPublished(doc: PageDoc, published: boolean, now: Date): PageDoc {
  return { ...doc, published, updatedAt: now.toISOString() };
}

/** 秘密URLを作り直す。旧URLと、発行済みの閲覧トークンは無効になる。 */
export function applySlugRegeneration(doc: PageDoc, next: { slug: string; gateId: string }, now: Date): PageDoc {
  return { ...doc, slug: next.slug, gateId: next.gateId, updatedAt: now.toISOString() };
}

/** 編集画面に返す形。合言葉のハッシュ・salt と gateId は含めない。 */
export function toEditorPage(doc: PageDoc): EditorPage {
  return {
    revision: doc.revision,
    slug: doc.slug,
    published: doc.published,
    passphraseSet: doc.passphrase !== null,
    passphraseHint: doc.passphraseHint,
    content: doc.content,
    updatedAt: doc.updatedAt,
  };
}

/**
 * 閲覧トークンでページ（内容・メディア）を読めるか。
 * 公開中で、トークンが結び付いている gateId が現在のページと一致するときだけ読める
 * （合言葉・URLを変えると gateId が変わり、発行済みのトークンは読めなくなる）。
 */
export function viewerCanRead(doc: PageDoc, viewerGateId: string | null): boolean {
  return doc.published && viewerGateId !== null && viewerGateId === doc.gateId;
}

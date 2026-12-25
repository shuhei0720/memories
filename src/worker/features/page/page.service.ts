import { referencedMediaIds } from "../../../shared/page/media-refs";
import type {
  AccessRequest,
  AccessResponse,
  EditorPage,
  PublishedResponse,
  SaveContentRequest,
  SaveContentResponse,
  SlugResponse,
} from "../../../shared/page/page-api";
import { normalizePassphrase } from "../../../shared/page/passphrase";
import { constantTimeEqual } from "../../lib/crypto/constant-time";
import { randomId, randomSecret } from "../../lib/crypto/random-id";
import { AppError, invalidInput } from "../../lib/http/app-error";
import type { ObjectStore } from "../../lib/storage/object-store";
import { createPassphraseRecord } from "./passphrase-hash";
import {
  applyAccessChange,
  applyContentSave,
  applyPublished,
  applySlugRegeneration,
  createPageDoc,
  toEditorPage,
} from "./page-doc";
import { readPageDoc, updatePageDoc } from "./page.repository";
import type { PageDoc, PassphraseRecord } from "./page.types";

const SLUG_LENGTH = 22;
const GATE_ID_LENGTH = 20;
const PASSPHRASE_SALT_BYTES = 16;

/**
 * ページ文書を更新する（まだ無ければ、空のページから始める）。
 * 乱数はここ（入口）で用意し、状態遷移の純粋関数には値として渡す。
 */
function updatePage(bucket: ObjectStore, now: Date, change: (doc: PageDoc) => PageDoc): Promise<PageDoc> {
  const fresh = createPageDoc({ slug: randomId(SLUG_LENGTH), gateId: randomId(GATE_ID_LENGTH), now });
  return updatePageDoc(bucket, (current) => change(current ?? fresh));
}

/** 編集画面に返すページ。まだ無ければ空のページを作る（並行しても、できるページは1つ）。 */
export async function getEditorPage(bucket: ObjectStore, now: Date): Promise<EditorPage> {
  return toEditorPage(await updatePage(bucket, now, (doc) => doc));
}

export async function saveContent(bucket: ObjectStore, request: SaveContentRequest, now: Date): Promise<SaveContentResponse> {
  const doc = await updatePage(bucket, now, (current) => {
    const result = applyContentSave(current, request, now);
    if (result.kind === "conflict") {
      throw new AppError(409, "revision_conflict", "他の画面で内容が更新されています。読み込み直してください", {
        currentRevision: result.currentRevision,
      });
    }
    return result.doc;
  });
  return { revision: doc.revision, updatedAt: doc.updatedAt };
}

export async function changeAccess(bucket: ObjectStore, request: AccessRequest, now: Date): Promise<AccessResponse> {
  let passphrase: PassphraseRecord | null | undefined = null;
  if (typeof request.passphrase === "string") {
    const normalized = normalizePassphrase(request.passphrase);
    if (normalized === "") throw invalidInput();
    passphrase = await createPassphraseRecord(normalized, randomSecret(PASSPHRASE_SALT_BYTES));
  } else {
    // 省略（undefined）= 今のまま、null = 合言葉なしにする
    passphrase = request.passphrase;
  }
  const newGateId = randomId(GATE_ID_LENGTH);
  const doc = await updatePage(bucket, now, (current) =>
    applyAccessChange(current, { passphrase, hint: request.hint }, newGateId, now),
  );
  return { passphraseSet: doc.passphrase !== null, passphraseHint: doc.passphraseHint };
}

export async function setPublished(bucket: ObjectStore, published: boolean, now: Date): Promise<PublishedResponse> {
  const doc = await updatePage(bucket, now, (current) => applyPublished(current, published, now));
  return { published: doc.published };
}

/** 秘密URLを作り直す。旧URLと、発行済みの閲覧トークンは無効になる。 */
export async function regenerateSlug(bucket: ObjectStore, now: Date): Promise<SlugResponse> {
  const next = { slug: randomId(SLUG_LENGTH), gateId: randomId(GATE_ID_LENGTH) };
  const doc = await updatePage(bucket, now, (current) => applySlugRegeneration(current, next, now));
  return { slug: doc.slug };
}

/** 現在のページ文書（他機能が参照するための入口）。まだ無ければ null。ここでは作らない。 */
export function findPage(bucket: ObjectStore): Promise<PageDoc | null> {
  return readPageDoc(bucket);
}

/** slug が一致するページ文書。一致しなければ null。slug は秘密なので定数時間で比べる。 */
export async function findPageBySlug(bucket: ObjectStore, slug: string): Promise<PageDoc | null> {
  const doc = await readPageDoc(bucket);
  return doc !== null && constantTimeEqual(slug, doc.slug) ? doc : null;
}

/** ページの内容が、そのメディアを参照しているか（参照中のメディアは削除させない）。 */
export async function isMediaReferenced(bucket: ObjectStore, mediaId: string): Promise<boolean> {
  const doc = await readPageDoc(bucket);
  return doc !== null && referencedMediaIds(doc.content).includes(mediaId);
}

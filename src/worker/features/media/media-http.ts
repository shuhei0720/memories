import {
  checkUpload,
  IMAGE_MAX_DIMENSION,
  MEDIA_KINDS,
  MEDIA_RULES,
  type MediaKind,
} from "../../../shared/media/media-rules";
import { AppError, invalidInput } from "../../lib/http/app-error";
import type { MediaObjectSummary, MediaResponseHead, RangeSpec, ReturnedRange, UploadParams } from "./media.types";

/**
 * メディアのアップロードと配信の、HTTPの入力の解釈と応答ヘッダーの組み立て（純粋関数）。
 */

type UploadInput = {
  kind: string | undefined;
  width: string | undefined;
  height: string | undefined;
  contentLength: string | undefined;
  contentType: string | undefined;
};

const isMediaKind = (value: string | undefined): value is MediaKind =>
  MEDIA_KINDS.some((kind) => kind === value);

/** 上限の桁数。これより長い数字列は、数値にする前に退ける。 */
const MAX_DIMENSION_DIGITS = String(IMAGE_MAX_DIMENSION).length;

/** 画像の幅・高さ（1 以上、shared の上限以下の整数）。形式違反は null。 */
function parseDimension(value: string | undefined): number | null {
  if (value === undefined || !/^[1-9][0-9]*$/.test(value) || value.length > MAX_DIMENSION_DIGITS) return null;
  const dimension = Number(value);
  return dimension <= IMAGE_MAX_DIMENSION ? dimension : null;
}

/** アップロードの入力を検証する。受け入れの可否（種別・容量）は shared の checkUpload に従う。 */
export function parseUploadParams(input: UploadInput): UploadParams {
  if (!isMediaKind(input.kind)) throw invalidInput();
  if (input.contentLength === undefined) {
    throw new AppError(411, "length_required", "Content-Length が必要です");
  }
  if (!/^[0-9]+$/.test(input.contentLength)) throw invalidInput();
  const size = Number(input.contentLength);

  const check = checkUpload({ kind: input.kind, contentType: input.contentType ?? "", size });
  if (!check.ok) {
    if (check.reason === "unsupported_media_type") {
      throw new AppError(415, "unsupported_media_type", "この種類のファイルは使えません");
    }
    if (check.reason === "too_large") throw new AppError(413, "too_large", "ファイルが大きすぎます");
    throw invalidInput();
  }

  if (input.kind === "audio") return { kind: "audio", contentType: check.contentType, size, width: 0, height: 0 };
  const width = parseDimension(input.width);
  const height = parseDimension(input.height);
  if (width === null || height === null) throw invalidInput();
  return { kind: "image", contentType: check.contentType, size, width, height };
}

/** Range ヘッダーを解釈する。単一の範囲だけを扱い、解釈できないものは無視する（null）。 */
export function parseRangeHeader(value: string | undefined): RangeSpec | null {
  if (value === undefined) return null;
  const from = /^bytes=([0-9]+)-([0-9]*)$/.exec(value.trim());
  if (from !== null) {
    const start = Number(from[1]);
    const end = from[2] === "" ? null : Number(from[2]);
    return end !== null && end < start ? null : { kind: "from", start, end };
  }
  const suffix = /^bytes=-([0-9]+)$/.exec(value.trim());
  return suffix === null ? null : { kind: "suffix", length: Number(suffix[1]) };
}

/** 単一の ETag（弱い ETag を含む）。R2 は形式が不正な If-None-Match を例外にするので、渡す前に確かめる。 */
const SINGLE_ENTITY_TAG = /^(W\/)?"[^"]+"$/;

/**
 * リクエストのヘッダーから、R2 の取得条件として渡してよいものだけを選ぶ
 * （解釈できる Range と、単一の ETag の If-None-Match）。
 */
export function selectReadConditions(request: Headers): Headers {
  const selected = new Headers();
  const range = request.get("Range") ?? undefined;
  if (range !== undefined && parseRangeHeader(range) !== null) selected.set("Range", range.trim());
  const ifNoneMatch = request.get("If-None-Match")?.trim();
  if (ifNoneMatch !== undefined && SINGLE_ENTITY_TAG.test(ifNoneMatch)) selected.set("If-None-Match", ifNoneMatch);
  return selected;
}

const CACHE_CONTROL = "private, max-age=3600";

/** 配信してよい Content-Type か（アップロード時の許可リストと同じ）。 */
const isAllowedContentType = (contentType: string | undefined): contentType is string =>
  contentType !== undefined && MEDIA_KINDS.some((kind) => MEDIA_RULES[kind].contentTypes.includes(contentType));

function isSatisfiable(range: RangeSpec, size: number): boolean {
  return range.kind === "from" ? range.start < size : range.length > 0;
}

/** R2 が返した範囲を、開始位置と長さにそろえる。 */
function resolveRange(range: ReturnedRange | undefined, size: number): { offset: number; length: number } {
  if (range?.suffix !== undefined) {
    const length = Math.min(range.suffix, size);
    return { offset: size - length, length };
  }
  const offset = range?.offset ?? 0;
  return { offset, length: range?.length ?? size - offset };
}

/** 保存済みメディアと Range の指定から、応答の状態コードとヘッダーを決める。 */
export function mediaResponseHead(object: MediaObjectSummary, range: RangeSpec | null): MediaResponseHead {
  if (!object.hasBody) {
    return { status: 304, headers: { ETag: object.httpEtag, "Cache-Control": CACHE_CONTROL } };
  }
  if (range !== null && !isSatisfiable(range, object.size)) {
    return { status: 416, headers: { "Content-Range": `bytes */${object.size}`, "Cache-Control": "no-store" } };
  }

  const headers: Record<string, string> = {
    // 保存時に確定した種別だけで配信し、ブラウザに中身から推測させない
    "Content-Type": isAllowedContentType(object.contentType) ? object.contentType : "application/octet-stream",
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": CACHE_CONTROL,
    ETag: object.httpEtag,
    "Accept-Ranges": "bytes",
  };
  if (range === null) return { status: 200, headers: { ...headers, "Content-Length": String(object.size) } };

  const { offset, length } = resolveRange(object.range, object.size);
  return {
    status: 206,
    headers: {
      ...headers,
      "Content-Length": String(length),
      "Content-Range": `bytes ${offset}-${offset + length - 1}/${object.size}`,
    },
  };
}

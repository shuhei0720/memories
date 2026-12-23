import type { MediaKind } from "../../../shared/media/media-rules";

/** 検証済みのアップロードの入力。width / height は画像のときだけ意味を持つ（音源は 0）。 */
export type UploadParams = {
  kind: MediaKind;
  /** パラメータを除いた、許可リストにある Content-Type。 */
  contentType: string;
  /** 本文のバイト数（Content-Length）。 */
  size: number;
  width: number;
  height: number;
};

/** 解釈できた Range の指定（単一の範囲だけを扱う）。 */
export type RangeSpec = { kind: "from"; start: number; end: number | null } | { kind: "suffix"; length: number };

/** R2 が返す「実際に返した範囲」。形は3通りある。 */
export type ReturnedRange = { offset?: number; length?: number; suffix?: number };

/** 応答ヘッダーを組み立てるのに使う、保存済みメディアの要約。 */
export type MediaObjectSummary = {
  size: number;
  httpEtag: string;
  contentType: string | undefined;
  range?: ReturnedRange | undefined;
  /** 条件付き取得（If-None-Match）で本文が省かれたら false。 */
  hasBody: boolean;
};

export type MediaResponseHead = { status: 200 | 206 | 304 | 416; headers: Record<string, string> };

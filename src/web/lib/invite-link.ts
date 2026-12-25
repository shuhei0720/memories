import { spaceBase } from "../../shared/spaces/space-path";
import { INVITE_INPUT_MAX_LENGTH } from "../../shared/spaces/space-rules";

/** 招待リンクのパス（スペースの前置きの後ろ。`#` より後ろに招待コードを付ける）。 */
export const JOIN_PATH = "/join";

/**
 * 招待リンク。招待コードは `#` より後ろに付ける
 * （`#` より後ろは、ブラウザがサーバーへ送らない。アクセスログや転送先のURLに残さないため）。
 */
export function inviteLink(origin: string, spaceId: string, invite: string): string {
  return `${origin}${spaceBase(spaceId)}${JOIN_PATH}#${invite}`;
}

/**
 * URLの `#` より後ろ（location.hash）から、招待コードを読み取る。無ければ null。
 * 形式は確かめない（使えるかどうかは、サーバーが1通りの応答で決める）。
 */
export function inviteOfHash(hash: string): string | null {
  const invite = hash.startsWith("#") ? hash.slice(1) : hash;
  // サーバーが本文で受け取れる長さまで
  return invite === "" ? null : invite.slice(0, INVITE_INPUT_MAX_LENGTH);
}

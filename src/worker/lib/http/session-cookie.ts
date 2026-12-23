import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { AppEnv } from "../../env";

/** 編集者セッションと閲覧許可のCookie。JavaScript から読めず、https でだけ送られる（docs/rules/security.md）。 */

export const OWNER_COOKIE = "mem_owner";
export const VIEWER_COOKIE = "mem_view";

type CookieName = typeof OWNER_COOKIE | typeof VIEWER_COOKIE;

const ATTRIBUTES = { httpOnly: true, secure: true, sameSite: "Lax", path: "/" } as const;

export function setSessionCookie(
  c: Context<AppEnv>,
  name: CookieName,
  session: { token: string; maxAgeSec: number },
): void {
  setCookie(c, name, session.token, { ...ATTRIBUTES, maxAge: session.maxAgeSec });
}

export function clearSessionCookie(c: Context<AppEnv>, name: CookieName): void {
  deleteCookie(c, name, ATTRIBUTES);
}

/** リクエストに付いてきたトークン（検証前）。検証は auth の service が行う。 */
export function readSessionTokens(c: Context<AppEnv>): { ownerToken: string | undefined; viewerToken: string | undefined } {
  return { ownerToken: getCookie(c, OWNER_COOKIE), viewerToken: getCookie(c, VIEWER_COOKIE) };
}

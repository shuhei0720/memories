import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { spaceBase } from "../../../shared/spaces/space-path";
import type { AppEnv } from "../../env";
import { currentSpace } from "./current-space";

/**
 * 編集者セッションと閲覧許可のCookie。JavaScript から読めず、https でだけ送られる（docs/rules/security.md）。
 * スペースごとに名前と Path を分ける。メンバーのスペースの Cookie は、そのスペースのAPIとメディアにだけ送られる。
 * 管理者のスペースの Cookie（Path=/）はメンバーの経路にも送られるが、名前が違うので読まれない。
 */

export type SessionRole = "owner" | "viewer";

const ROOT_NAMES: Record<SessionRole, string> = { owner: "mem_owner", viewer: "mem_view" };
const MEMBER_NAMES: Record<SessionRole, string> = { owner: "mem_s_owner", viewer: "mem_s_view" };

const ATTRIBUTES = { httpOnly: true, secure: true, sameSite: "Lax" } as const;

function cookieOf(c: Context<AppEnv>, role: SessionRole): { name: string; path: string } {
  const { id } = currentSpace(c);
  return id === null ? { name: ROOT_NAMES[role], path: "/" } : { name: MEMBER_NAMES[role], path: spaceBase(id) };
}

export function setSessionCookie(
  c: Context<AppEnv>,
  role: SessionRole,
  session: { token: string; maxAgeSec: number },
): void {
  const { name, path } = cookieOf(c, role);
  setCookie(c, name, session.token, { ...ATTRIBUTES, path, maxAge: session.maxAgeSec });
}

export function clearSessionCookie(c: Context<AppEnv>, role: SessionRole): void {
  const { name, path } = cookieOf(c, role);
  deleteCookie(c, name, { ...ATTRIBUTES, path });
}

/** リクエストに付いてきたトークン（検証前）。検証は auth の service が行う。 */
export function readSessionTokens(c: Context<AppEnv>): { ownerToken: string | undefined; viewerToken: string | undefined } {
  return { ownerToken: getCookie(c, cookieOf(c, "owner").name), viewerToken: getCookie(c, cookieOf(c, "viewer").name) };
}

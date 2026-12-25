import { deriveProof } from "../../../shared/auth/password";
import type { InviteResponse, SpaceList } from "../../../shared/spaces/spaces-api";
import { api } from "../../lib/api/http";
import { getAuthStatus } from "../auth/auth-api";

export function listSpaces(): Promise<SpaceList> {
  return api<SpaceList>("/api/spaces");
}

/** 招待を作る。応答の invite（招待コード）は、このときにしか受け取れない。 */
export function createSpace(label: string): Promise<InviteResponse> {
  return api<InviteResponse>("/api/spaces", { method: "POST", json: { label } });
}

/** 管理者のパスワードから、再入力の確認に送る導出値を作る（パスワードそのものは送らない）。 */
async function proofOf(password: string): Promise<string> {
  const { kdf } = await getAuthStatus();
  if (kdf === null) throw new Error("初期設定が済んでいない");
  return deriveProof(password, kdf.salt, kdf.iterations);
}

/** 招待リンクを作り直す（管理者のパスワードの再入力つき）。 */
export async function renewInvite(spaceId: string, password: string): Promise<InviteResponse> {
  const proof = await proofOf(password);
  return api<InviteResponse>(`/api/spaces/${spaceId}/invite`, { method: "POST", json: { proof } });
}

/** 招待した人を削除する（管理者のパスワードの再入力つき）。 */
export async function removeSpace(spaceId: string, password: string): Promise<void> {
  const proof = await proofOf(password);
  await api<void>(`/api/spaces/${spaceId}/removal`, { method: "POST", json: { proof } });
}

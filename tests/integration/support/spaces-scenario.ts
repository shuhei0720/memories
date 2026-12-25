import { env } from "cloudflare:workers";
import { expect } from "vitest";
import type { InviteResponse, SpaceList } from "../../../src/shared/spaces/spaces-api";
import { MEMBER_PROOF, MEMBER_SALT, TEST_PROOF } from "../../support/api-credentials";
import { TestClient } from "./client";
import { SPACES_REGISTRY_KEY } from "./storage-keys";

/** 招待・メンバーのスペースまわりの結合テストの共通操作。招待コードは本文でだけ送る（docs/rules/security.md）。 */

/** メンバーのスペースの前置き（画面・API・メディアのパスの前に付く）。 */
export const memberBase = (spaceId: string) => `/m/${spaceId}`;

export type Invited = { id: string; invite: string; base: string };

/** 管理者として招待を作る。 */
export async function inviteMember(admin: TestClient, label = "招待した人"): Promise<Invited> {
  const response = await admin.post("/api/spaces", { json: { label } });
  expect(response.status).toBe(201);
  const body = await response.json<InviteResponse>();
  return { id: body.space.id, invite: body.invite, base: memberBase(body.space.id) };
}

/** メンバーの初期設定を送り、応答をそのまま返す（失敗系の確認用）。invite に null を渡すと、招待コードなしで送る。 */
export function sendJoin(
  client: TestClient,
  invite: string | null,
  proof = MEMBER_PROOF,
  salt = MEMBER_SALT,
): Promise<Response> {
  return client.post("/api/auth/setup", { json: invite === null ? { salt, proof } : { salt, proof, invite } });
}

/** 招待を受けて初期設定を済ませた、メンバーのブラウザを返す。 */
export async function joinMember(invited: Invited, proof = MEMBER_PROOF, salt = MEMBER_SALT): Promise<TestClient> {
  const member = new TestClient(invited.base);
  const response = await sendJoin(member, invited.invite, proof, salt);
  expect(response.status).toBe(201);
  return member;
}

/** 管理者として招待を作り、そのメンバーの初期設定まで済ませる。 */
export async function inviteAndJoin(
  admin: TestClient,
  label = "招待した人",
  proof = MEMBER_PROOF,
  salt = MEMBER_SALT,
): Promise<Invited & { member: TestClient }> {
  const invited = await inviteMember(admin, label);
  return { ...invited, member: await joinMember(invited, proof, salt) };
}

export async function listSpaces(admin: TestClient): Promise<SpaceList> {
  const response = await admin.get("/api/spaces");
  expect(response.status).toBe(200);
  return response.json<SpaceList>();
}

/** 招待リンクの作り直しを送る（管理者のパスワードの再入力つき）。proof に null を渡すと、導出値を付けずに送る。 */
export function sendRenew(admin: TestClient, spaceId: string, proof: string | null = TEST_PROOF): Promise<Response> {
  return admin.post(`/api/spaces/${spaceId}/invite`, { json: proof === null ? {} : { proof } });
}

export async function renewInvite(admin: TestClient, spaceId: string): Promise<Invited> {
  const response = await sendRenew(admin, spaceId);
  expect(response.status).toBe(200);
  const body = await response.json<InviteResponse>();
  return { id: body.space.id, invite: body.invite, base: memberBase(body.space.id) };
}

/** メンバーの削除を送る（管理者のパスワードの再入力つき）。proof に null を渡すと、導出値を付けずに送る。 */
export function sendRemoval(admin: TestClient, spaceId: string, proof: string | null = TEST_PROOF): Promise<Response> {
  return admin.post(`/api/spaces/${spaceId}/removal`, { json: proof === null ? {} : { proof } });
}

type StoredSpace = {
  id: string;
  label: string;
  epoch: string;
  inviteHash: string | null;
  joinedAt: string | null;
  removing: boolean;
};

/** 保存されている台帳を直接読む（保存内容そのものを確かめるテスト用）。 */
export async function storedSpaces(): Promise<StoredSpace[]> {
  const doc = await (await env.BUCKET.get(SPACES_REGISTRY_KEY))?.json<{ spaces: StoredSpace[] }>();
  return doc?.spaces ?? [];
}

export async function storedSpace(spaceId: string): Promise<StoredSpace> {
  const found = (await storedSpaces()).find((space) => space.id === spaceId);
  if (found === undefined) throw new Error("台帳に載っていない");
  return found;
}

/** 指定した前置きの下にあるキー（保存物がどこに入ったかを確かめる）。 */
export async function keysUnder(prefix: string): Promise<string[]> {
  return (await env.BUCKET.list({ prefix })).objects.map((object) => object.key).sort();
}

/** 指定した前置きの外にある全オブジェクトのキーと etag（「ほかのスペースを変えていない」ことを確かめる）。 */
export async function snapshotOutside(prefix: string): Promise<string[]> {
  const listed = await env.BUCKET.list();
  return listed.objects
    .filter((object) => !object.key.startsWith(prefix))
    .map((object) => `${object.key} ${object.etag}`)
    .sort();
}

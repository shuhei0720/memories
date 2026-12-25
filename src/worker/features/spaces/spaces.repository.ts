import { readJson, updateJson } from "../../lib/storage/json-object";
import { scopedStore, type ScopedStore } from "../../lib/storage/object-store";
import { EMPTY_REGISTRY } from "./space-registry";
import { spaceRegistrySchema, type SpaceRegistry } from "./spaces.types";

/**
 * メンバーの台帳と、メンバーのスペースの保存先（docs/rules/storage.md）。
 * `admin/spaces.json` と `spaces/<ID>/` の下は、この機能が所有する。
 * 素のバケットに触れてよいのは features/spaces だけ（ほかの機能は、ここで作った保存先を受け取る）。
 * spaceId・epoch は、呼び出し側が形式を検証済みの値（台帳から読んだ値）であること。
 */

const REGISTRY_KEY = "admin/spaces.json";

const spaceRoot = (spaceId: string) => `spaces/${spaceId}/`;

/** 保存されている台帳。まだ一度も作られていなければ null（「誰も載っていない台帳」とは区別する）。 */
export async function readStoredRegistry(bucket: R2Bucket): Promise<SpaceRegistry | null> {
  return (await readJson(bucket, REGISTRY_KEY, spaceRegistrySchema))?.value ?? null;
}

/** 台帳。まだ作られていなければ、誰も載っていない台帳として読む。 */
export async function readRegistry(bucket: R2Bucket): Promise<SpaceRegistry> {
  return (await readStoredRegistry(bucket)) ?? EMPTY_REGISTRY;
}

/**
 * 読む → 変える → 条件付きで書く。apply が渡された台帳をそのまま返したら書き込まない
 * （台帳がまだ無いときは、誰も載っていない台帳を apply に渡す。そのまま返ってきたら、空の台帳を作る）。
 * apply は、書き込みが競合したとき・応答が失われたときに呼び直される。同じ入力には同じ台帳を返すこと。
 */
export function updateRegistry(
  bucket: R2Bucket,
  apply: (current: SpaceRegistry) => SpaceRegistry,
): Promise<SpaceRegistry> {
  return updateJson(bucket, REGISTRY_KEY, spaceRegistrySchema, (current) => apply(current ?? EMPTY_REGISTRY));
}

/** メンバーのスペースの、ページ・回答・メディアの保存先。 */
export function contentStoreOf(bucket: R2Bucket, spaceId: string): ScopedStore {
  return scopedStore(bucket, `${spaceRoot(spaceId)}c/`);
}

/** メンバーのスペースの、ある世代の認証情報の保存先。台帳にある世代のものだけが有効。 */
export function authStoreOf(bucket: R2Bucket, spaceId: string, epoch: string): ScopedStore {
  return scopedStore(bucket, `${spaceRoot(spaceId)}a/${epoch}/`);
}

/** メンバーのスペースの保存物すべて（内容と、全世代の認証情報）。スペースごと消すときにだけ使う。 */
export function wholeSpaceStoreOf(bucket: R2Bucket, spaceId: string): ScopedStore {
  return scopedStore(bucket, spaceRoot(spaceId));
}

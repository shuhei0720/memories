import type { MediaQuota } from "./features/media/media-quota";
import type { ObjectStore } from "./lib/storage/object-store";

/**
 * いまのリクエストが扱うスペース（編集者1人・ページ1つのまとまり）。
 * 入口のミドルウェア（features/spaces の enterRoot / enterSpace）が決める。機能は、ここで渡された保存先だけを使う。
 */
export type SpaceContext = {
  /** メンバーのスペースのID。管理者のスペースは null。 */
  id: string | null;
  /** ページ・回答・メディアの保存先。 */
  store: ObjectStore;
  /** 認証情報（パスワードの導出値・署名鍵・ログインと再入力の試行回数）の保存先。 */
  authStore: ObjectStore;
  /** 写真・音楽の上限。null は上限なし。 */
  mediaQuota: MediaQuota | null;
};

/** Worker のバインディング。`wrangler.jsonc` と対応する（型は `wrangler types` が生成する Env）。 */
export type AppEnv = { Bindings: Env; Variables: { requestId: string; space: SpaceContext } };

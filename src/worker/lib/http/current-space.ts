import type { Context } from "hono";
import type { AppEnv, SpaceContext } from "../../env";

/**
 * いまのリクエストが扱うスペース。入口のミドルウェアを通っていないルートで呼ぶと例外になる
 * （既定の保存先は置かない。入口の付け忘れが、黙って別のスペースの保存先を使うことにならないように）。
 */
export function currentSpace(c: Context<AppEnv>): SpaceContext {
  const space = c.get("space") as SpaceContext | undefined;
  if (space === undefined) throw new Error("スペースが決まっていないルートで保存先を使おうとした");
  return space;
}

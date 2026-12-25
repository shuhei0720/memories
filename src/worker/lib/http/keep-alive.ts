/** リクエストの文脈のうち、ここで使う部分（Hono の Context が当てはまる）。実行文脈が無いとき、Hono は読んだ時点で例外を投げる。 */
type WithExecution = { readonly executionCtx: { waitUntil(promise: Promise<unknown>): void } };

/**
 * 利用者が接続を切っても、work が終わるまで Worker を止めない（保存のあとの後始末を、最後まで走らせるため）。
 * 応答は work を待たずに返してよい。work の失敗は、呼び出し側が await した先で扱う。
 */
export function keepAlive(c: WithExecution, work: Promise<unknown>): void {
  let executionCtx: WithExecution["executionCtx"];
  try {
    executionCtx = c.executionCtx;
  } catch {
    // 実行文脈を渡さずに呼ばれた（結合テストなど）。そのときは、呼び出し側の await だけに任せる
    return;
  }
  executionCtx.waitUntil(work.catch(() => undefined));
}

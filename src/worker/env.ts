/** Worker のバインディング。`wrangler.jsonc` と対応する（型は `wrangler types` が生成する Env）。 */
export type AppEnv = { Bindings: Env; Variables: { requestId: string } };

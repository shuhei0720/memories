const DEFAULT_DELAYS_MS = [600, 1800];

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * 画面の分割ファイルの読み込みを、間隔をあけてやり直す（電波が弱い場所で、最初の1回の失敗で白い画面にしない）。
 * 決めた回数やり直しても失敗したら、最後の失敗を投げる。
 */
export async function retryImport<T>(
  load: () => Promise<T>,
  delaysMs: readonly number[] = DEFAULT_DELAYS_MS,
  wait: (ms: number) => Promise<void> = sleep,
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await load();
    } catch (cause) {
      const delay = delaysMs[attempt];
      if (delay === undefined) throw cause;
      await wait(delay);
    }
  }
}

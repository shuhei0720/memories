/** 文字列をクリップボードへ写す。できなかったら false（呼び出し側が、手で写す方法を案内する）。 */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

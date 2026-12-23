import { normalizePassphrase } from "../../../shared/page/passphrase";
import { constantTimeEqual } from "../../lib/crypto/constant-time";
import { sha256Hex } from "../../lib/crypto/digest";
import type { PassphraseRecord } from "./page.types";

/**
 * 合言葉の保存形式と照合。合言葉は低エントロピー前提なので、ここでは重い鍵導出をしない
 * （防御は推測できない slug と試行回数制限で行う。docs/rules/security.md）。
 */

const hashOf = (salt: string, normalizedPassphrase: string) => sha256Hex(`${salt}:${normalizedPassphrase}`);

/** 正規化済みの合言葉から保存用の記録を作る。salt は呼び出し側が乱数で用意する。 */
export async function createPassphraseRecord(normalizedPassphrase: string, salt: string): Promise<PassphraseRecord> {
  return { salt, hash: await hashOf(salt, normalizedPassphrase) };
}

/** 入力された合言葉を正規化してから、保存済みの記録と定数時間で比べる。空の入力は一致させない。 */
export async function matchesPassphrase(record: PassphraseRecord, input: string): Promise<boolean> {
  const normalized = normalizePassphrase(input);
  if (normalized === "") return false;
  return constantTimeEqual(await hashOf(record.salt, normalized), record.hash);
}

import { describe, expect, it } from "vitest";
import { createPassphraseRecord, matchesPassphrase } from "../../../../../src/worker/features/page/passphrase-hash";
import { sha256Hex } from "../../../../../src/worker/lib/crypto/digest";
import { TEST_PASSPHRASE, TEST_PASSPHRASE_VARIANT, WRONG_PASSPHRASE } from "../../../../support/api-credentials";

const SALT = "testsalt0000000000000A";

describe("合言葉の保存形式と照合", () => {
  it("salt と、SHA-256(salt + ':' + 合言葉) の16進だけを持つ（合言葉そのものは持たない）", async () => {
    const record = await createPassphraseRecord(TEST_PASSPHRASE, SALT);
    expect(record).toEqual({ salt: SALT, hash: await sha256Hex(`${SALT}:${TEST_PASSPHRASE}`) });
    expect(JSON.stringify(record)).not.toContain(TEST_PASSPHRASE);
  });

  it("同じ合言葉でも salt が違えばハッシュが違う", async () => {
    const first = await createPassphraseRecord(TEST_PASSPHRASE, SALT);
    const second = await createPassphraseRecord(TEST_PASSPHRASE, "testsalt0000000000000B");
    expect(second.hash).not.toBe(first.hash);
  });

  it("正しい合言葉は一致する", async () => {
    const record = await createPassphraseRecord(TEST_PASSPHRASE, SALT);
    expect(await matchesPassphrase(record, TEST_PASSPHRASE)).toBe(true);
  });

  it("全角・大文字・空白入りの表記ゆれも、正規化してから比べるので一致する", async () => {
    const record = await createPassphraseRecord(TEST_PASSPHRASE, SALT);
    expect(await matchesPassphrase(record, TEST_PASSPHRASE_VARIANT)).toBe(true);
    expect(await matchesPassphrase(record, TEST_PASSPHRASE.toUpperCase())).toBe(true);
  });

  it("違う合言葉・一部だけの合言葉は一致しない", async () => {
    const record = await createPassphraseRecord(TEST_PASSPHRASE, SALT);
    expect(await matchesPassphrase(record, WRONG_PASSPHRASE)).toBe(false);
    expect(await matchesPassphrase(record, TEST_PASSPHRASE.slice(0, -1))).toBe(false);
    expect(await matchesPassphrase(record, `${TEST_PASSPHRASE}x`)).toBe(false);
  });

  it("空文字・空白だけの入力は、どんな記録にも一致しない", async () => {
    const record = await createPassphraseRecord(TEST_PASSPHRASE, SALT);
    const emptyRecord = { salt: SALT, hash: await sha256Hex(`${SALT}:`) };
    for (const input of ["", "   ", "　"]) {
      expect(await matchesPassphrase(record, input)).toBe(false);
      expect(await matchesPassphrase(emptyRecord, input)).toBe(false);
    }
  });
});

import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  createJson,
  readJson,
  replaceJson,
  StoredDocumentError,
  updateJson,
  WriteConflictError,
} from "../../src/worker/lib/storage/json-object";

const KEY = "test/counter.json";
const schema = z.object({ schemaVersion: z.literal(1), count: z.number().int() });
type Counter = z.infer<typeof schema>;
const counter = (count: number): Counter => ({ schemaVersion: 1, count });

describe("R2上のJSON文書", () => {
  describe("readJson", () => {
    it("存在しなければ null を返す", async () => {
      expect(await readJson(env.BUCKET, KEY, schema)).toBeNull();
    });

    it("保存済みの値と etag を返す", async () => {
      await createJson(env.BUCKET, KEY, schema, counter(3));
      const stored = await readJson(env.BUCKET, KEY, schema);
      expect(stored?.value).toEqual(counter(3));
      expect(stored?.etag).toBe((await env.BUCKET.head(KEY))?.etag);
    });

    it("スキーマに合わない文書は、空として扱わずエラーにする", async () => {
      await env.BUCKET.put(KEY, JSON.stringify({ schemaVersion: 2, count: "3" }));
      await expect(readJson(env.BUCKET, KEY, schema)).rejects.toBeInstanceOf(StoredDocumentError);
    });

    it("JSONとして読めない文書もエラーにする", async () => {
      await env.BUCKET.put(KEY, "{ 壊れている");
      await expect(readJson(env.BUCKET, KEY, schema)).rejects.toBeInstanceOf(StoredDocumentError);
    });
    it("エラーの文言には、合わない場所だけを入れ、文書の中身は入れない（ログに流れるため）", async () => {
      const SECRET_TEXT = "テストの秘密の文面";
      await env.BUCKET.put(KEY, JSON.stringify({ schemaVersion: 1, count: SECRET_TEXT }));
      const invalid = await readJson(env.BUCKET, KEY, schema).catch((error: unknown) => error);
      expect(invalid).toBeInstanceOf(StoredDocumentError);
      expect(String((invalid as Error).message)).toContain("count");
      expect(JSON.stringify([(invalid as Error).message, (invalid as Error).cause ?? null])).not.toContain(SECRET_TEXT);

      await env.BUCKET.put(KEY, `{ "count": "${SECRET_TEXT}`);
      const unparsable = await readJson(env.BUCKET, KEY, schema).catch((error: unknown) => error);
      expect(unparsable).toBeInstanceOf(StoredDocumentError);
      expect(JSON.stringify([(unparsable as Error).message, (unparsable as Error).cause ?? null])).not.toContain(SECRET_TEXT);
    });
  });

  describe("createJson（存在しなければ作る）", () => {
    it("無ければ作って true を返す", async () => {
      expect(await createJson(env.BUCKET, KEY, schema, counter(1))).toBe(true);
      expect((await readJson(env.BUCKET, KEY, schema))?.value).toEqual(counter(1));
    });

    it("既にあれば上書きせず false を返す", async () => {
      await createJson(env.BUCKET, KEY, schema, counter(1));
      expect(await createJson(env.BUCKET, KEY, schema, counter(2))).toBe(false);
      expect((await readJson(env.BUCKET, KEY, schema))?.value).toEqual(counter(1));
    });

    it("同時に2つ作ろうとしても、作れるのは片方だけ", async () => {
      const results = await Promise.all([
        createJson(env.BUCKET, KEY, schema, counter(1)),
        createJson(env.BUCKET, KEY, schema, counter(2)),
      ]);
      expect(results.filter(Boolean)).toHaveLength(1);
      const winner = results[0] ? 1 : 2;
      expect((await readJson(env.BUCKET, KEY, schema))?.value).toEqual(counter(winner));
    });

    it("スキーマに合わない値は書かない", async () => {
      await expect(createJson(env.BUCKET, KEY, schema, { schemaVersion: 1, count: 1.5 } as Counter)).rejects.toThrow();
      expect(await env.BUCKET.head(KEY)).toBeNull();
    });
  });

  describe("replaceJson（etag が一致すれば書く）", () => {
    it("読んだときの etag なら書けて true を返す", async () => {
      await createJson(env.BUCKET, KEY, schema, counter(1));
      const stored = await readJson(env.BUCKET, KEY, schema);
      expect(await replaceJson(env.BUCKET, KEY, schema, counter(2), stored?.etag ?? "")).toBe(true);
      expect((await readJson(env.BUCKET, KEY, schema))?.value).toEqual(counter(2));
    });

    it("古い etag では書かず false を返す", async () => {
      await createJson(env.BUCKET, KEY, schema, counter(1));
      const stale = await readJson(env.BUCKET, KEY, schema);
      await replaceJson(env.BUCKET, KEY, schema, counter(2), stale?.etag ?? "");

      expect(await replaceJson(env.BUCKET, KEY, schema, counter(99), stale?.etag ?? "")).toBe(false);
      expect((await readJson(env.BUCKET, KEY, schema))?.value).toEqual(counter(2));
    });

    it("文書が消えていれば、作り直さず false を返す", async () => {
      await createJson(env.BUCKET, KEY, schema, counter(1));
      const stored = await readJson(env.BUCKET, KEY, schema);
      await env.BUCKET.delete(KEY);

      expect(await replaceJson(env.BUCKET, KEY, schema, counter(2), stored?.etag ?? "")).toBe(false);
      expect(await env.BUCKET.head(KEY)).toBeNull();
    });
  });

  describe("updateJson（読む→変える→条件付きで書く）", () => {
    it("無ければ null を渡し、返した値で作る", async () => {
      const result = await updateJson(env.BUCKET, KEY, schema, (current) => counter((current?.count ?? 0) + 1));
      expect(result).toEqual(counter(1));
      expect((await readJson(env.BUCKET, KEY, schema))?.value).toEqual(counter(1));
    });

    it("現在の値をそのまま返したら書き込まない", async () => {
      await createJson(env.BUCKET, KEY, schema, counter(5));
      const before = await env.BUCKET.head(KEY);
      const result = await updateJson(env.BUCKET, KEY, schema, (current) => current ?? counter(0));
      expect(result).toEqual(counter(5));
      expect((await env.BUCKET.head(KEY))?.uploaded).toEqual(before?.uploaded);
      expect((await env.BUCKET.head(KEY))?.version).toBe(before?.version);
    });

    it("並行した更新は、読み直して再適用するのでどちらも失われない", async () => {
      const increment = () => updateJson(env.BUCKET, KEY, schema, (current) => counter((current?.count ?? 0) + 1));
      await Promise.all([increment(), increment()]);
      expect((await readJson(env.BUCKET, KEY, schema))?.value).toEqual(counter(2));
    });

    it("書くたびに他の更新に先を越され続けたら、数回で諦めてエラーにする", async () => {
      await createJson(env.BUCKET, KEY, schema, counter(0));
      let applied = 0;
      const losing = updateJson(env.BUCKET, KEY, schema, async (current) => {
        applied += 1;
        // 読んでから書くまでの間に、別の更新が必ず割り込む状況を作る
        await env.BUCKET.put(KEY, JSON.stringify(counter(1000 + applied)));
        return counter((current?.count ?? 0) + 1);
      });
      await expect(losing).rejects.toBeInstanceOf(WriteConflictError);
      expect(applied).toBe(3);
      expect((await readJson(env.BUCKET, KEY, schema))?.value).toEqual(counter(1003));
    });
  });
});

import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { createJson, readJson, replaceJson } from "../../src/worker/lib/storage/json-object";
import { deleteAll } from "../../src/worker/lib/storage/delete-all";
import { scopedStore } from "../../src/worker/lib/storage/object-store";

const PREFIX = "spaces/aaaaaaaaaaaaaaaa/";
const OTHER_PREFIX = "spaces/bbbbbbbbbbbbbbbb/";
const schema = z.object({ schemaVersion: z.literal(1), count: z.number().int() });
const counter = (count: number) => ({ schemaVersion: 1 as const, count });

const textAt = async (key: string) => (await env.BUCKET.get(key))?.text() ?? null;

describe("前置きつきの保存先（scopedStore）", () => {
  it("書いたものは、前置きを付けたキーに入る", async () => {
    const store = scopedStore(env.BUCKET, PREFIX);
    await store.put("page/doc.json", "member");

    expect(await textAt(`${PREFIX}page/doc.json`)).toBe("member");
    expect(await textAt("page/doc.json")).toBeNull();
  });

  it("読むのは前置きの中だけ（前置きなしの同じキーは見えない）", async () => {
    await env.BUCKET.put("page/doc.json", "root");
    const store = scopedStore(env.BUCKET, PREFIX);

    expect(await store.get("page/doc.json")).toBeNull();

    await store.put("page/doc.json", "member");
    expect(await (await store.get("page/doc.json"))?.text()).toBe("member");
    expect(await textAt("page/doc.json")).toBe("root");
  });

  it("消すのは前置きの中だけ", async () => {
    await env.BUCKET.put("media/abc", "root");
    await env.BUCKET.put(`${PREFIX}media/abc`, "member");
    await env.BUCKET.put(`${OTHER_PREFIX}media/abc`, "other");

    await scopedStore(env.BUCKET, PREFIX).delete("media/abc");

    expect(await textAt(`${PREFIX}media/abc`)).toBeNull();
    expect(await textAt("media/abc")).toBe("root");
    expect(await textAt(`${OTHER_PREFIX}media/abc`)).toBe("other");
  });

  it("一覧は前置きの中だけを返し、キーから前置きを外す", async () => {
    await env.BUCKET.put("media/root1", "r");
    await env.BUCKET.put(`${PREFIX}media/one`, "1");
    await env.BUCKET.put(`${PREFIX}media/two`, "2");
    await env.BUCKET.put(`${PREFIX}page/doc.json`, "d");
    await env.BUCKET.put(`${OTHER_PREFIX}media/three`, "3");

    const store = scopedStore(env.BUCKET, PREFIX);
    const media = await store.list({ prefix: "media/" });
    expect(media.objects.map((object) => object.key).sort()).toEqual(["media/one", "media/two"]);
    expect(media.truncated).toBe(false);

    const everything = await store.list();
    expect(everything.objects.map((object) => object.key).sort()).toEqual(["media/one", "media/two", "page/doc.json"]);
  });

  it("一覧は、各オブジェクトの大きさ（バイト数）を返す", async () => {
    const store = scopedStore(env.BUCKET, PREFIX);
    await store.put("media/small", "12345");
    await store.put("media/large", new Uint8Array(1000));

    const listed = await store.list({ prefix: "media/" });
    const sizes = Object.fromEntries(listed.objects.map((object) => [object.key, object.size]));
    expect(sizes).toEqual({ "media/small": 5, "media/large": 1000 });
  });

  it("一覧は、各オブジェクトの保存日時を返す", async () => {
    const store = scopedStore(env.BUCKET, PREFIX);
    const before = Date.now();
    await store.put("media/one", "1");

    const listed = await store.list({ prefix: "media/" });

    const uploaded = listed.objects[0]?.uploaded;
    expect(uploaded).toBeInstanceOf(Date);
    const savedAt = uploaded?.getTime() ?? 0;
    expect(savedAt).toBeGreaterThanOrEqual(before - 5000);
    expect(savedAt).toBeLessThanOrEqual(Date.now() + 5000);
  });

  it.each([
    ["空の前置き", ""],
    ["/ で終わらない前置き", "spaces/aaaaaaaaaaaaaaaa"],
  ])("%s では作れない（素のバケットと同じ範囲・となりの前置きに届くものを作らせない）", (_name, prefix) => {
    expect(() => scopedStore(env.BUCKET, prefix)).toThrow();
  });

  it("一覧の続き（cursor）も前置きの中だけをたどる", async () => {
    await env.BUCKET.put("media/root1", "r");
    for (const name of ["a", "b", "c"]) await env.BUCKET.put(`${PREFIX}media/${name}`, name);

    const store = scopedStore(env.BUCKET, PREFIX);
    const first = await store.list({ prefix: "media/", limit: 2 });
    expect(first.objects.map((object) => object.key)).toEqual(["media/a", "media/b"]);
    expect(first.truncated).toBe(true);

    const rest = await store.list({ prefix: "media/", limit: 2, cursor: first.truncated ? first.cursor : undefined });
    expect(rest.objects.map((object) => object.key)).toEqual(["media/c"]);
    expect(rest.truncated).toBe(false);
  });

  it("条件付きの書き込み（無ければ作る・etag が一致すれば書く）が前置きごしでも働く", async () => {
    const store = scopedStore(env.BUCKET, PREFIX);
    const key = "page/doc.json";
    // 前置きなしの同じキーがあっても、前置きの中では「まだ無い」
    await env.BUCKET.put(key, JSON.stringify(counter(100)));

    expect(await createJson(store, key, schema, counter(1))).toBe(true);
    expect(await createJson(store, key, schema, counter(2))).toBe(false);

    const stored = await readJson(store, key, schema);
    expect(stored?.value).toEqual(counter(1));
    expect(await replaceJson(store, key, schema, counter(3), "ちがうetag")).toBe(false);
    expect(await replaceJson(store, key, schema, counter(3), stored?.etag ?? "")).toBe(true);

    expect(JSON.parse((await textAt(`${PREFIX}${key}`)) ?? "null")).toEqual(counter(3));
    expect(JSON.parse((await textAt(key)) ?? "null")).toEqual(counter(100));
  });

  it("読むときの引数（範囲の指定）をそのまま渡す", async () => {
    const store = scopedStore(env.BUCKET, PREFIX);
    await store.put("media/abc", "0123456789");

    const part = await store.get("media/abc", { range: { offset: 2, length: 3 } });
    expect(await (part as R2ObjectBody).text()).toBe("234");
  });
});

describe("保存先の中身をすべて消す（deleteAll）", () => {
  it("渡した保存先の中だけを消し、消した数を返す", async () => {
    await env.BUCKET.put("page/doc.json", "root");
    await env.BUCKET.put(`${OTHER_PREFIX}page/doc.json`, "other");
    for (const name of ["a", "b", "c"]) await env.BUCKET.put(`${PREFIX}media/${name}`, name);
    await env.BUCKET.put(`${PREFIX}auth/owner.json`, "o");

    expect(await deleteAll(scopedStore(env.BUCKET, PREFIX))).toBe(4);

    expect((await env.BUCKET.list({ prefix: PREFIX })).objects).toEqual([]);
    expect(await textAt("page/doc.json")).toBe("root");
    expect(await textAt(`${OTHER_PREFIX}page/doc.json`)).toBe("other");
  });

  it("一覧が1回で返りきらない数でも、すべて消す", async () => {
    const store = scopedStore(env.BUCKET, PREFIX);
    for (let index = 0; index < 7; index += 1) await store.put(`media/item${index}`, "x");

    expect(await deleteAll(store, 3)).toBe(7);
    expect((await env.BUCKET.list({ prefix: PREFIX })).objects).toEqual([]);
  });

  it("繰り返しの上限（20回）ちょうどで消し切れる数は、すべて消す", async () => {
    const store = scopedStore(env.BUCKET, PREFIX);
    for (let index = 0; index < 20; index += 1) await store.put(`media/item${String(index).padStart(2, "0")}`, "x");

    expect(await deleteAll(store, 1)).toBe(20);
    expect((await env.BUCKET.list({ prefix: PREFIX })).objects).toEqual([]);
  });

  it("繰り返しの上限を超える数は、消し切れなかったことを例外で伝える（黙って成功にしない）。もう一度呼べば、残りを消せる", async () => {
    const store = scopedStore(env.BUCKET, PREFIX);
    for (let index = 0; index < 21; index += 1) await store.put(`media/item${String(index).padStart(2, "0")}`, "x");

    await expect(deleteAll(store, 1)).rejects.toThrow("消し切れなかった");
    expect((await env.BUCKET.list({ prefix: PREFIX })).objects).toHaveLength(1);

    expect(await deleteAll(store, 1)).toBe(1);
    expect((await env.BUCKET.list({ prefix: PREFIX })).objects).toEqual([]);
  });

  it("空の保存先では何もせず 0 を返す", async () => {
    await env.BUCKET.put("page/doc.json", "root");
    expect(await deleteAll(scopedStore(env.BUCKET, PREFIX))).toBe(0);
    expect(await textAt("page/doc.json")).toBe("root");
  });
});

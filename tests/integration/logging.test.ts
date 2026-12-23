import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TEST_HINT, TEST_PASSPHRASE, TEST_PROOF, WRONG_PASSPHRASE, WRONG_PROOF } from "../support/api-credentials";
import { TestClient } from "./support/client";
import { preparePage, regenerateSlug, setAccess, setPublished } from "./support/scenario";
import { STORAGE_KEYS } from "./support/storage-keys";
import { openView, unlockedViewer, unlockView } from "./support/viewing-scenario";

/** docs/rules/logging.md を、Worker が実際に書き出した行で確かめる。 */

type LogLine = { level: string; name: string; requestId: string } & Record<string, unknown>;

const CONSOLE_METHODS = ["log", "info", "debug", "warn", "error"] as const;

/** テスト中に console へ書かれた行（書かれた順）。 */
let written: string[] = [];

beforeEach(() => {
  written = [];
  for (const method of CONSOLE_METHODS) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      written.push(args.map(String).join(" "));
    });
  }
});

afterEach(() => {
  vi.restoreAllMocks();
});

const writtenLines = (): string[] => written;

const parsedLines = (): LogLine[] => writtenLines().map((line) => JSON.parse(line) as LogLine);

describe("ログ", () => {
  it("info を出すのは、初期設定の完了・公開状態の切り替え・回答の記録だけ", async () => {
    // 一通りの操作（初期設定・アップロード・保存・合言葉・公開・閲覧・回答・確認・消去・URLの作り直し・ログアウト・ログイン）
    const page = await preparePage();
    const viewer = await unlockedViewer(page.slug);
    expect((await viewer.get("/api/view/content")).status).toBe(200);
    expect((await viewer.get(`/media/${page.mediaId}`)).status).toBe(200);
    expect((await viewer.post("/api/view/answer", { json: { choice: 0 } })).status).toBe(200);
    expect((await viewer.post("/api/view/answer", { json: { choice: 1 } })).status).toBe(200);
    expect((await page.owner.get("/api/answer")).status).toBe(200);
    expect((await page.owner.delete("/api/answer")).status).toBe(204);
    await setAccess(page.owner, { hint: "別のヒント" });
    await regenerateSlug(page.owner);
    await setPublished(page.owner, false);
    expect((await page.owner.post("/api/auth/logout")).status).toBe(204);
    expect((await page.owner.post("/api/auth/login", { json: { proof: TEST_PROOF } })).status).toBe(200);

    const lines = parsedLines();
    const infoNames = lines.filter((line) => line.level === "info").map((line) => line.name);
    expect(infoNames.sort()).toEqual([
      "auth.setup.done",
      "page.published.changed",
      "page.published.changed",
      "viewing.answer.recorded",
    ]);
    // 成功した操作は、警告もエラーも出さない
    expect(lines.filter((line) => line.level !== "info")).toEqual([]);
    for (const line of lines) expect(line.requestId).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("拒否や想定外の例外を記録するときも、slug・合言葉・導出値・トークン・ページの内容・回答の内容を書かない", async () => {
    const page = await preparePage();
    const viewer = await unlockedViewer(page.slug);
    const answered = await viewer.post("/api/view/answer", { json: { choice: 0 } });
    expect(answered.status).toBe(200);
    const secrets = [
      page.slug,
      TEST_PASSPHRASE,
      WRONG_PASSPHRASE,
      TEST_HINT,
      TEST_PROOF,
      WRONG_PROOF,
      page.owner.cookies.get("mem_owner") ?? "",
      viewer.cookies.get("mem_view") ?? "",
      page.content.recipientName,
      page.content.senderName,
      page.content.opening.title,
      page.content.letter.signature,
      page.content.question.text,
      page.content.question.answers[0] ?? "",
      page.content.finale.message,
      page.content.moments[0]?.caption ?? "",
    ];
    expect(secrets.every((secret) => secret.length >= 2)).toBe(true);

    // 認証の失敗・別サイトからの送信（記録される拒否）
    const stranger = new TestClient();
    expect((await unlockView(stranger, page.slug, WRONG_PASSPHRASE)).status).toBe(401);
    expect((await stranger.post("/api/auth/login", { json: { proof: WRONG_PROOF } })).status).toBe(401);
    expect((await openView(stranger, page.slug, true)).status).toBe(200);
    expect((await stranger.post("/api/view/open", { json: { slug: page.slug }, origin: "https://other.example" })).status).toBe(403);
    // 想定外の例外: 保存済みの文書を、内容の一部を残したまま壊す
    const stored = (await (await env.BUCKET.get(STORAGE_KEYS.pageDoc))?.text()) ?? "";
    expect(stored).toContain(page.content.recipientName);
    await env.BUCKET.put(STORAGE_KEYS.pageDoc, stored.slice(0, -10));
    expect((await viewer.get("/api/view/content")).status).toBe(500);
    await env.BUCKET.put(STORAGE_KEYS.pageDoc, JSON.stringify({ ...(JSON.parse(stored) as object), revision: page.content.recipientName }));
    expect((await page.owner.get("/api/page")).status).toBe(500);

    const lines = parsedLines();
    expect(lines.map((line) => `${line.level} ${line.name}`).sort()).toEqual([
      "error http.unhandled",
      "error http.unhandled",
      "info auth.setup.done",
      "info page.published.changed",
      "info viewing.answer.recorded",
      "warn http.rejected",
      "warn http.rejected",
      "warn http.rejected",
    ]);
    const everything = writtenLines().join("\n");
    for (const secret of secrets) expect(everything).not.toContain(secret);
  });
});

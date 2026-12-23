import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test as base } from "@playwright/test";

/**
 * docs/rules/testing.md: このアプリは単一テナントなので、テストごとに
 * 専用ポート・空の保存先でアプリ（ビルド成果物 + workerd + ローカルR2）を起動して分離する。
 */

async function findFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close(() => (address && typeof address === "object" ? resolve(address.port) : reject(new Error("no port"))));
    });
  });
}

async function waitUntilReady(url: string, logs: () => string): Promise<void> {
  const deadline = Date.now() + 45_000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      // まだ起動していない
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error(`アプリが起動しなかった: ${url}\n${logs()}`);
}

export const test = base.extend<{ appUrl: string }>({
  // eslint-disable-next-line no-empty-pattern -- Playwright はフィクスチャの第1引数を分割代入の形で書くことを要求する
  appUrl: async ({}, use) => {
    const [port, inspectorPort] = await Promise.all([findFreePort(), findFreePort()]);
    const persistDir = await mkdtemp(join(tmpdir(), "memories-e2e-"));
    let output = "";
    const child = spawn(
      join("node_modules", ".bin", "wrangler"),
      [
        "dev",
        "--port", String(port),
        "--inspector-port", String(inspectorPort),
        "--persist-to", persistDir,
        "--show-interactive-dev-session=false",
        "--log-level", "warn",
      ],
      { env: { ...process.env, WRANGLER_SEND_METRICS: "false" }, stdio: ["ignore", "pipe", "pipe"] },
    );
    child.stdout.on("data", (chunk: Buffer) => (output += chunk.toString()));
    child.stderr.on("data", (chunk: Buffer) => (output += chunk.toString()));
    const exited = new Promise<void>((resolve) => child.once("exit", () => resolve()));

    try {
      // Secure Cookie を使うため、Chromium が安全なコンテキストとして扱う localhost で開く
      const appUrl = `http://localhost:${port}`;
      await waitUntilReady(`${appUrl}/api/auth/status`, () => output);
      await use(appUrl);
    } finally {
      child.kill("SIGTERM");
      await exited;
      await rm(persistDir, { recursive: true, force: true });
    }
  },
  baseURL: async ({ appUrl }, use) => {
    await use(appUrl);
  },
});

export { expect } from "@playwright/test";

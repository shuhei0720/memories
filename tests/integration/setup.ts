import { reset } from "cloudflare:test";
import { beforeEach } from "vitest";

// docs/rules/testing.md: テストごとに空のR2から始める
beforeEach(async () => {
  await reset();
});

import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// 開発時は `npm run dev:worker`（wrangler dev）を別ターミナルで起動し、API とメディアをそこへ中継する
const workerOrigin = "http://127.0.0.1:8787";

export default defineConfig({
  plugins: [react()],
  // 書体は文字の範囲ごとに細かく分かれている。小さいものを CSS に埋め込むと最初の表示が重くなるので、すべて別ファイルにする
  build: { outDir: "dist/client", emptyOutDir: true, assetsInlineLimit: 0 },
  server: {
    proxy: {
      "/api": workerOrigin,
      "/media": workerOrigin,
      // メンバーのスペース（/m/<ID>/api/…・/m/<ID>/media/…）
      "^/m/[^/]+/(api|media)/": workerOrigin,
    },
  },
});

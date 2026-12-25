# memories — 特設ページ

大切な人に見せる「特設ページ」（合言葉つきの限定公開ページ）を、スマホから編集・公開・閲覧できる小さなサイト。
本ファイルはAIコーディングエージェント向けの地図である。

## 絶対に守ること（公開リポジトリ）

- このリポジトリは **public**。個人名・写真・動画・手紙の文面・合言葉・公開URLなどの **実データを一切コミットしない**。
  実データはすべてデプロイ先のR2に置く。テストは合成データ（`tests/` 内で生成する画像・ダミー文言）だけを使う。
- コード・ドキュメント・コミットメッセージでは、ページの具体的な用途に触れず「特設ページ」と呼ぶ。

## 技術スタック

- TypeScript。ブラウザ側は React + Vite（SPA）、サーバー側は Hono on Cloudflare Workers
- 永続化は Cloudflare R2 のみ（ページ文書はJSON、メディアはオブジェクト）。データベースは使わない
- 招待制：最初の編集者（管理者）が、ほかの人（メンバー）を招待できる。編集者1人・ページ1つのまとまりを「スペース」と呼び、
  メンバーのスペースは URL が `/m/<ID>/…`、保存先が `spaces/<ID>/…` に分かれる（`docs/rules/storage.md`・`security.md`）
- テストは Vitest（単体：Node／結合：workerd + ローカルR2）と Playwright（E2E）

## ディレクトリ構成

- `src/worker/` — Worker（API・メディア配信）。`features/<機能名>/` と機能横断の `lib/`
- `src/web/` — ブラウザ側SPA。`features/<機能名>/` と機能横断の `lib/`
- `src/shared/` — worker/web の両方が使う純粋関数・スキーマ・型（I/Oを持たない）
- `tests/` — 単体（`unit/`）・結合（`integration/`）・E2E（`e2e/`）
- `docs/rules/` — 開発ルール。作業前に下表の該当ファイルを読むこと
- `docs/requirements/` — 要件定義。`.claude/plans/` — プランドキュメント

## 主要コマンド

- `npm test` — 単体＋結合テスト（`npm run test:unit` / `npm run test:integration` で個別実行）
- `npm run build && npm run test:e2e` — E2Eテスト（ビルド成果物に対して実行する）
- `npm run lint` / `npm run typecheck` — リント / 型検査
- `npm run build && npm run dev:worker` — ローカルで起動（workerd + ローカルR2、http://localhost:8787）。画面を作り込むときは別ターミナルで `npm run dev:web`
- `npm run deploy` — ビルドしてCloudflareへデプロイ

## 開発ルールの適用

ファイルを読む・変更する・レビューするときは、対象パスに一致するルールを先に読む。
複数一致した場合はすべて適用する。

| 対象 | 必ず読むルール |
| --- | --- |
| `src/**` | `docs/rules/architecture.md`、`docs/rules/logging.md` |
| `src/worker/**/*.repository.ts`、R2のキー・保存形式の変更 | `docs/rules/storage.md` |
| `src/worker/**`（認証・認可・公開範囲に触れる変更） | `docs/rules/security.md` |
| `tests/**`、テストの追加・変更 | `docs/rules/testing.md` |
| プルリクエスト前・レビュー実行時 | `docs/rules/review.md` |

- ルールと仕様書（要件定義・プラン）が矛盾した場合は、推測で進めず作業を止めて矛盾を報告する
- 機能追加は「プラン作成 → プランのレビュー → テストを先に書く → 実装 → 観点別レビュー」の順で進める
  （手順は `.claude/skills/tdd/SKILL.md`、レビュアー定義は `.claude/agents/`）

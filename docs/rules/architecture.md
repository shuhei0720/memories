---
paths:
  - "src/**"
---

# architecture

## 構造（どこに何を置くか）

```
src/
├── worker/                            # Cloudflare Worker
│   ├── index.ts                       # エントリ。ミドルウェアとルートの組み立てのみ
│   ├── features/<機能名>/             # ロジックの本体。機能単位で区切る
│   │   ├── <機能名>.controller.ts     # HTTPの受け口（Hono）。ロジックを書かない
│   │   ├── <機能名>.service.ts        # 業務ロジック
│   │   ├── <機能名>.repository.ts     # R2の読み書き
│   │   └── <機能名>.types.ts          # 型定義
│   └── lib/                           # 機能横断の基盤のみ（logging・http・crypto）
├── web/                               # ブラウザ側SPA
│   ├── main.tsx / app.tsx             # 起動とルーティングのみ
│   ├── features/<機能名>/             # 画面とその部品・フック・APIクライアント
│   └── lib/                           # 機能横断の基盤のみ
└── shared/<領域>/                     # worker と web の両方が使う純粋関数・zodスキーマ・型
```

迷ったらこの順で問う：

1. 特定機能の業務ロジック → `features/<機能名>/`
2. worker と web の両方が同じ判断・同じ形を必要とする → `shared/`（I/Oを持たせない）
3. どの機能にも属さない基盤 → `lib/`
4. 複数機能で共有したい処理 → 安易に共通化せず、まず各機能に置く

## 1ファイル1責務

- ファイルの担当を一文で言えること。「合言葉の正規化」は合格、「閲覧まわりの処理いろいろ」は失格
- ファイルが肥大したら、責務の境界で割る

## 機能境界

- 他機能のR2キーを直接読み書きしない。所有機能の service 関数を経由する
  （例：閲覧機能がページ文書を読むときは page の service を呼ぶ）
- controller に業務ロジック・R2操作を直書きしない。入力の検証と service 呼び出し、応答の整形だけにする
- `src/web` から `src/worker` を import しない（逆も同じ）。共有したいものは `src/shared` に置く
- barrel export（index.ts への集約・再エクスポート）禁止。実ファイルへ直接 import する

## SSOT（情報源は一つ）

- 入力の形・文字数上限・許可するメディア種別と容量上限は `src/shared/` の一箇所で定義し、
  worker の検証と web のフォームの両方がそれを参照する。同じ数値を二箇所に書かない
- R2のキー名は各機能の repository の中だけに書く（一覧は `docs/rules/storage.md`）

## 副作用の分離（Functional Core / Imperative Shell）

- 業務判断・計算・変換は純粋関数に集める（Functional Core）
- R2の読み書き・時刻・乱数・Cookie・環境変数の参照は外側の殻（controller / service の入口 / repository）に寄せ、
  Core が返した結果を実行するだけに近づける（Imperative Shell）
- 時刻と乱数は引数で受け取る（`now: Date`、`randomBytes`）。純粋関数の中で `Date.now()` / `crypto.getRandomValues()` を呼ばない
- 狙いは、複雑なロジックを外部依存なしでテストできる形に保つこと

## 無料枠の制約（設計上の前提）

- Workers 無料枠は1リクエストあたりのCPU時間が短い。Worker 内で重い計算（鍵導出の反復・画像変換・大きなJSONの解析）をしない。
  パスワードの鍵導出と画像の縮小はブラウザ側で行う
- メディアは Worker のメモリに載せず、ストリームのまま R2 と受け渡しする

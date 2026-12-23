# プラン: 特設ページ（編集・限定公開・閲覧）

状態: 実装済み（プランのレビューと、実装の観点別レビューを反映） | 元資料: docs/requirements/special-page.md（要件定義）

## 1. 概要

編集者がスマホのブラウザから写真・文面・BGMを入れて特設ページを作り、合言葉つきの秘密URLで公開する。
閲覧者はURLを開いて合言葉を入れ、オープニング → 写真のムービー → 手紙 → 問いかけ → フィナーレ の順に見て、
最後の問いかけに答える。答えと日時は記録され、編集者が確認できる。

## 2. 背景

要件定義のストーリー1〜3（すべてP1）に対応する。本番の日が近く、編集者はデプロイ後すぐスマホで内容を入れる。
そのため「1コマンドでデプロイできること（NFR-002）」「当日止まらないこと（NFR-004）」
「合言葉なしでは何も取れないこと（SC-003）」を設計の軸にする。FR-001〜010 が受け入れの基準。

## 3. 詳細設計

### 3.1 構成

- Cloudflare Workers（静的アセット配信 + Hono のAPI）と R2 バケット1つ。データベースは使わない
- 静的アセット（SPA）は Workers のアセット配信に任せ、`/api/*` と `/media/*` だけ Worker を通す
- 認証トークンはステートレス（HMAC署名）。署名鍵は初期設定時に生成して R2 に保存する
- 無料枠のCPU制限のため、パスワードの鍵導出（PBKDF2）と画像の縮小はブラウザ側で行う

### 3.2 R2のキー（docs/rules/storage.md と同一）

`auth/owner.json` / `auth/login-attempts.json` / `page/doc.json` / `page/answer.json` /
`page/unlock-attempts.json` / `media/<id>`

### 3.3 データの形（`src/shared/` が SSOT）

```ts
// src/shared/page/page-content.ts（zodスキーマから型を導出）
type PageContent = {
  recipientName: string;          // 宛名（40字まで）
  senderName: string;             // 差出人（40字まで）
  opening: { title: string; subtitle: string };            // 60字 / 120字まで
  moments: Moment[];                                        // 60件まで
  letter: { body: string; signature: string };              // 5000字 / 60字まで
  question: { lead: string; text: string; answers: string[] }; // 120字 / 120字 / 0〜2件・各20字まで
  finale: { title: string; message: string };               // 60字 / 600字まで
  bgmMediaId: string | null;
};
type Moment = { id: string; mediaId: string; width: number; height: number; label: string; caption: string };
//            label（日付など自由記入）30字まで / caption 140字まで

// src/worker/features/page/page.types.ts
type PageDoc = {
  schemaVersion: 1;
  revision: number;        // 内容保存のたびに +1（楽観ロック）
  slug: string;            // 秘密URLの一部。乱数22文字
  gateId: string;          // 合言葉・slug の変更で作り直す。閲覧トークンの失効に使う
  published: boolean;
  passphrase: { salt: string; hash: string } | null;
  passphraseHint: string;  // 60字まで
  content: PageContent;
  updatedAt: string;       // ISO 8601
};
type AnswerRecord = { choice: number; label: string; answeredAt: string };
```

メディアID・moment の id は `^[a-z0-9]{16,40}$`。メディアIDはサーバーが生成する。

### 3.4 API

エラー応答は共通で `{ "error": { "code": string, "message": string, ...付加情報 } }`。
状態を変えるメソッドは `Origin` が自サイトと一致しなければ 403 `bad_origin`。

| メソッドとパス | 主体 | 成功 | 主なエラー |
| --- | --- | --- | --- |
| `GET /api/auth/status` | 誰でも | 200 `{ setupDone, authenticated, kdf: {salt, iterations} \| null }` | |
| `POST /api/auth/setup` `{ salt, proof }` | 未設定時のみ | 201 + 編集者Cookie | 409 `already_set_up` / 400 `invalid_input` |
| `POST /api/auth/login` `{ proof }` | 誰でも | 200 + 編集者Cookie | 401 `invalid_credentials` `{remainingAttempts}` / 429 `too_many_attempts` `{retryAfterSec}` / 409 `not_set_up` |
| `POST /api/auth/logout` | 誰でも | 204（Cookie削除） | |
| `GET /api/page` | 編集者 | 200 `{ revision, slug, published, passphraseSet, passphraseHint, content, updatedAt }`（無ければ空のページを作る） | 401 `unauthorized` |
| `PUT /api/page/content` `{ baseRevision, content }` | 編集者 | 200 `{ revision, updatedAt }` | 409 `revision_conflict` `{currentRevision}` / 400 `invalid_content` |
| `PUT /api/page/access` `{ passphrase?: string \| null, hint }` | 編集者 | 200 `{ passphraseSet, passphraseHint }`（passphrase 省略=維持、null=解除） | 400 `invalid_input` |
| `PUT /api/page/published` `{ published }` | 編集者 | 200 `{ published }` | |
| `POST /api/page/slug` | 編集者 | 200 `{ slug }`（旧URL・旧閲覧Cookieは無効） | |
| `POST /api/media?kind=image\|audio&width=&height=`（本文=バイト列） | 編集者 | 201 `{ id, kind, contentType, size, width, height }` | 415 `unsupported_media_type` / 413 `too_large` / 411 `length_required` / 400 `invalid_input` |
| `DELETE /api/media/:id` | 編集者 | 204（存在しなくても204） | 409 `media_in_use`（ページが参照中） |
| `GET /media/:id` | 編集者 or 閲覧者 | 200 / 206（Range）/ 304 | 401 `unauthorized` / 404 `not_found` |
| `POST /api/view/open` `{ slug, preview? }` | 誰でも | 200 `{ state: "locked", hint }` または `{ state: "open", preview }`（合言葉なしページは閲覧Cookieを発行して open） | 404 `not_found`（非公開も同じ） |
| `POST /api/view/unlock` `{ slug, passphrase }` | 誰でも | 200 `{ state: "open", preview: false }` + 閲覧Cookie | 401 `wrong_passphrase` `{remainingAttempts}` / 429 `too_many_attempts` `{retryAfterSec}` / 404 |
| `GET /api/view/content` | 編集者 or 閲覧者 | 200 `{ content, answer }` | 401 `locked` / 404 |
| `POST /api/view/answer` `{ choice }` | 閲覧者のみ（公開中のみ） | 200 `{ answer }`（記録済みなら最初の記録を返す） | 400 `invalid_choice` / 401 `locked` / 404（非公開） |
| `GET /api/answer` | 編集者 | 200 `{ answer: AnswerRecord \| null }` | 401 |
| `DELETE /api/answer` | 編集者 | 204 | 401 |

- 編集者Cookie `mem_owner`（30日）、閲覧Cookie `mem_view`（7日）。どちらも `HttpOnly; Secure; SameSite=Lax; Path=/`
- トークンのペイロードは用途・期限・gateId（閲覧のみ）の3つ（保存形は短いキー `{ r: "owner" | "viewer", exp, g? }`）。閲覧トークンは `gateId` が現在のページと一致するときだけ有効
- 失敗回数制限は合言葉・ログイン共通の方針：5分の窓で10回失敗したら窓の終わりまで拒否。
  合言葉側の記録は対象の `gateId` を持ち、viewing が「現在の gateId と違う記録は0回」として扱う
  （合言葉の変更・解除・URLの作り直しで自動的にリセットされ、page から viewing のキーを書かずに済む）
- 閲覧トークンの署名鍵は auth が所有し、発行と検証は auth の service が提供する。
  `GET/DELETE /api/answer` は回答の記録を所有する viewing の controller に置く
- **slug は Worker が受けるURLに載せず、本文でだけ送る**（Cloudflare 側のリクエストログにURLが残るため）。
  画面のURL `/s/<slug>` は静的アセットとして配信され Worker を通らない。ページは `Referrer-Policy: no-referrer` なので、
  API・メディアへのリクエストにも slug を含む Referer は付かない
- プレビューは明示的なモード：編集者は `/s/<slug>?preview=1` を開き、ブラウザが `open` に `preview: true` を付ける。
  編集者セッションがあるときだけサーバーが `preview: true` を返し、非公開でも内容を取得できる。
  ブラウザはURLではなく**サーバーの応答の `preview`** を見てプレビュー扱いにし、そのときは回答APIを呼ばない
- プレビュー指定がなければ、編集者の端末でも通常の閲覧者として扱う（合言葉を通って閲覧Cookieを得る）。
  回答を記録できるのは有効な閲覧トークンだけで、編集者セッションだけでは記録できない
  （当日に編集者の端末で通常のURLを見せた場合も、合言葉を通るので記録される）
- 失敗回数制限は「先に数えてから照合する」：窓を読む → 上限なら 429 → 試行回数+1 を条件付きで書く →
  書けたリクエストだけが照合に進む。R2 の読み書きに失敗したら照合せず拒否する（並行リクエストでの迂回を防ぐ）
- 閲覧トークンで取得できるメディアは、現在のページ内容が参照しているIDだけ。認可の判定は存在確認より先に行う
- http でのアクセスは https へリダイレクトする（localhost を除く）
- `GET /api/page` の初回作成は「既存なら作らない」条件付き作成。条件に落ちたら読み直して返す。
  文書が「存在しない」のと「スキーマ検証に失敗」を区別し、後者は作り直さず 500 で止める
- 内容保存は、応答だけが失われた再送を成功として扱う
  （保存済みが baseRevision+1 で、内容が送信内容と一致する場合）
- JSON の本文は 512KB まで。超えたら 413（読みながらバイト数で数え、超えた時点で読み取りを打ち切る）
- メディアの取得は `Range`（206）と `If-None-Match`（304）に対応する。満たせない範囲は 416

ページの状態 × 主体ごとの応答（open は preview 指定なしの場合）:

| ページの状態 | 主体 | open | open（preview指定） | content | answer | media |
| --- | --- | --- | --- | --- | --- | --- |
| 非公開 | なし / 閲覧Cookie | 404 | 404 | 404 | 404 | 401 |
| 非公開 | 編集者Cookie | 404 | open・preview:true | 200 | 404 | 200 |
| 公開・合言葉なし | なし | open（閲覧Cookie発行） | 同左 | 401 | 401 | 401 |
| 公開・合言葉あり | なし / 失効した閲覧Cookie | locked | 同左 | 401 | 401 | 401 |
| 公開（どちらでも） | 有効な閲覧Cookie | open | 同左 | 200 | 200（記録） | 200（参照中のみ） |
| 公開・合言葉あり | 編集者Cookieのみ | locked | open・preview:true | 200 | 401（記録しない） | 200 |

### 3.4.1 編集の保存と衝突

- 自動保存は同時に1本だけ送る。送信中の変更は最新の1件に畳み、入力が止まってから1.5秒後に送る
- 409 を受けたら自動保存を止め、「最新を読み込む」か「この端末の内容で上書きする（`currentRevision` を基準に再送）」を選ばせる
- 通信の失敗は数秒おきに再試行し、未保存のまま画面を離れようとしたら確認を出す
- 応答が届かなかった保存は、届いたかどうか分からない。次はまず同じ内容を同じ版番号で送り直してから、続きの変更を送る
  （届いていた場合に、続きの変更が自分自身の保存と衝突したように見えるのを防ぐ）
- 写真・BGMの差し替えや削除で不要になったメディアは、参照を外した保存が成功した後に削除する
- 写真・BGMを送っている間は、プレビューとログアウトを押せなくし、画面を離れようとしたら確認を出す（残りが送られなくなるため）
- 「この端末の内容で上書きする」の前に、参照しているメディアが保存先にあるか確かめ、
  ほかの端末で削除されたものは内容から外して知らせる（無いメディアを指したままの内容を保存しない）。
  確認は1件5秒・全体で12秒で打ち切り、確かめられなかったものは「ある」とみなす。確認中は「最新を読み込む」も押せなくし、
  画面が作り直されたあとに古い画面の上書きが送られないようにする
- プレビュー・ログアウトの前の保存が済まなかったときは、移動せずに理由を知らせる
- APIの呼び出しには時間切れを設ける（JSON は15秒、アップロードは大きさに応じて延長）。
  成功の応答でも本文を最後まで読めなければ通信の失敗として扱う

### 3.4.2 閲覧の進行（NFR-004）

- 最初の内容取得だけは通信を待つ（失敗したら再試行ボタンを出す）。以後は通信を待たずに進められる
- 写真は表示中の前後1枚だけを画面に載せ、さらに3枚先まで先に取り寄せる（はじまりの画面の間に最初の3枚も取り寄せる）。
  読み込みの失敗は1.2秒おきに取り直し、表示中の写真が6秒待っても届かないときだけ、その写真を飛ばす
  （一瞬の圏外で残りの写真がまとめて飛ばないように。飛ばした写真も、あとで届けば戻って見られる）。
  2枚つづけて時間切れになったら、以後は1.5秒だけ待ち（1枚読めたら6秒に戻す）、タップで進められることを知らせる
  （読めない写真が続いても、長く止まって見えないように）
- BGMの読み込み・再生の失敗は進行を止めない。失敗や中断（着信など）で止まったあとは、画面の次のタップで流し直す
  （音のボタンも、止まっているときは消音にせず流し直す）
- 回答の送信は待たずにフィナーレへ進む。選んだ答えは端末に控えを残し、記録できるまで間隔をあけて回数の上限なく送り直す
  （電波が戻った・画面に戻ったときはすぐ送る。記録は最初の一回だけなので再送は安全）。
  記録できないままページを離れても、次に開いたときに控えから送る（答えてから6時間まで。古い控えは送らない。
  開いたままのタブでも、6時間を過ぎたら送らない）。送れていない間は、結びに小さく知らせる
- サーバーが回答を受け付けなかったとき（`invalid_choice`・`locked`・`not_found`）は、結びに「記録できませんでした」と出す。
  控えは、合言葉を入れ直せば通る `locked` のときだけ残し、ほかは消す。
  送れなかったのが前に開いたときの残りなら、なかったことにして、あらためて答えを選べるようにする
- 編集画面の「回答」は、同じ端末に控えが残っていれば知らせ、消せるようにする。回答の記録を消したときは控えも消す
  （リハーサルの答えが、次に開いたときに送られて本番の回答をふさがないように）。
  ほかの端末に残った控えまでは消せない（6時間の期限で止める）
- 合言葉の試行回数の上限に達したときの待ち時間は、60秒未満なら秒で知らせる
- 画面の分割ファイルの取得に失敗したら数回やり直し、それでも失敗した場合と描画中の想定外の失敗では、
  白い画面にせず「もう一度読み込む」を出す

### 3.4.3 見た目

- 「机の上に、封筒・写真のプリント・便箋を順に置いていく」見立てで組む。
  合言葉は封をした封筒の裏、はじまりは封筒の表、写真は白いふちのプリント、手紙は罫線のある便箋、
  問いかけは便箋の最後の1枚、結びの回答には答えた日時の日付印を押す
- 色は「机」「紙」「インク」「罫」と日付印の朱だけ（`tokens.css`）。光らせない・ぼかさない・角を丸めない。
  編集画面も同じ色で組む
- 文字は明朝体（同梱のフォント。縦書き用の字形を持つ）。操作の説明などの小さな文字は端末のゴシック体
- 宛名と問いかけは、短ければ縦書きで大きく置く。列が増えすぎる長さは横書きにする
  （宛名は2列、問いかけは3列まで。1列の字数は字の大きさごとに決める。判定は `vertical-fit.ts`）。
  縦書きの列の長さは、字数から計算して確定させる（中身の大きさに任せると、ブラウザによって列の折り返しが変わるため）。
  2列以上になる文は、列の数を増やさない範囲で列の長さをそろえる（最後の列に1〜2字だけ残さないため）。
  宛名は、あとに付ける「へ」を含めて数える。列の頭に置けない字（句読点・小さいかな・長音など）と
  列の末に置けない字（開くかっこ）は、ブラウザと同じ決まり（`line-break: strict`）で数える。
  改行で区切った文は、行の途中で折り返さずに済む字の大きさを優先する（書いた人が区切ったとおりの列にするため）
- 写真は縦横比のまま、置ける場所いっぱいの大きさにする。写真の下の余白は言葉がなくても高さを保ち、
  短い一言なら写真の大きさが1枚ごとに変わらないようにする。
  写真の場所は画面の高さの4割を下回らせない。長い一言（60字超、または4行以上）は小さい字で組み、
  7行（背の低い画面では6行）を超えるぶんは「…」で省く。省かれることは、編集画面の写真の説明に書く
- 手紙は、便箋の中だけを縦に送る（ページ全体は動かさない）。短い手紙でも、便箋は「つぎへ」の手前まで伸ばす
- 空白のない長い半角文字（URLのようなヒント・英字だけの答え）でも、紙の幅で折り返す
- 動きは、場面の切り替わりのフェード・写真のゆっくりした動き・日付印を押す動き・紙吹雪だけ。
  動きを減らす設定のときは、どれも止める
- 回答済みのページを開いても、問いかけは通常どおり表示する（勝手に飛ばさない）。フィナーレには記録済みの回答と日時を出す。
  編集画面は、回答が記録されているときに「リハーサルの記録なら消す」よう目立つ注意を出す
- プレビュー中は「プレビュー（回答は記録されません）」を常に表示する

### 3.5 変更するファイル

共有（純粋関数・スキーマ）:

- `src/shared/page/page-content.ts` — ページ内容のスキーマ・文字数上限・空の初期値
- `src/shared/page/passphrase.ts` — 合言葉の正規化（NFKC・空白除去・小文字化）
- `src/shared/page/scenes.ts` — 内容から再生するシーン列を組み立てる（空セクションを飛ばす）
- `src/shared/page/page-api.ts` / `src/shared/auth/auth-api.ts` / `src/shared/media/media-api.ts` — APIの入出力の型とスキーマ
- `src/shared/media/media-rules.ts` — 種別ごとの許可Content-Typeと容量上限、受け入れ判定
  （画像は `image/jpeg` のみ。音源は `audio/mpeg`・`audio/mp3`・`audio/mp4`・`audio/x-m4a`・`audio/aac`・`audio/wav`・`audio/x-wav`。
  ブラウザが種別を報告しない音源は、ブラウザ側で拡張子から補う）
- `src/shared/media/fit-within.ts` — 写真を上限寸法に収める計算
- `src/shared/page/moment-duration.ts` — ムービーの1枚あたりの表示時間
- `src/shared/viewing/viewing-api.ts` — 閲覧・回答APIの入出力の型とスキーマ
- `src/shared/encoding/base64url.ts` — base64url の符号化と復号
- `src/shared/page/media-refs.ts` — ページ内容が参照しているメディアIDと、参照されなくなったIDの判定（worker と web の両方が使う）
- `src/shared/auth/password.ts` — パスワードの方針（8文字以上）と鍵導出（PBKDF2-SHA256、60万回）

Worker:

- `src/worker/index.ts` — ミドルウェア（https・Origin検証・エラー変換・requestId）とルートの組み立て
- `src/worker/env.ts` — バインディングの型
- `src/worker/lib/crypto/signed-token.ts` — HMAC署名トークンの発行と検証（鍵・現在時刻は引数）
- `src/worker/lib/crypto/digest.ts`（SHA-256）/ `constant-time.ts`（定数時間比較）/ `random-id.ts`（乱数ID。乱数はここで取り、純粋関数には結果を渡す）
- `src/worker/lib/rate-limit/attempt-window.ts` — 試行回数の窓の判定（純粋関数）/ `reserve-attempt.ts` — 「先に数えてから照合する」ための予約（保存先は各機能の repository が渡す）
- `src/worker/lib/storage/json-object.ts` — R2上のJSON文書の読み書き（スキーマ検証・条件付き書き込み）
- `src/worker/lib/http/app-error.ts` / `error-handler.ts` / `json-body.ts` / `no-store.ts` / `same-origin.ts` / `https-redirect.ts` / `session-cookie.ts`
- `src/worker/lib/logging/log.ts` — 構造化ログ
- `src/worker/features/auth/` — `auth.controller.ts` / `auth.service.ts` / `auth.repository.ts` / `auth.types.ts` / `require-owner.ts`
- `src/worker/features/page/` — `page.controller.ts` / `page.service.ts` / `page.repository.ts` / `page.types.ts` /
  `page-doc.ts`（文書の状態遷移と「閲覧トークンで読めるか」の純粋関数）/ `passphrase-hash.ts`（合言葉の保存形式と照合）
- `src/worker/features/media/` — `media.controller.ts` / `media.service.ts` / `media.repository.ts` / `media.types.ts` /
  `media-http.ts`（アップロードの入力検証、Range・条件つき取得、応答ヘッダーの組み立ての純粋関数）
- `src/worker/features/viewing/` — `viewing.controller.ts` / `viewing.service.ts` / `viewing.repository.ts` / `viewing.types.ts`

機能の依存方向は `media → page`、`viewing → page`、各機能 → `auth`（編集者判定とトークンの発行・検証）のみ。逆向きに依存しない。
「閲覧トークンで読めるか」の判定は page に置き、media と viewing の両方がそれを使う（media は viewing に依存しない）。
`page-doc.ts` の状態遷移は gateId・slug・現在時刻を引数で受ける純粋関数にする。

ブラウザ:

- `src/web/main.tsx` / `app.tsx` — 起動とルーティング（`/`、`/edit`、`/s/:slug`）
- `src/web/lib/api/http.ts` — fetch の共通処理とエラー型
- `src/web/features/auth/` — 初期設定・ログイン画面
- `src/web/features/editor/` — 編集画面（`editor-screen.tsx`、はじまり・手紙・問いかけ・結びの `text-sections.tsx`、
  `moments-section.tsx`、`bgm-section.tsx`、`publish-section.tsx`、`answer-section.tsx`、入力部品の `field.tsx`、`qr-code.tsx`）、
  自動保存（`use-autosave.ts`）、写真の作り直し（`prepare-image.ts`）、音源の種別の補完（`audio-type.ts`）、API呼び出し（`editor-api.ts`）
- `src/web/features/viewer/` — 閲覧ページ（`viewer-screen.tsx`、合言葉の `gate.tsx`、進行を持つ `stage.tsx`、
  各場面の `opening-scene.tsx`・`moments-scene.tsx`・`letter-scene.tsx`・`question-scene.tsx`・`finale-scene.tsx`）、
  進行の純粋関数（`stage-flow.ts`・`moments-playback.ts`）、BGM（`use-bgm.ts`）、写真の先読み（`use-prefetch-images.ts`）、
  回答の状態（`use-answer.ts`）・送信と再送（`deliver-answer.ts`）・端末に残す控え（`src/web/lib/pending-answer.ts`。編集画面からも使う）、
  紙吹雪の演出（`celebration-canvas.tsx`）、縦書きにするかどうかの判定（`vertical-fit.ts`）、
  見つからないときの画面（`not-found-screen.tsx`）、API呼び出し（`viewer-api.ts`）
- `src/web/lib/format-date-time.ts` — 日時の表示 / `src/web/lib/random-id.ts` — 画面側で付ける乱数ID
- `src/web/lib/error-boundary.tsx` — 想定外の失敗のときの読み込み直しの案内 / `retry-import.ts` — 分割ファイルの読み込みのやり直し /
  `boot-indicator.tsx` — 読み込み中の表示
- `src/shared/http/api-error.ts` — エラー応答の共通の形
- `src/web/styles/` — デザイントークンと共通スタイル（見た目の決まりは 3.4.3）
- `public/_headers` — CSP・Referrer-Policy・noindex / `public/robots.txt` — 検索の巡回を断る

設定・CI:

- `wrangler.jsonc` / `vite.config.ts` / `vitest.config.ts` / `playwright.config.ts` / `tsconfig*.json` / `eslint.config.js`
- `.github/workflows/ci.yml` — lint・型検査・単体/結合テスト・ビルド・E2E
- `.github/workflows/deploy.yml` — Cloudflare への公開（手動実行のみ。トークンは Cloudflare を呼ぶ手順にだけ渡す）/
  `.github/wrangler-quiet.sh` — wrangler の出力を実行ログに流さずに実行する / `.github/redact.sed` — 失敗時に出す行の伏せ字

### 3.6 判断済みの論点

- 永続化は R2 のみ：デプロイ時に作るものを1つに減らす。文書は1つ・編集者は1人なので、条件付き書き込みで整合を守れる
- 初期設定は「最初にアクセスした人が編集者」：追加の秘密値設定なしでデプロイを1コマンドにするため。
  既に `auth/owner.json` があれば作らない（条件付き作成）。デプロイ直後に設定する旨を手順書に書く
- パスワードはブラウザで鍵導出し、サーバーは導出値のSHA-256だけを持つ：無料枠のCPU制限内で、保存値からの総当たりを重くする
- 合言葉は salt付きSHA-256：低エントロピー前提。防御は推測できない slug と試行回数制限で行う（security.md の割り切り）
- 写真は常にブラウザで再エンコード：容量削減と、EXIF（位置情報）の除去を兼ねる
- 動画クリップは扱わない（要件定義のスコープ外）。iOSでの再生差異と容量上限のリスクを本番前に抱えない
- QRコードの生成は小さな依存ライブラリを使い、自前実装しない
- キャッシュ：`/api/*` は `Cache-Control: no-store`。メディアは `private, max-age=3600`
  （本番で写真を前後に送り直したときに再取得で止まらないよう、閲覧者のブラウザにだけ短時間残す。共有キャッシュには残さない。
  非公開化・合言葉の変更の後も、すでに見た端末には最大1時間残る。その端末は元々見られた相手なので受容する）
- 署名トークンは、発行した文字列と1文字でも違えば通さない（同じバイト列になる別表記の base64url も拒否する）
- 保存済み文書が読めないときのエラーには、文書の中身を含めない（ログにページの内容を出さないため）
- 受容したリスク（セキュリティレビューの指摘を見送ったもの。理由を記録する）：
  - ログインの失敗回数は全体で1本の窓。ホスト名を知る第三者が誤ったログインを送り続けると、新しい端末からのログインを妨害できる。
    ログイン済みの端末（Cookie 30日）と閲覧は影響を受けないため、v1 では接続元ごとの分離を見送る（結合テストで「ロック中も既存のCookieは通る」を固定する）
  - 編集者トークンはログアウトしても期限まで有効（Cookieを消すだけ）。全端末の強制ログアウトは v1 では持たない
  - 合言葉の試行回数も、ページ（gateId）ごとに1本の窓を全員で共有する。URLを知る人が誤った合言葉を送り続けると、
    まだ解錠していない端末からは開けなくなる（解錠済みの端末は影響を受けない）。対処はURLの作り直し（README に記載）
  - パスワードを忘れたときの手順（`auth/owner.json` の削除）は、内容が入ったまま「最初にアクセスした人が編集者」に戻る。
    削除から再設定までの短い間だけ成立するため、手順側（すぐ再設定する）で受ける
  - 画面のURL（`/s/<slug>`）は静的アセットとして配信され、Worker を通らない。http から https への移動はブラウザ側で行う。
    `workers.dev` は最初から https で接続されるため実害はない。独自ドメインでは Always Use HTTPS を有効にする（README に記載）
- 公開（デプロイ）は `npm run deploy` のほか、GitHub Actions の `Deploy`（手動実行）でも行える。
  公開リポジトリの実行ログは誰でも読めるため、wrangler の出力は実行ログに流さない（失敗時に、アカウントのメールアドレスや
  アカウント名を出力することがある）。失敗したときだけ、エラーの行とエラーコードの行を、公開先のアドレス・アカウントID・
  メールアドレスを伏せて出す。main への push では公開しない（依存ライブラリの更新が、確認なしにトークンつきで動かないように）

## 4. テスト影響範囲

- 既存テストなし（新規リポジトリ）。本プランがテスト基盤（単体・結合・E2E）を導入する

## 5. 新規テストケース

### 単体（Vitest / Node）

- 合言葉の正規化：前後・途中の空白を除く／全角数字・全角英字を半角に／大文字小文字を同一視／空白だけは空文字
- 失敗回数の窓：9回目の失敗後は許可・10回目の失敗後は拒否／窓の終了ちょうどで再び許可／窓の途中は残り秒数を返す
- 署名トークン：正しい鍵と用途で検証成功／ペイロード改ざん・署名改ざん・別の鍵で失敗／期限ちょうどは失敗・1ms前は成功／
  用途違い（viewer を owner として検証）は失敗／形式が壊れた文字列は例外にならず失敗
- 定数時間比較：同一は真／1バイト違い・長さ違いは偽
- メディア受け入れ判定：画像8MBちょうどは可・1バイト超は不可／音源25MBちょうどは可・1バイト超は不可／
  `image/svg+xml`・`text/html` は不可／kind=image に `audio/mpeg` は不可／0バイトは不可
- ページ内容スキーマ：空の初期値は妥当／caption 140字は可・141字は不可／moments 60件は可・61件は不可／
  answers 2件は可・3件は不可／mediaId の形式違反は不可／未知のキーは落とす
- シーン組み立て：すべて空ならシーンなし／全セクションありで opening→moments→letter→question→finale の順／
  手紙が空なら飛ばす／問いかけ文があって答えが0件なら question を含めない／finale だけ内容があれば finale を含める
- 鍵導出：RFC 7914 の PBKDF2-HMAC-SHA256 既知ベクトル（passwd/salt/1回）と一致／salt が違えば結果が違う
- パスワード方針：7文字は不可・8文字は可
- ページ文書の状態遷移：内容保存で revision が1増える／合言葉の設定・解除・slug再生成で gateId が変わる／
  ヒントだけの変更では gateId が変わらない
- 画像の収め方：長辺が上限以下ならそのまま／横長・縦長を比率を保って縮小／端数は四捨五入し1px未満にならない
- ムービーの表示時間：caption なしは下限／長い caption は上限で頭打ち
- 閲覧の進行：オープニングの次は最初の場面／最後の場面の次は結び／結びがなければ最後の場面でとどまる／場面が0なら結びへ
- 写真ムービーの再生位置：次へ・前へ／表示できない写真は飛ばす／すべて表示できなくても見終えた状態になって止まらない／
  表示時間ちょうどで次へ進む／見終えた後は進まない
- 参照メディア：写真とBGMのIDを重複なく返す／保存済みと編集中のどちらかが参照していれば「参照されなくなった」に含めない
- 閲覧トークンで読めるか：公開中かつ gateId 一致のときだけ真
- 音源の種別：報告された音源の種別はそのまま／空や汎用の種別は拡張子から補う／補った種別は許可リストに入っている
- 日時の表示：指定した地域の時刻で `年.月.日 時:分`／読めない文字列は空文字

実装レビューで追加（単体）:
- APIの呼び出し：本文のない成功は undefined／エラー応答は状態コードつき／成功でも本文が読めなければ通信の失敗／
  受信中の切断は通信の失敗／15秒で時間切れ／アップロードは15秒では切らない／keepalive を渡す
- 分割ファイルの読み込み：失敗したら間隔をあけてやり直す／決めた回数で失敗を投げる
- 回答の送信：通信の失敗・5xx・429 は間隔を広げて回数の上限なく送り直す（間隔は15秒まで）／
  このアプリが返した拒否（`invalid_choice`・`locked`・`not_found`）は送り直さない／
  それ以外の 4xx（公衆Wi-Fiの認証画面など）は送り直す／画面を離れたらやめる
- 縦書きの組み方：短い文は大きい字／列が足りなくなる長さから中くらいの字／それでも足りなければ横書き／
  改行と空の行は列として数える／符号が2つ分の字も1字として数える
- 縦書きの1列の長さ：短い文は字数ぶん／2列以上になる文は列の長さをそろえる／そろえても列の数は増やさない／
  句読点が列の頭に来る長さは選ばない／改行があればいちばん長い行／空でも1字ぶん
- 縦書きの列の数え方：句読点・小さいかな・長音は列の頭に置かない／開くかっこは列の末に置かない／
  改行で区切った文は、行の途中で折り返さない大きさを優先する
- 回答の控え：保存と読み出し／壊れた控えは無視／答えのボタンの文言が変わっていたら使わない／
  6時間ちょうどは使い、1ms 超えたら使わない／日時が読めない・未来の控えは使わない／保存領域が使えなくても例外にしない
- 写真の読み込み状態：時間切れで飛ばす／読み込めている写真は飛ばさない／飛ばした写真もあとで届けば表示できる／
  待つ時間はふだん6秒・2枚つづけて時間切れになったら1.5秒・1枚読めたら6秒に戻る
- メディアを外した内容：指定したメディアの写真だけを順序を保って外す／BGMなら BGM なしにする／文章は変えない
- 上限値の固定：画像 8MB・音源 25MB・写真 60 件・画像の寸法 20000px

### 結合（Vitest + workerd + ローカルR2。R2をモックしない）

認証:
- 未設定の status は `setupDone:false`／setup 成功で Cookie が付き、status が `authenticated:true` になる
- 2回目の setup は 409 で、最初のパスワードが有効なまま
- 正しい proof で login 成功／誤りは 401 で残り回数が減る／10回失敗後は正しい proof でも 429
- logout 後は編集APIが 401／改ざんした Cookie は 401
- `Origin` が別サイトの POST は 403／`Origin` なしの POST も 403

ページ:
- 未ログインの `GET /api/page`・`PUT /api/page/content` は 401
- 初回 GET で空のページができ、slug が形式どおり。2回目の GET も同じ slug
- 内容保存で revision が増え、再取得で同じ内容／古い baseRevision は 409 で内容が変わらない／上限超過の内容は 400
- 合言葉の設定後、応答と保存文書の公開部分に合言葉そのものが含まれない
- slug 再生成後、旧 slug の閲覧APIは 404

メディア:
- 未ログインのアップロードは 401／`image/svg+xml` は 415／上限超過は 413／`Content-Length` なしは 411
- アップロードしたバイト列を編集者が同一内容で取得でき、Content-Type と `nosniff` が付く
- Cookie なしの `GET /media/:id` は 401／形式違反のIDは 404／存在しないIDは 404
- `Range: bytes=0-9` に 206 と `Content-Range` を返す
- ページが参照中のメディアの削除は 409／参照を外した後は 204 で、以後 404

閲覧:
- 存在しない slug は 404／非公開ページは Cookie なしで 404、編集者セッション＋preview指定では open（preview:true）
- 合言葉つき公開ページ：`open` は locked で、内容・宛名を含まない／content は 401／メディアは 401
- 誤った合言葉は 401 で残り回数が減る／10回失敗後は正しい合言葉でも 429
- 正しい合言葉（全角・空白入りの表記ゆれ）で 200、以後 content とメディアが取れる
- 合言葉を変更すると、以前の閲覧Cookieでは content が 401
- 合言葉なしの公開ページ：`open` が Cookie を発行し、content が取れる
- 回答：記録されて日時が付く／2回目は最初の記録が返る／範囲外の choice は 400／問いかけに答えが無いページでは 400
- 非公開に戻すと、閲覧Cookieがあっても content・メディア・回答が 404（メディアは 401）
- 編集者は回答を取得・削除でき、削除後は再び回答できる

レビューで追加（結合）:
- 編集者専用の全ルート（page 5本・media 2本・answer 2本）を表形式で：Cookieなしは 401 で状態が変わらない／
  閲覧Cookieだけでも 401／閲覧トークンを `mem_owner` に入れても 401
- ロック中の `POST answer` は 401 で回答が記録されない／公開・合言葉あり・編集者Cookieのみの `POST answer` も 401 で記録されない／非公開では 404 で記録されない
- 状態表の全マス／編集者でない主体が preview を付けても通常の閲覧者として扱われる
- 誤った合言葉・誤った proof を30本同時に送ると、401 は高々10本で残りは 429（200 は0本）
- 合言葉つきページに空文字・空白だけの合言葉を送っても開かない
- ログインが 429 でロックされている間も、既存の編集者Cookie・閲覧Cookieは通る
- 閲覧トークンでは、ページが参照していないメディアIDは 404
- URLの作り直し後・合言葉の変更後・解除後、旧閲覧Cookieでは content とメディアが 401。解錠し直せば取れる
- Cookieなしの `Range`・`If-None-Match` つきメディア取得も 401／401 の本文に内容・宛名・メディアIDが含まれない
- 並行実行：setup 2本は 201 と 409 が1件ずつ／初回 `GET /api/page` 2本は同じ slug／異なる回答2本は記録1件で同じ記録を返す
- 10回失敗で 429 → 合言葉を変更 → 新しい合言葉で 200／ヒントだけの変更では閲覧Cookieが有効なまま／
  URLの作り直し・合言葉変更で回答の記録が消えない
- 空白だけの合言葉は 400／ヒント60字は可・61字は 400／`Range` の各形と `If-None-Match` の 304／
  `kind`・寸法の不正値は 400／PUT・DELETE の Origin 検証／R2 の `page/doc.json` に合言葉の平文が無い／応答喪失の再送は成功扱い

実装レビューで追加（結合）:
- 状態表の全マス（9行 × 5操作）を表形式で：状態コードに加え、拒否のマスでは内容・メディアID・ヒントが応答に含まれないこと、
  閲覧Cookieを発行しないこと、回答が記録されないことを確かめる（`viewing-matrix.test.ts`）
- JSON 本文の上限：Content-Length のないストリーム本文が上限を超えると 413／多バイト文字はバイト数で数える／上限ちょうどは通る
- ログ：info は「初期設定の完了・公開状態の切り替え・回答の記録」だけ／拒否や 500 のログに slug・合言葉・トークン・内容が出ない

### E2E（Playwright。テストごとに専用のアプリを起動）

- 完走：初期設定 → 写真2枚アップロード・文面入力 → 合言葉設定 → 公開 → 別のブラウザコンテキストでURLを開く →
  合言葉入力 → 開始 → ムービー → 手紙 → 問いかけ → 答える → フィナーレ表示 → 編集画面に回答が表示される（スマホ幅で実行）
- 誤った合言葉ではエラーが表示され、ページの内容（宛名）が画面に存在しない
- 自動保存：入力後に「保存済み」になり、再読み込み・再ログイン後も内容が残る
- 未ログインで `/edit` を開くとログイン画面になり、誤ったパスワードではエラーが出る
- 非公開ページのURLは「見つかりません」になる
- プレビュー：非公開のまま最後まで見られ、答えても編集画面の回答が「未回答」のまま
- 手紙が空のページは、ムービーの次に問いかけへ進む

レビューで追加（E2E）:
- 編集者の端末で通常のURLを開くと合言葉の画面が出て、通って答えると編集画面に回答が出る（プレビューのテストと対）
- 公開中のページをプレビューで最後まで見て答えても、編集画面は未回答のまま
- 写真3枚を並べ替えて1枚削除し、再読み込み後も閲覧側でも順序・枚数・一言が一致する
- 長辺3000px・EXIFつきの画像をアップロードすると、保存物が `image/jpeg`・長辺2048px・EXIFなしになる（FR-003）
- 応答ヘッダーに `Referrer-Policy: no-referrer` と noindex が付く（ストーリー2-6）
- 公開でQRが表示され、非公開に戻すと閲覧側が「見つかりません」になる
- 2つの端末で編集すると、後から保存した側に衝突の通知と復帰の操作が出る（FR-009）
- 存在しないメディアを指す写真を含むページでも、その写真を飛ばして最後まで進む（NFR-004）

実装レビューで追加（E2E。通信の失敗は、ブラウザの圏外の再現と通信の切断で起こす）:
- 圏外で答えても結びまで進み、電波が戻ると回答が記録される
- 圏外で答えたあとページを離れても、次に開いたときに回答が記録される
- 写真の途中で圏外になっても残りをまとめて飛ばさず、電波が戻れば待っていた写真が出る
- 画面のファイルが届かないとき、読み込み直しの案内が出て、読み込み直すと見られる
- 保存の応答が届かなくても、続きを書いて保存でき、衝突の案内は出ない
- 写真を送っている間は、プレビューとログアウトを押せない
- 上書きするとき、ほかの端末で削除された写真は外してから保存する
- 上書きの確認が終わるまで「最新を読み込む」は押せない。確かめられなかった写真は外さない
- はじめたときに音楽を取れなくても、通信が戻ったあとの次のタップで流れはじめる
- 送れないまま端末に残った答えは、編集画面で気づいて消せる。消したあとは、あらためて選んだ答えが記録される

見た目のレビューで追加（E2E）:
- 一言が長く改行が多い写真でも、写真は小さくなりすぎず、一言は画面の中に収まる
- 手紙の画面は、便箋の中だけが動く（ページ全体は画面の高さを超えない）

## 6. 実装順

1. 基盤（設定ファイル・テスト基盤・CI）— 主担当（上位モデル）
2. `src/shared/` の純粋関数とスキーマ：失敗するテスト → 最小実装 — 主担当（APIの契約を先に固定する）
3. Worker の lib と各機能（auth → page → media → viewing）：失敗する結合テスト → 実装 —
   サブエージェントに委任（本プランとルールだけを渡す。契約は手順2で固定済み）
4. ブラウザ側（auth → editor → viewer）— 主担当。3と並行して進める（見た目の作り込みを含むため上位モデル）
5. E2E：失敗するE2E → 画面との結合の修正 — 主担当
6. 実装完了後、観点別レビュー3体（design / edge-case / security）を並列で走らせ、P0/P1を修正（3ラウンドまで）
7. スマホ幅でのスクリーンショット確認（静的レビューでは捕まらない表示崩れの確認）

## 7. コミット前テスト実行

- `npm run lint && npm run typecheck`
- `npm test` — 全単体・結合テスト
- `npm run build && npm run test:e2e` — 全E2E

## 8. スコープ外

- 動画クリップの埋め込み、ムービーの動画ファイル書き出し
- 複数ページ・複数編集者・閲覧者アカウント
- 写真保管庫としての機能（タイムライン・アルバム・検索・自動取り込み）
- パスワードの再設定フロー（忘れた場合は R2 の `auth/owner.json` を削除し、**続けてすぐ**初期設定をやり直す。
  削除から再設定までの間は「最初にアクセスした人が編集者」に戻るため。手順書に記載）
- 独自ドメイン、アクセス解析、多言語対応

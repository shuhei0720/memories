#!/usr/bin/env bash
# wrangler を実行する。出力は実行ログに流さない（公開リポジトリの実行ログは誰でも読めるため。
# wrangler は失敗時に、アカウントのメールアドレスやアカウント名を出力することがある）。
# 失敗したときだけ、原因の種類が分かる行（[ERROR] と [code: 番号]）を、伏せ字にしてから出す。
set -u

output="$(mktemp)"
npx wrangler "$@" > "$output" 2>&1
status=$?

if [ "$status" -ne 0 ]; then
  echo "wrangler $1 が失敗しました（終了コード $status）。原因の種類が分かる行だけを表示します:"
  grep -E '\[ERROR\]|\[code: [0-9]+\]' "$output" | sed -E -f "$(dirname "$0")/redact.sed" || true
fi
rm -f "$output"
exit "$status"

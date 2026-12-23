# 実行ログから、公開先のアドレス（workers.dev のサブドメイン）とアカウントIDを伏せる
s#[A-Za-z0-9.-]+\.workers\.dev#(非表示).workers.dev#g
s#[0-9a-f]{32}#(非表示)#g

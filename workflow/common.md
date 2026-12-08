# ワークフロー共通の指示（各ステップの冒頭に入れる）

- リポジトリのルート ROOT は `/tmp/ws/development/formal-methods-samples`。無ければ `find /tmp/ws -maxdepth 4 -name PLAN.md -path '*formal-methods-samples*'` で探す
- 最初に `ROOT/PLAN.md` の「3. 共通の作り方」と、担当サンプルの `SPEC.md` を読む。SPEC.md が唯一の要件。SPEC.md は書き換えない
- 最初に `bash ROOT/scripts/setup-tools.sh` を実行する。既定のシェルは /bin/sh なので、以後は `bash -c 'source /tmp/fmtools/env.sh; ...'` の形で実行する。ツールはワークスペースの外に入る
- 書き込んでよいのは担当のディレクトリだけ。他のサンプル・ルートのファイルは変更しない。chmod も担当のディレクトリ内だけ
- **git のコマンドは一切実行しない**（git status・git diff も不可。並列のステップと同期が衝突する）。変更の確認は `find`・`diff`・`sha256sum` で行う
- 外部の npm パッケージは使わない。Python は z3-solver・hypothesis・pytest のみ
- **成果物は小さな単位ですぐファイルに書き出す**。設計だけで止まらない。1 ファイル書いたら実行して確かめ、次に進む。途中で終わっても、書いたファイルは残る
- 終わる前に担当の `run.sh` を `bash run.sh` で実行し、exit 0 を確かめる。最終出力には、run.sh の要約、metrics.json の内容、変異ごとの反例の要約、残る課題を書く

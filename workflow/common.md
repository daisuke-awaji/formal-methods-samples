# ワークフロー共通の指示（各ステップの冒頭に入れる）

- リポジトリのルート ROOT は `/tmp/ws/development/formal-methods-samples`。無ければ `find /tmp/ws -maxdepth 4 -name PLAN.md -path '*formal-methods-samples*'` で探す
- 最初に `ROOT/PLAN.md` の「3. 共通の作り方」と、担当サンプルの `SPEC.md` を全て読む。SPEC.md が唯一の要件。SPEC.md は書き換えない
- 最初に `bash ROOT/scripts/setup-tools.sh` を実行し、以後のコマンドは `source /tmp/fmtools/env.sh` の後で実行する（ツールはワークスペースの外に入る。ワークスペースにツール本体を置かない）
- 書き込んでよいのは担当のディレクトリだけ。他のサンプル・ルートのファイルは変更しない
- git の操作（commit・branch・push など）はしない
- 外部の npm パッケージは使わない。Python は z3-solver・hypothesis・pytest のみ
- 終わる前に担当の `run.sh` を実行し、exit 0 を確かめる。最終出力には、run.sh の要約、metrics.json の内容、変異ごとの反例の要約、残る課題を書く

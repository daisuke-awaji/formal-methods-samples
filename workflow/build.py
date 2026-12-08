"""Builds workflow/samples.json (run_workflow definition, retry run) from common.md."""
import json
import pathlib

HERE = pathlib.Path(__file__).parent
COMMON = (HERE / "common.md").read_text(encoding="utf-8")
DEV = "019d8fdb-5706-7469-8d06-d1f0aa17bf92"  # Software Developer
MODEL = "global.anthropic.claude-opus-5-5"

NO_GIT = "git のコマンドは一切実行しない（git status・git diff も不可）。変更の確認は find・diff・sha256sum で行う。成果物は編集しない。`bash -c 'source /tmp/fmtools/env.sh; ...'` で実行する（無ければ先に `bash ROOT/scripts/setup-tools.sh`）。"

FULL_CRITERIA = NO_GIT + """
次の全てを、自分でコマンドを実行して確かめる。1 つでも満たさなければ、根拠（コマンドと出力）つきで差し戻す。
1. 担当の `bash run.sh` が exit 0
2. run.sh が、正しい形式仕様の検証成功・全変異で反例が出ること・照合テストの成功を、それぞれ実際に確かめている（変異の結果を無視して成功にしていない。試しに変異 1 つを正しい版に置き換えると run.sh が失敗することを、作業用コピー（/tmp 下）で確かめる）
3. SPEC.md の全要件 R* が README のトレーサビリティ表にあり、形式仕様の該当箇所とテスト名が実在する
4. SPEC.md の「わざと誤らせる版」の必須数を満たし、各変異が SPEC に書かれた要件の違反として検出されている
5. SPEC.md の「照合の要件」を満たしている（件数・方法）。形式仕様を実装側に書き写しただけの循環した照合になっていない
6. evidence/metrics.json が PLAN.md 3.3 の全項目を持ち、値が run.sh の実行結果と一致する
7. README に、形式検証が保証しない範囲（検証の範囲・継ぎ目）が書かれている"""

A_FORMAL_CRITERIA = NO_GIT + """
次を自分で確かめ、満たさなければ根拠つきで差し戻す。
1. formal/ に正しい仕様と TLC 用の MC モジュール・cfg があり、TLC で R1〜R8 のうち SPEC が形式仕様で確かめると定めた性質が全て検査され、合格する
2. formal/buggy/ に SPEC の必須数以上の変異があり、それぞれ TLC で SPEC の要件の違反として反例が出る
3. `bash run.sh` が exit 0 で、正しい仕様の合格と全変異の反例を出力の文字列で判定している（java の終了コードに頼っていない）
4. 状態数と検査時間が evidence/ に記録されている"""


def step(step_id, prompt, criteria, depends=None):
    s = {"id": step_id, "agentId": DEV, "modelId": MODEL, "prompt": prompt,
         "review": {"agentId": DEV, "modelId": MODEL, "criteria": criteria, "maxIterations": 2}}
    if depends:
        s["dependsOn"] = depends
    return s


A_FORMAL = COMMON + """
# 担当（前半：形式仕様）

担当ディレクトリは `ROOT/samples/a-tlaplus-inventory/`（TLA+ / TLC）。前回の実行ではファイルが 1 つも作られなかった。今回は次の順に、1 つずつ書いて実行して確かめる。実装と照合は後半のステップが行うので、このステップでは書かない。

1. `formal/Inventory.tla`（SPEC のモデル）と `formal/MCInventory.tla`・`formal/MCInventory.cfg`。列の定数は MC の .tla で定義し、cfg で `Qty <- MCQty` のように渡す（cfg に `<<...>>` は書けない）
2. TLC で合格することを確かめる：`java -XX:+UseParallelGC -cp $TLA2TOOLS tlc2.TLC -workers auto -config MCInventory.cfg MCInventory.tla`。状態が増えすぎる場合は定数を小さくする
3. `formal/buggy/` に変異を SPEC の必須数以上。少なくとも「版を確かめない書き戻し → R2」「sold からの解放 → R4」を入れる。それぞれ TLC で反例が出ることを確かめる
4. `run.sh`（形式仕様の部分）：TLC の出力の文字列（`No error has been found` と `Error:`・`is violated`）で合否を判定する。java の終了コードは違反時も 0 になることがあるので頼らない。正しい仕様の合格と全変異の反例を必須とし、どれかが違えば exit 1。後半のステップが照合を追記できるよう、関数に分けておく
5. `evidence/` に TLC のログ、状態数、検査時間を残す

前回わかったこと：cfg の CONSTANTS に列を直接書くとエラーになる。`PrintT` と `-continue` は動く。
"""

A_IMPL = COMMON + """
# 担当（後半：実装と照合）

担当ディレクトリは `ROOT/samples/a-tlaplus-inventory/`。前半のステップが formal/ と run.sh（形式仕様の部分）を作り、レビューに合格している。formal/ の仕様は変えない（不具合があれば前半のステップに差し戻す）。次の順に、1 つずつ書いて実行して確かめる。

1. `impl/`：SPEC に従った Node.js の実装（InventoryStore、reserve・confirm・release）、種を指定できる決定的スケジューラ、JSON Lines のトレース出力。`impl/naive.js`（版を確かめない素朴な実装）も作る
2. `test/`：実装のトレースを TLA+ の列に変換し、TLC で各遷移が Next を満たすかを検査する（トレースを定数にした検査用モジュールを生成し、Init でトレースの先頭、各ステップで「次の状態がトレースの次の要素と等しく、かつ Next を満たす」を確かめる）。件数は SPEC の数以上。naive.js のトレースが不合格になることも確かめる。TLC の起動回数が多すぎて遅い場合は、複数のトレースを 1 つのモジュールにまとめる
3. run.sh に照合を組み込み、`evidence/metrics.json`（PLAN.md 3.3 の全項目）を出力する
4. `README.md`：全 R* の、仕様の箇所とテスト名を対応させたトレーサビリティ表と、検証が保証しない範囲
"""

C_IMPL = COMMON + """
# 担当

担当ディレクトリは `ROOT/samples/c-alloy-rbac/`（Alloy 6）。前回の実行で次のものができている。まず中身を読み、続きから作る。

- `formal/rules.als`・`world.als`・`static.als`・`dynamic.als`・`enum.als` と `formal/buggy/` の変異 5 本（M1〜M5）
- 正しい仕様では、static（R1〜R7）と dynamic（R8、R9、到達状態の R2・R3・R5）で反例なし。M3 だけ反例を確認済み
- 全件列挙（`-r 0 -t json`）の件数：4 User・2 Team で、Ticket ちょうど 1 なら 240 件、ちょうど 2 なら 1,770 件、3 以下なら 13,758 件（約 56 秒、141 MB）
- `var` を含むモデルの `-t json` 出力には Ticket と Live の値が出ない。動的な反例は `-t text` の出力を解析する

Alloy の実行は `java -jar $ALLOY_JAR exec -f -o <出力ディレクトリ> <file.als>`。出力ディレクトリは担当ディレクトリ内の `evidence/tmp/`（.gitignore 済み）か /tmp 下にする。

次の順に、1 つずつ書いて実行して確かめる。

1. M1、M2、M4、M5 を実行し、狙った assert で反例が出ることを確かめる（狙いどおりでなければ変異を直す）
2. `impl/rbac.js`：SPEC から手書きする `can` と `apply`（.als を書き写さない）
3. `test/`（node:test）：全件列挙の結果と実装の許可・拒否を、全組み合わせ（ユーザー×操作×チケット×Assign の相手）で照合する。範囲は 2 Ticket 以下を基本とし、時間に余裕があれば 3 Ticket 以下にする。範囲と件数は README に書く。変異の反例を回帰テストにする
4. `run.sh`：正しい仕様の全 check で反例なし、各変異で狙った assert の反例（出力の文字列で判定）、照合テストの成功、を全て必須とし、どれかが違えば exit 1。`evidence/metrics.json`（PLAN.md 3.3 の全項目）を出力する
5. `README.md`：全 R* の、assert 名と実在するテスト名を対応させたトレーサビリティ表、列挙の範囲と件数、形式検証が保証しない範囲（範囲の上限、対称性除去、.als と JS の継ぎ目、var モデルの JSON 出力の問題）
"""


def review_only(sample):
    return f"""{COMMON}
# 担当（レビューのみ）

`ROOT/samples/{sample}/` は前回の実行で完成しているが、同期の衝突でレビューまで進まなかった。このステップでは**ファイルを編集せず**、次の基準を自分でコマンドを実行して確かめ、項目ごとに合否と根拠（コマンドと出力）を報告する。不合格の項目には、直し方の案を書く。run.sh が evidence/ を書き換えるのは構わない。

{FULL_CRITERIA}
"""


REVIEW_ONLY_CRITERIA = "報告が基準 1〜7 の全項目について、合否と、実際に実行したコマンドと出力の根拠を含んでいること。ファイルの編集（run.sh による evidence/ の更新を除く）や git の実行をしていないこと。"

workflow = {
    "goal": "形式手法サンプルの再実行：A（TLA+）を形式仕様と実装の 2 段階で作り、C（Alloy）を続きから完成させ、B（Dafny）と D（Z3）をレビューする",
    "maxConcurrency": 3,
    "steps": [
        step("a_formal", A_FORMAL, A_FORMAL_CRITERIA),
        step("c_impl", C_IMPL, FULL_CRITERIA),
        step("review_b", review_only("b-dafny-ledger"), REVIEW_ONLY_CRITERIA),
        step("review_d", review_only("d-z3-decision-table"), REVIEW_ONLY_CRITERIA),
        step("a_impl", A_IMPL, FULL_CRITERIA, ["a_formal"]),
    ],
}

(HERE / "samples.json").write_text(json.dumps(workflow, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
print("wrote workflow/samples.json")

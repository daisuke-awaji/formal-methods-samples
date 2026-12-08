"""Builds workflow/samples.json (run_workflow definition) from common.md and per-step instructions."""
import json
import pathlib

HERE = pathlib.Path(__file__).parent
COMMON = (HERE / "common.md").read_text(encoding="utf-8")
DEV = "019d8fdb-5706-7469-8d06-d1f0aa17bf92"  # Software Developer
WORKER_MODEL = "global.anthropic.claude-opus-5-5"
REVIEW_MODEL = "global.anthropic.claude-opus-5-5"

SAMPLE_REVIEW = """次の全てを、自分でコマンドを実行して確かめる（成果物は編集しない）。1 つでも満たさなければ、根拠（コマンドと出力）つきで差し戻す。
1. `source /tmp/fmtools/env.sh`（無ければ先に ROOT/scripts/setup-tools.sh）の後、担当の run.sh が exit 0
2. run.sh が、正しい形式仕様の検証成功・全変異で反例が出ること・照合テストの成功を、それぞれ実際に確かめている（変異の結果を無視して成功にしていない）
3. SPEC.md の全要件 R* が README のトレーサビリティ表にあり、形式仕様の該当箇所とテスト名が実在する
4. SPEC.md の「わざと誤らせる版」の必須数を満たし、各変異が SPEC に書かれた要件の違反として検出されている
5. SPEC.md の「照合の要件」を満たしている（件数・方法）。形式仕様を実装側に書き写しただけの循環した照合になっていない
6. evidence/metrics.json が PLAN.md 3.3 の全項目を持つ
7. SPEC.md が変更されておらず、担当ディレクトリ以外に書き込んでいない
8. README に、形式検証が保証しない範囲（検証の範囲・継ぎ目）が書かれている"""

SAMPLES = {
    "sample_a": ("samples/a-tlaplus-inventory", "TLA+ / TLC", """
- トレース検証は TLC で行うことを第一とする（実装のトレースを TLA+ の列に変換し、TLC で各遷移が Next を満たすか検査する）。代替手段にする場合は SPEC の条件に従い、理由を README に書く
- TLC は `java -XX:+UseParallelGC -cp $TLA2TOOLS tlc2.TLC -workers auto` で実行できる。状態が増えすぎる場合は定数を小さくする"""),
    "sample_b": ("samples/b-dafny-ledger", "Dafny", """
- Dafny は `dafny verify` / `dafny translate js` / `dafny build --target:js` が使える（Z3 4.15.4 が PATH にあり、Dafny 4.11.0 で動作確認済み）
- 生成された JavaScript は外部パッケージなしで node から実行できることを確認済み
- assume・{:verify false}・{:axiom} を使っていないことを run.sh で grep して確かめる"""),
    "sample_c": ("samples/c-alloy-rbac", "Alloy 6", """
- Alloy は `java -jar $ALLOY_JAR exec -f -o <出力ディレクトリ> <file.als>` で実行できる。aarch64 ではネイティブ SAT ソルバーが使えないため SAT4J で動く（"findPlatform unknown" のログは無視してよい）。`java -jar $ALLOY_JAR exec --help` で繰り返し列挙などのオプションを確かめる
- 全件列挙の件数が大きすぎる場合は範囲を小さくし、範囲と件数を README に書く"""),
    "sample_d": ("samples/d-z3-decision-table", "Z3", """
- Python から `import z3` で使える（PYTHONPATH は env.sh で設定済み）。pytest は `python3 -m pytest`
- SPEC の決定表 v1 が R1〜R6 を満たすことは計画段階で確認済み。満たさない結果が出たら、検査プログラムの誤りを先に疑う"""),
}


def sample_step(step_id, path, tool, extra):
    return {
        "id": step_id,
        "agentId": DEV,
        "modelId": WORKER_MODEL,
        "prompt": f"{COMMON}\n# 担当\n\n担当ディレクトリは `ROOT/{path}/`（{tool}）。その SPEC.md の要件を、PLAN.md の共通の作り方に従って実装する。\n\n# このサンプル固有の注意\n{extra}\n",
        "review": {"agentId": DEV, "modelId": REVIEW_MODEL, "criteria": SAMPLE_REVIEW, "maxIterations": 2},
    }


INTEGRATE = f"""{COMMON}
# 担当

4 つのサンプルの統合。このステップだけは、ルートの README.md・scripts/・.github/・evidence/ と、PLAN.md 末尾への「8. 結果」節の追記に書き込んでよい（samples/ 配下は変更しない。不具合を見つけたら、その上流ステップに差し戻す）。

1. `ROOT/scripts/verify-all.sh` を実行し、4 サンプル全てが PASS することを確かめる
2. verify-all.sh を拡張し、各 `samples/*/evidence/metrics.json` から比較表（Markdown）を `ROOT/evidence/summary.md` に書き出す
3. ルート README.md の「状態」を更新し、比較表と、各ツールの向き不向き（どんな問題に使うか、どこまで保証するか、導入と実行の手間）の考察を追加する。考察は各サンプルの README と evidence に基づいて書く
4. `.github/workflows/verify.yml` が x86_64 の ubuntu-24.04 で動くか、setup-tools.sh の x86_64 分岐を読んで確かめる（このステップでは CI を実行できないので、確かめた内容を最終出力に書く）
5. PLAN.md の末尾に「8. 結果」節を追記する（各サンプルの検証時間・変異の検出数・照合テスト数、計画との差分）
"""

INTEGRATE_REVIEW = """自分でコマンドを実行して確かめる（成果物は編集しない）。満たさなければ根拠つきで差し戻す。
1. ROOT/scripts/verify-all.sh が exit 0 で、4 サンプル全て PASS
2. ROOT/evidence/summary.md の数値が各 metrics.json と一致する
3. README の比較表と考察が、各サンプルの README・evidence の事実と矛盾しない
4. samples/ 配下が統合ステップで変更されていない"""

workflow = {
    "goal": "形式手法（TLA+ / Dafny / Alloy / Z3）で仕様から厳密に実装する 4 サンプルを、PLAN.md と各 SPEC.md に従って実装・検証し、統合する",
    "maxConcurrency": 3,
    "steps": [sample_step(k, *v) for k, v in SAMPLES.items()] + [
        {
            "id": "integrate",
            "agentId": DEV,
            "modelId": WORKER_MODEL,
            "dependsOn": list(SAMPLES),
            "prompt": INTEGRATE,
            "review": {"agentId": DEV, "modelId": REVIEW_MODEL, "criteria": INTEGRATE_REVIEW, "maxIterations": 2},
        }
    ],
}

(HERE / "samples.json").write_text(json.dumps(workflow, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
print("wrote workflow/samples.json")

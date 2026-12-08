# D：契約方式の決定表（Z3 / SMT）

## 1. 題材とツールの選定理由

架空の「サンプル商事」の社内規程で、発注の契約方式を決める決定表（7 規則）を題材にします（[SPEC.md](SPEC.md)）。
決定表は改訂のたびに「穴（どの規則にも当てはまらない入力）」や「重なり（2 つの規則に同時に当てはまる入力）」が生まれやすくなります。
金額は 0〜1 兆円の整数なので、全件を試すことはできません。SMT ソルバーの Z3 は整数の線形算術を記号のまま扱えるので、
**全ての入力について**穴も重なりもないことを数秒もかけずに証明できます。違反があれば、具体的な反例（区分・金額・真偽値）を返します。

## 2. 実行方法

```bash
../../scripts/setup-tools.sh   # 初回のみ（/tmp/fmtools に導入）
./run.sh                       # 検証 → 変異の検出 → 照合テスト → metrics.json。全て成功で exit 0
```

| ファイル | 内容 |
|---|---|
| `formal/table_v1.json` | 決定表 v1（データ）。条件は小さな式の言語（`and`/`or`/`not`/`lt`/`le`/`gt`/`ge`/`eq`/`ne`、マクロ `U`） |
| `formal/dtable.py` | 決定表の読み込みと検査（未知の演算子・型の誤り・再帰マクロを拒否）、具体値の評価器、Z3 への変換 |
| `formal/check.py` | 任意の決定表 JSON について R1〜R6 を Z3 で検査。違反は反例と当てはまった規則を表示して exit 1。`--gen-cases` で境界値ケースを生成 |
| `formal/buggy/*.json` | わざと誤らせた版 5 つ。各ファイルの `expect_violations` に、検出されるべき要件を書く |
| `impl/procurement.py` | `decide(category, amount, urgent, sole_source) -> Method`。決定表 JSON を読まず、`if` の分岐で手書き |
| `test/generated_cases.json` | `check.py` が生成した境界値・到達ケース（312 件）。期待値は決定表の評価器の結果 |
| `test/test_*.py` | 照合テスト（pytest＋hypothesis） |
| `evidence/` | `verify_v1.log`、`mutant_*.log`、`mutants.log`、`tests.log`、`metrics.json` |

run.sh の手順：

1. `check.py formal/table_v1.json --gen-cases` で R1〜R6 を検査し、成功したら境界値ケースを生成して `test/generated_cases.json` を更新する（違反のある表からは生成しない）
2. `formal/buggy/*.json` を 1 つずつ検査する。exit 1 で、かつ `expect_violations` の要件が全て違反として報告されたときだけ「検出」と数える
3. `pytest` で照合テストを実行する
4. `evidence/metrics.json` を書き出す。変異の検出数が総数と一致しない、またはテストが 1 件でも失敗すれば exit 1

## 3. トレーサビリティ表

| 要件 | 形式仕様の該当箇所（`formal/check.py`） | Z3 への問い（unsat なら成立） | 照合テスト |
|---|---|---|---|
| R1 網羅性 | `Checker.r1` | `domain ∧ ¬(T1 ∨ … ∨ T7)` | `test_generated_cases.py::test_generated_case`（境界値の全件）、`test_random.py::test_impl_matches_table`（評価器は当てはまる規則が 0 件なら例外） |
| R2 排他性 | `Checker.r2` | 21 組の各組 `domain ∧ Ti ∧ Tj` | 同上（評価器は当てはまる規則が 2 件以上でも例外。Unique ヒットポリシー） |
| R3 単調性 | `Checker.r3` | 2 つの入力のコピーで、同じ区分・`urgent = sole_source = false`・`a1 < a2` で、厳しさ(規則 i) > 厳しさ(規則 j) となる組。厳しさの順に入らない方式がこの条件で出ることも違反とする | 同上（境界 `S(c)`・`Q(c)`・`D` の ±1 で方式の切り替わりを確認） |
| R4 例外の上限 | `Checker.r4` | `EmergencyDirect` の規則 ∧ `amount > E`、`SmallDirect` の規則 ∧ `amount > S(c)` | `boundary:E`・`E+1`、`boundary:S(c)`・`S(c)+1` のケース |
| R5 定数の前提 | `Checker.r5`（具体値で `S(c) < Q(c) < E < D` を確認）、`Checker.r5_parametric`（定数を記号にして「前提 ⇒ R1 ∧ R2」を証明し、前提の各項を 1 つずつ崩すと穴か重なりが出ることを示す） | `in_range ∧ premise ∧ (穴 ∨ 重なり)` | `test_equivalence.py::test_impl_constants_match_table`（実装の定数＝表の定数） |
| R6 到達可能性 | `Checker.r6` | 各規則 `domain ∧ Ti` が sat であること（unsat なら死んだ規則） | `test_generated_cases.py::test_cases_cover_every_rule_and_constant`（全規則の到達例と全定数の −1・ちょうど・+1 が含まれる） |
| 入力の範囲 | `Z3Model.domain`（`0 ≤ amount ≤ 10^12`） | — | `test_invalid.py`（負の値・上限超え・小数・文字列・bool・未知の区分・真偽値でない flag で `ValueError`。hypothesis で範囲外の整数 300 例） |
| 実装＝表（任意） | — | `test_equivalence.py::test_impl_equivalent_to_table`：実装の分岐を Z3 の式に**手で書き写し**、`domain ∧ impl ≠ table` が unsat | — |

照合テストの内訳（計 338 件）：生成ケース 312 件＋網羅チェック 1 件、hypothesis の差分テスト 1 件（3,000 例。金額は全範囲・0〜2 億・定数の ±3 から混ぜて生成、`derandomize=True` で再現可能）、範囲外入力 22 件、等価性の証明 2 件。

## 4. 変異ごとの反例の要約

`evidence/mutants.log` より。全 5 件を検出（5/5）。

| 変異 | 誤り | 検出された要件 | Z3 の反例 |
|---|---|---|---|
| `m1_t4_strict_q` | T4 の `amount ≤ Q(c)` を `<` に | R1（＋R5 の記号版） | `Service, 10,000,000, urgent=F, sole=F` で当てはまる規則なし（`amount = Q(Service)` の穴） |
| `m2_t3_drop_not_u` | T3 の `¬U` を外す | R2（＋R5 の記号版） | `Goods, 500,001, urgent=T, sole=T` で T2 と T3 が重なる |
| `m3_q_construction_over_e` | `Q(Construction)` を 60,000,000 に（`E` 超え） | R5（前提違反）、R1 | 前提 `Q(c) < E` が工事で崩れる。`Construction, 60,000,000, urgent=T, sole=F` で穴（`U` が偽になるのに `¬urgent` の T4 にも当たらない）。記号版の R5 は成立するので、「規則は正しく、定数が前提を破った」と切り分けられる |
| `m4_t5_t6_gap_at_d` | T5 を `amount < D` に（T6 の `D < amount` と合わせて） | R1（＋R5 の記号版） | `Construction, 100,000,000, urgent=F, sole=F` で穴（`amount = D`） |
| `m5_t7_drop_category` | T7 の `c ≠ Construction` を外す | R2、R3（＋R5 の記号版） | `Construction, 50,000,001` で T5 と T7、`100,000,001` で T6 と T7 が重なる。R3 では `20,000,001` で T7(GeneralTender)、`20,000,002` で T5(DesignatedTender) と厳しさが下がる組 |

v1 の R5 記号版では、前提の各項を 1 つずつ崩すと Z3 が穴・重なりを見つけます（`evidence/verify_v1.log` の `[INFO] R5` 行。例：`S(c) < Q(c)` を崩すと T1 と T5 が重なる）。R1・R2 がこの前提に依存することの証拠です。

照合テストが実装の誤りを捉えることも手元で確認しました（作業用の複製で `procurement.py` を書き換えて実行）：`amount <= SMALL_LIMIT` → `<` で 13 件失敗、`amount <= DESIGNATED_LIMIT` → `<` で 3 件失敗、緊急の上限 `E` を外すと 31 件失敗。

## 5. 形式仕様と実装の間に残るギャップ

- **決定表 JSON と SPEC.md の対応は人が確認する**：`table_v1.json` は SPEC の表を手で書き写したものです。書き写しの誤りは、R1〜R6 を満たす限り Z3 では見つかりません（例：T4 と T5 の方式名を入れ替えても R1・R2・R6 は成立します。R3 は捉えます）。
- **実装の正しさは照合テストによる**：`procurement.py` は検証済みコードではありません。境界値（全定数の ±1、全区分×真偽値の全組み合わせ）と 3,000 例のランダム差分テストで一致を確かめていますが、全入力の保証ではありません。
- **等価性の証明は手で書き写した式に対するもの**：`test_equivalence.py` の `impl_as_z3` は実装の `if` の連鎖を手で Z3 の式に書き写したものです。定数は実装のモジュールから読みますが、分岐の構造は書き写しなので、実装の分岐を変えて書き写しを直さなければ、証明は実際のコードについて何も言いません（そのずれは境界値テストと差分テストが捉えます）。
- **評価器と Z3 への変換は同じ JSON を別々に解釈する**：`Table.eval_bool`（Python の値）と `Z3Model.compile`（Z3 の式）の 2 つがあり、両者の一致は証明していません。生成ケースの到達例については、評価器でもその規則に当たることを `gen_cases` の中で確かめています。
- **R3 の解釈**：「厳しさが下がらない」を、`urgent = sole_source = false` で出る全ての方式が厳しさの順（4 方式）に入り、`a1 < a2` で厳しさ(a1) ≤ 厳しさ(a2) と定式化しました。
- **R5 の記号版の範囲**：定数を記号にした証明は、各定数を `0..10^12` の範囲に置いたうえでのものです。
- **入力の型**：SPEC は「整数でない値は `ValueError`」とします。実装は `bool`（Python では `int` の部分型）も整数でないとして拒否し、区分・真偽値の型の誤りも `ValueError` にしました（SPEC は金額の範囲外だけを明示しているため、ここは解釈です）。

## 6. metrics.json

```json
{
  "sample": "d-z3-decision-table",
  "tool": "Z3 4.15.4 (z3-solver, Python)",
  "verify_seconds": 0.194,
  "verify_size": "46 Z3 queries for R1-R6 on table_v1 (incl. parametric R5 over symbolic constants); 7 rules; 312 boundary/witness cases generated",
  "mutants_total": 5,
  "mutants_detected": 5,
  "conformance_tests": 338,
  "conformance_passed": 338,
  "loc_spec": 58,
  "loc_formal": 630,
  "loc_impl": 50,
  "loc_test": 113
}
```

`verify_seconds` は境界値ケースの生成（追加で 84 回の Z3 問い合わせ）を含む、手順 1 全体の時間です。値は実行のたびに `evidence/metrics.json` に書き出されます。

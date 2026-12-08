# A：在庫の同時引当（TLA+ / TLC）

## 1. 題材とツールを選んだ理由

1 つの商品の在庫を複数の注文が同時に引き当てる。素朴な「読んで、足りれば減らして書き戻す」は、読みと書きの間に割り込まれると更新が失われ、二重販売になる（`SPEC.md`）。
問題の中心は**段階の割り込み順**なので、状態機械を書いて全ての割り込み順を網羅的に調べられる TLA+ / TLC を選んだ。版番号つきの compare-and-swap（CAS）で書き、二重販売が起きないこと（安全性）と、弱公平の下で注文がいつか片付くこと（進行性）を検査する。

## 2. 実行方法

```bash
bash ../../scripts/setup-tools.sh   # 初回のみ。/tmp/fmtools に JDK と tla2tools.jar を入れる
./run.sh                            # すべて成功なら exit 0
```

run.sh の順序：① 正しい仕様 2 モデルを TLC で検査 → ② 変異 4 つで反例が出ることを確認 → ③ 照合テスト（`node --test test/conformance.test.js`）→ ④ `evidence/metrics.json` を出力。
トレース件数は `TRACE_SEEDS`（既定 150、モデルごと・実装ごと）で変えられる。

| パス | 中身 |
|---|---|
| `formal/Inventory.tla` | 仕様本体（`Init`・`Next`・`Fairness`・性質） |
| `formal/MCInventory*.tla/.cfg` | モデル（定数） |
| `formal/buggy/` | 変異 4 つ |
| `impl/store.js` | `InventoryStore`（`read()`・`compareAndSet(expectedVersion, newRemaining)`） |
| `impl/orders.js` | `OrderSystem`：`reserveRead`・`reserveWrite`（＝reserve の 2 段階）、`confirm`、`release`、`snapshot()` |
| `impl/naive.js` | 版を確かめずに書き戻す誤った実装（`NaiveOrderSystem`） |
| `impl/scheduler.js` | 種つき PRNG（mulberry32）による決定的スケジューラと JSON Lines 出力。`node impl/scheduler.js <seed> <stock> <q,q,..> [naive]` |
| `test/tla-trace.js` | トレース → TLA+ 列の変換、検査用モジュールの生成、TLC の起動 |
| `test/conformance.test.js` | 照合テスト（`node:test`） |
| `evidence/` | TLC ログ、`mutants-summary.txt`、`conformance.log`・`conformance-summary.txt`、`traces/`（JSON Lines と生成した TLA+ モジュール・TLC ログ）、`metrics.json` |

## 3. トレース検証の方法

1. スケジューラは、終状態でない注文から 1 つを種つき乱数で選び、その注文の次の 1 段階（`Read`／`Reject`・`CasOk`・`CasFail`／`Confirm`・`Release`）を実行する。各段階の後に `snapshot()` で TLA+ の 6 変数と同じ形の状態（`remaining, version, status, pc, readRem, readVer`）を 1 行の JSON で出す。`release` を選ぶ確率は種により 0.2／0.5／0.8。
2. テストは JSON Lines をファイルに書き、**読み戻したもの**を TLA+ のタプルの列に変換する。
3. 1 つのモデルの全トレース（150 本）を定数 `T` に入れた検査用モジュール `Trace*.tla` を生成する（`EXTENDS Inventory`）。
   - `TInit`：`tr \in 1..Len(T)` でトレースを選び、変数を `T[tr][1]` にする。`ok = Init`
   - `TNext`：変数を `T[tr][k+1]` にし、`ok' = ok /\ Next`（`Next` は Inventory の定義そのもの。JS に書き写していない）。最初に `Next` を満たさなかった段 `bad` を記録
   - 各トレースの末尾で `PrintT(<<"VERDICT", tr, ok, bad, Finished>>)`
4. TLC の起動はモデル×実装で 1 回ずつ（計 4 回＋小さな検査 2 回）。150 本で約 1 秒。

## 4. トレーサビリティ表

| 要件 | 形式仕様の該当箇所（`formal/Inventory.tla`） | 照合テスト（`test/conformance.test.js`） |
|---|---|---|
| R1 二重販売の禁止 | 不変条件 `R1_NoOversell` | `trace_S2_impl_satisfies_Next`・`trace_S3_impl_satisfies_Next`（全遷移が `Next` を満たすので、TLC が示した不変条件がトレース上でも成り立つ）、`trace_handmade_lost_update_rejected`（naive で 2 件 reserved・残数 1 になり TLC が不合格） |
| R2 数量の保存 | 不変条件 `R2_Conservation` | 同上、`trace_S2_naive_rejected`・`trace_S3_naive_rejected` |
| R3 残数は負にならない | 不変条件 `R3_NonNegative`、`TypeOK` | `trace_S*_impl_satisfies_Next`、`impl_store_cas`（負の値の書き込みは RangeError） |
| R4 状態遷移 | `R4_Transitions`・`R4_TerminalStable`（`[][...]_vars`） | `trace_S*_impl_satisfies_Next`、`impl_illegal_transitions`、`trace_checker_sanity`（段の飛ばしを検出） |
| R5 引当の条件 | `Reject`・`CasOk` の前提、`R5_ReserveCondition` | `trace_S*_impl_satisfies_Next`（`Reject` を含むトレース S2 128 本・S3 105 本）、`impl_illegal_transitions` |
| R6 並行性（読む・CAS・再試行） | `Read`・`CasOk`・`CasFail` | `trace_S*_impl_satisfies_Next`（`CasFail` を含むトレース S2 118 本・S3 127 本）、`impl_store_cas`、`trace_handmade_lost_update_rejected`（正しい実装は同じ順序で `CasFail(2)`） |
| R7 確定と解放 | `Confirm`・`Release`、`R7_ConfirmRelease`・`R7_RemainingOnlyByStatus` | `trace_S*_impl_satisfies_Next`（`Release` を含むトレース S2 90 本・S3 104 本）、`trace_checker_sanity`（残数を戻さない解放を不合格にする） |
| R8 進行性 | `Fairness`（注文ごとの WF）、`R8_Progress` | `trace_S*_impl_satisfies_Next` で全トレースが終状態に達すること（`Finished`）を確認。ただし有限の実行なので、時相性質そのものの照合ではない（6 節） |
| 照合の要件：決定的スケジューラ | — | `impl_determinism` |
| 照合の要件：素朴な実装を検出 | `Next`（`CasOk` の `version = readVer[o]`） | `trace_S2_naive_rejected`・`trace_S3_naive_rejected`・`trace_handmade_lost_update_rejected` |

`trace_S*_naive_rejected` は判定を 2 方向で確かめる：古い版での書き込み（直前の `version` ≠ `readVer[o]` の `CasOk`）があるトレースは必ず不合格で、最初の不合格の段がその書き込みに一致すること、無いトレースは合格すること。

## 5. 変異ごとの反例（TLC、Stock=2、Qty=⟨1,1,2⟩）

| 変異 | 誤り | TLC が示したこと |
|---|---|---|
| `NaiveWrite` | 版を確かめずに書き戻す | `R2_Conservation` 違反：`Read(2)`, `Read(1)`, `CasOk(1)` で残数 1、`CasOk(2)` が古い読み値 2 から書いて残数 1。注文 1・2 が reserved で合計 3 ＞ 2（失われる更新）。並列ワーカーでは R1 が先に出ることもあるので、期待値は R1 または R2 |
| `ReleaseFromSold` | `sold` からも解放できる | `R4_Transitions` 違反：`CasOk(1)`, `Confirm(1)`, `Release(1)` で sold → released |
| `DoubleRelease` | `released` をもう一度解放できる | `R2_Conservation` 違反：`Release(1)` を 2 回行い残数 3 ＞ 2 |
| `NoRetryFairness`（任意） | 引当の段階に公平性が無い | `R8_Progress` 違反：注文 1 が `Read` の後に足踏みし続け、`new` のまま |

実装側の変異として `impl/naive.js` を照合で検出した：S2 で 150 本中 118 本、S3 で 150 本中 127 本が TLC で不合格（残りは割り込みが起きず古い版での書き込みが無かった実行で、許される振る舞い）。

## 6. 形式検証と照合が保証しない範囲（ギャップ）

- **モデルの大きさ**：TLC が全状態を調べたのは Stock=2・Qty=⟨1,1,2⟩（600 状態）と Stock=3・Qty=⟨1,2,2⟩（786 状態）だけ。注文 4 件以上、数量 3 以上、在庫 4 以上は調べていない。照合も同じ 2 つの定数でだけ行った。
- **照合は標本**：実装のトレースは種 1〜150 の 2×150 本で、全割り込み順ではない。「調べたトレースは仕様の振る舞い」であって、実装の全実行が仕様に従う証明ではない。
- **並行性の実体**：実装はシングルスレッドの協調的スケジューラで段階を交互に進める。各メソッドの原子性は JavaScript の逐次実行に頼っている。実際の DB・複数プロセス・ネットワーク越しのストアの CAS の原子性、障害、タイムアウトは対象外。
- **Release の粒度**：仕様の `Release` は「残数への加算と版の更新」を 1 段の原子操作としている。実装は 1 段の中で `read` と `compareAndSet` を行い、割り込みが無いので CAS は必ず成功する（失敗したら例外）。本物の並行環境で release を CAS ループにするなら、仕様に段階を足す必要がある。
- **R8（進行性）**：TLC は弱公平の仮定の下で `R8_Progress` を示した。実装のスケジューラは一様乱数なので、有限の実行で全注文が終状態に達することは確かめたが、無限の実行に対する時相性質はトレース検証では確かめられない。CAS が負け続けないことは公平性の仮定に頼っている。
- **トレースの観測点**：照合するのは `snapshot()` が出す 6 変数だけ。`snapshot()` 自体が内部状態を正しく写すこと、トレースに現れない内部状態（例：`qty` の配列）は検査していない。
- **版番号**：仕様では上限なし（有限のモデルなので状態は有限）。実装の `version` は JavaScript の数値で、2^53 を超える場合は考えていない。
- **入力の妥当性**：`Stock ≥ 1`・`qty ≥ 1` は実装で RangeError にしているが、仕様では `ASSUME` で前提にしているだけ。

## 7. metrics.json

```json
{
  "sample": "a-tlaplus-inventory",
  "tool": "TLC 2026.12.06.053005",
  "verify_seconds": 1.41,
  "verify_size": "MCInventory: 600 distinct states (Stock=2, Qty=<<1,1,2>>); MCInventory3: 786 distinct states (Stock=3, Qty=<<1,2,2>>)",
  "mutants_total": 4,
  "mutants_detected": 4,
  "conformance_tests": 9,
  "conformance_passed": 9,
  "loc_spec": 34,
  "loc_formal": 180,
  "loc_impl": 189,
  "loc_test": 237
}
```

`verify_seconds` は正しい仕様の 2 モデルの TLC 実行時間の合計（実行ごとに少し変わる）。`conformance_tests` は `node:test` のテスト数（うち 4 本がそれぞれ 150 本のトレースを TLC で検査する）。

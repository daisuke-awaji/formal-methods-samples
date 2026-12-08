# サンプル B：口座台帳（Dafny）

## 1. 題材とツールを選んだ理由

入金・出金・振替と取引履歴の検索を持つ小さな口座台帳（要件は [SPEC.md](SPEC.md) の R1〜R11）。
お金を扱うので「残高は負にならない」「振替で総額は変わらない」「失敗した操作は何も変えない」を、テストではなく**証明**で保証したい。
Dafny は事前条件・事後条件・ループ不変条件・停止性（`decreases`）を検証器（Boogie＋Z3）で証明し、証明済みのコードをそのまま JavaScript に変換できる。仕様と実装が同じファイルにあり、生成コードを使えば「証明したコード」と「動くコード」の間の手作業の継ぎ目が最小になる。

## 2. 実行方法

```bash
../../scripts/setup-tools.sh   # 初回のみ（/tmp/fmtools に導入）
./run.sh                       # すべて成功なら exit 0
```

run.sh の流れ：

| 段階 | 内容 | 失敗にする条件 |
|---|---|---|
| 0 | `formal/` 以下に `assume`・`{:verify false}`・`{:axiom}` がないか grep | 1 つでも見つかる |
| 1 | `dafny verify formal/Ledger.dfy`（さらに `--isolate-assertions` で証明責務の数を数える） | エラーが 1 つでもある |
| 2 | `formal/buggy/*.dfy` を 1 つずつ検証し、**検証が失敗し、しかも狙った要件の節で失敗した**ことを確かめる | 検証が通る、または狙いと違う理由で失敗する |
| 3 | `dafny translate js --include-runtime` で生成し直し、コミット済みの `impl/generated/Ledger.js` と比較 | 差分がある（生成物が古い・手で編集された） |
| 4 | `node --test`（`NODE_PATH` を外し、外部パッケージなしで動くことも確かめる） | テストが 1 つでも失敗 |
| 5 | `evidence/metrics.json` を書き出す | — |

生成物を作り直すとき：`dafny translate js formal/Ledger.dfy --include-runtime --output impl/generated/Ledger`（`Ledger-js.dtr` は `.gitignore` 済み）。

## 構成

```
formal/Ledger.dfy          形式仕様＋検証済み実装（Valid()、事後条件、二分探索）
formal/buggy/M1..M4.dfy    わざと誤らせた版（先頭行に何を変えたかを書いてある）
impl/generated/Ledger.js   Dafny が生成した JavaScript（Dafny ランタイム込み、コミット対象）
impl/bignumber-shim.js     Dafny ランタイムが require する bignumber.js の代わり（BigInt で整数演算だけ実装）
impl/ledger.js             adapter：number ⇔ Dafny int、Dafny のデータ型 ⇔ 文字列・オブジェクトの変換だけ
test/reference.js          素朴な参照モデル（配列と Map だけ。SPEC.md から直接書いた）
test/requirements.test.js  R1〜R11 の例のテスト
test/conformance.test.js   参照モデルとのランダム差分テスト（種 20261208、1,200 列）
evidence/                  run.sh の出力（検証ログ、変異ごとの反例、TAP、metrics.json）
```

## 3. トレーサビリティ表

形式仕様の行番号は `formal/Ledger.dfy` のもの。`[Rn]` のコメントが該当箇所の目印。

| 要件 | 形式仕様の該当箇所 | 照合テスト |
|---|---|---|
| R1 入金 | `Deposit` の事後条件 `ValidId(id) && ValidAmount(amount) ==> r == Ok`、`r == Ok ==> bal == old(bal)[id := old(bal)[id] + amount]` | `R1 deposit: ...`、差分テスト |
| R2 出金 | `Withdraw` の事後条件 `(... old(bal)[id] >= amount) ==> r == Ok`、`... old(bal)[id] < amount ==> r == InsufficientFunds`、`bal == old(bal)[id := ... - amount]` | `R2 withdraw: succeeds ...`、`R2 withdraw: InsufficientFunds ...`、差分テスト |
| R3 振替 | `Transfer` の事後条件 `(... from != to ... old(bal)[from] >= amount) ==> r == Ok`、`bal == old(bal)[from := ...][to := ...]`、`from == to ==> r == SameAccount` | `R3 transfer: moves ...`、`R3 transfer: from = to ...`、`R3 transfer: InsufficientFunds ...`、差分テスト |
| R4 失敗は何も変えない | 3 操作すべての `ensures r != Ok ==> bal == old(bal) && hist == old(hist)` | `R4 failures change neither ...`、差分テスト（失敗後の残高・履歴も比較） |
| R5 残高は負にならない | `Valid()` の `forall i :: 0 <= i < n ==> bal[i] >= 0`（全操作の requires / ensures） | `R5 balances never go negative` |
| R6 総額の保存 | `ghost function Sum`、補題 `SumUpdate`。事後条件 `Sum(bal) == Sum(old(bal))`（振替）、`+ amount`（入金）、`- amount`（出金） | `R6 total: ...` |
| R7 他の口座に影響しない | 3 操作すべての `ensures forall i :: 0 <= i < n && i != ... ==> bal[i] == old(bal)[i]` | `R7 accounts not involved are untouched`、差分テスト |
| R8 履歴と残高の一致 | `ghost function Replay`・`Effect`、補題 `ReplayAppend`。`Valid()` の `forall i :: 0 <= i < n ==> bal[i] == Replay(hist, i)` | `R8 balances equal replay of history from zero` |
| R9 履歴は追記のみ | `Valid()` の `forall k :: 0 <= k < \|hist\| ==> hist[k].seqNo == k + 1`、事後条件 `r == Ok ==> hist == old(hist) + [Record(\|old(hist)\| + 1, ...)]` | `R9 history is append-only ...`、差分テスト（履歴全体を比較） |
| R10 履歴の検索 | `FindFirstAtOrAfter` の事後条件（`0 <= pos <= \|hist\|`、`pos` より前は `seqNo < s`、以降は `seqNo >= s`）、ループ不変条件、`decreases hi - lo`、補題 `ValidSorted` | `R10 FindFirstAtOrAfter: empty ...`、`R10 ...: boundaries and split property`、差分テスト（各列の後に s = -1..len+2 で比較） |
| R11 エラーの優先順位 | 各操作の事後条件の連鎖：`!ValidId ==> InvalidAccount`、`ValidId && from == to ==> SameAccount`、`... && !ValidAmount ==> InvalidAmount`、`... && old(bal)[..] < amount ==> InsufficientFunds` | `R11 error priority: ...`、差分テスト |
| 証明の要件 | `Valid()` に R5・R8・R9。全操作が `requires Valid()` / `ensures Valid()`。`assume` 等の不使用は run.sh 段階 0 で検査 | — |

## 4. 変異ごとの反例の要約

`evidence/mutants.txt` に全文がある。run.sh は、各変異が**狙った要件の節**で失敗したことまで確かめる。

| 変異 | 何を誤らせたか | Dafny が示したこと |
|---|---|---|
| M1_no_same_account_check（SPEC の変異 1） | `Transfer` から `from == to` の確認を外す | `ensures ValidId(from) && ValidId(to) && from == to ==> r == SameAccount`（R3/R11）が `return InvalidAmount` の経路で証明できない。`from = to` かつ金額が範囲外のとき `InvalidAmount` を返してしまう、という反例経路 |
| M2_bsearch_hi_mid_minus_1（SPEC の変異 2） | 二分探索で `hi := mid` を `hi := mid - 1` にする | ループ不変条件 `0 <= lo <= hi <= \|hist\|`（`lo = mid = hi - 1` で `hi < lo` になりうる）と `forall k :: hi <= k < \|hist\| ==> hist[k].seqNo >= s`（`mid - 1` の要素は `seqNo >= s` とは限らない）が保たれない（R10） |
| M3_withdraw_strict_gt（SPEC の変異 3） | 出金の残高確認を `bal[id] <= amount` で拒否（＝ `>` を要求） | `ensures (... old(bal)[id] >= amount) ==> r == Ok`（R2）が `return InsufficientFunds` の経路で証明できない。残高と金額が等しいときに失敗する |
| M4_failure_appends_history（SPEC の変異 3） | 振替が `InsufficientFunds` で失敗するときも履歴に追加する | `ensures Valid()` のうち `bal[i] == Replay(hist, i)`（R8）が証明できない。残高は変わらないのに履歴だけ増え、履歴と残高がずれる。R4 の事後条件より先に `Valid()` が破れたと報告される |

さらに、検証器だけでなくテストも効いていることを手で確かめた：生成コードの振替の残高確認を `amount - 1` にずらすと、差分テストが `result mismatch: seed=20261308 n=2 trace=deposit(1,685923) withdraw(-3,82) transfer(0,1,1)` などの最小に近い反例列で失敗する（ただし run.sh の段階 3 が先に「生成物が古い」として止める）。run.sh 自体の検査（`assume` の混入、`{:verify false}`、生成物の手編集、検出されない変異の追加）も、作業用コピーでそれぞれ exit 1 になることを確かめた。

## 5. 形式仕様と実装の間に残るギャップ

- **形式仕様が要件を正しく写しているか**は人が確かめる部分。トレーサビリティ表と変異で確認の手がかりを残したが、証明されたのは「Dafny の事後条件」であって SPEC.md の日本語そのものではない
- **Dafny のコンパイラと JavaScript ランタイムは信頼の基盤（TCB）**。生成コードが Dafny の意味論どおりに動くことは証明されていない。差分テストはこれを標本的に確かめるだけ
- **`impl/bignumber-shim.js` は手書き**。Dafny のランタイムは `bignumber.js` を require するが、外部 npm パッケージは使わない方針なので、BigInt で整数演算だけを実装した代わりを adapter が注入している。この shim は証明の対象外で、テストでだけ確かめている（Dafny の `int` は無制限なので BigInt で正確に表せる。小数は扱わず、渡されれば例外にする）
- **adapter は安全な整数（±2^53）だけを受け付ける**。それを超える残高は Dafny 側では正しく扱えるが、adapter の `fromInt` が例外を投げる。SPEC に残高の上限はないので、極端に多くの入金を重ねた場合はここが制約になる
- adapter は生成ファイルを `new Function` で読み込む（生成コードに `module.exports` がないため）。読み込むのはリポジトリ内の固定パスのファイルだけ
- 記録のフィールド名：`seq` は Dafny の予約語なので形式仕様では `seqNo` とし、adapter で `seq` に名前を変えて返す
- 台帳は 1 つのオブジェクトを 1 スレッドから使う前提。並行アクセスや永続化（ディスクへの保存、障害からの復旧）は扱わない
- 入力の型：Dafny の `int` は整数だけ。JavaScript から小数や文字列を渡すと adapter が `TypeError` を投げる（SPEC の失敗理由の列挙には入らない）
- ランダム差分テストは口座数 1〜4、1 列あたり最大 40 操作の範囲。全ての操作列を試したわけではない（全ての入力についての正しさは証明側が担う）

## 6. metrics.json

run.sh 実行時の値（`evidence/metrics.json`）。`verify_seconds` は環境により変わる。

```json
{
  "sample": "b-dafny-ledger",
  "tool": "Dafny 4.11.0 (Z3 4.15.4)",
  "verify_seconds": 1.95,
  "verify_size": "23 verification tasks / 356 isolated assertions (proof obligations), 0 errors",
  "mutants_total": 4,
  "mutants_detected": 4,
  "conformance_tests": 28,
  "conformance_passed": 28,
  "random_sequences": 1200,
  "random_operations": 24583,
  "loc_spec": 37,
  "loc_formal": 254,
  "loc_impl": 122,
  "loc_test": 276
}
```

`loc_impl` は手書きの `impl/ledger.js` と `impl/bignumber-shim.js` の非空行数（生成された `impl/generated/Ledger.js` 1,570 行は含まない）。`conformance_tests` は node:test のテスト数（R1〜R11 の例 15 件＋差分テストのバッチ 12 件＋網羅確認 1 件）。

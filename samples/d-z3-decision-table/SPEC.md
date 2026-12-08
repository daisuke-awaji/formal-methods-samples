# SPEC D：契約方式の決定表（Z3 / SMT）

## 背景

架空の会社「サンプル商事」の社内規程で、発注の契約方式を決定表で決めている。決定表は改訂のたびに「どの規則にも当てはまらない穴」や「2 つの規則に同時に当てはまる重なり」が生まれやすい。
決定表をデータとして書き、Z3 で**全ての入力について**穴も重なりもないことを証明してから、判定関数を実装する。

> この規程は説明用の架空のものです。実在の法令（会計法・予決令など）の基準額とは関係ありません。

## 入力

| 名前 | 型 | 値の範囲 |
|---|---|---|
| `category` | 区分 | `Goods`（物品）・`Service`（役務）・`Construction`（工事） |
| `amount` | 整数（円、税込の予定価格） | `0 ≤ amount ≤ 1,000,000,000,000` |
| `urgent` | 真偽 | 災害などで緊急に必要 |
| `sole_source` | 真偽 | 特定の事業者しか履行できない |

範囲外の金額（負の値、上限超え、整数でない値）は、実装では `ValueError` にする。

## 出力（契約方式）

`SmallDirect`（少額随意契約）・`Quotation`（見積合せ）・`DesignatedTender`（指名競争入札）・`GeneralTender`（一般競争入札）・`SoleDirect`（特命随意契約）・`EmergencyDirect`（緊急随意契約）

## 定数

| 記号 | 意味 | Goods | Service | Construction |
|---|---|---|---|---|
| `S(c)` | 少額の上限 | 500,000 | 1,000,000 | 2,000,000 |
| `Q(c)` | 見積合せの上限 | 5,000,000 | 10,000,000 | 20,000,000 |

- `E = 50,000,000`：緊急随意契約の上限
- `D = 100,000,000`：工事の指名競争入札の上限

## 決定表（正しい版 v1）

「以下」は `≤`、「超」は `<` を表す。`U` は「緊急の特例が使える」ことを表す略記で、`U := urgent ∧ amount ≤ E`。

| 規則 | 条件 | 方式 |
|---|---|---|
| T1 | `amount ≤ S(c)` | SmallDirect |
| T2 | `S(c) < amount ∧ U` | EmergencyDirect |
| T3 | `S(c) < amount ∧ sole_source ∧ ¬U` | SoleDirect |
| T4 | `S(c) < amount ≤ Q(c) ∧ ¬urgent ∧ ¬sole_source` | Quotation |
| T5 | `c = Construction ∧ Q(c) < amount ≤ D ∧ ¬sole_source ∧ ¬U` | DesignatedTender |
| T6 | `c = Construction ∧ D < amount ∧ ¬sole_source` | GeneralTender |
| T7 | `c ≠ Construction ∧ Q(c) < amount ∧ ¬sole_source ∧ ¬U` | GeneralTender |

## 要件（Z3 で証明する性質）

- **R1（網羅性）**：範囲内の全ての入力は、少なくとも 1 つの規則に当てはまる
- **R2（排他性）**：範囲内の全ての入力は、2 つ以上の規則に同時に当てはまらない（ヒットポリシーは DMN の Unique）
- **R3（単調性）**：`category` を固定し、`urgent = sole_source = false` のとき、金額が増えても方式の厳しさは下がらない。厳しさの順は `SmallDirect < Quotation < DesignatedTender < GeneralTender`
- **R4（例外の上限）**：`EmergencyDirect` になるのは `amount ≤ E` のときだけ。`SmallDirect` になるのは `amount ≤ S(c)` のときだけ
- **R5（定数の前提）**：全ての区分で `S(c) < Q(c) < E < D` が成り立つ。R1・R2 がこの前提に依存することを、前提を崩した変異で示す
- **R6（到達可能性）**：どの規則にも、当てはまる入力が少なくとも 1 つある（死んだ規則がない）

## 決定表の表し方

- 決定表は `formal/table_v1.json` に**データ**として書く（条件は小さな式の言語で表す。例：`{"and": [{"gt": ["amount", "S"]}, "U"]}`）
- Z3 による検査プログラム `formal/check.py` は、任意の決定表 JSON を受け取り、R1〜R6 を検査する。違反があれば反例の入力（区分・金額・真偽値）と、当てはまった規則を表示して非 0 で終了する

## わざと誤らせる版（少なくとも 4 つ。`formal/buggy/*.json`）

1. T4 の `amount ≤ Q(c)` を `amount < Q(c)` にする → R1 の反例（`amount = Q(c)` で穴）
2. T3 の `¬U` を外す → R2 の反例（緊急かつ特命で T2 と T3 が重なる）
3. 工事の `Q(Construction)` を 60,000,000 に上げる（`E` を超える）→ R1 または R2 の反例
4. T5 と T6 の境界を `amount < D` と `D < amount` にする → R1 の反例（`amount = D`）
5. （任意）T7 の区分の条件を外す → R2 の反例

## 実装の要件

- Python で `decide(category, amount, urgent, sole_source) -> Method` を実装する（`impl/procurement.py`）
- 実装は決定表 JSON を読まず、`if` の分岐で手書きする（決定表と独立に書いた実装を照合するため）

## 照合の要件

- **境界値テストの自動生成**：`check.py` が Z3 を使い、各規則について当てはまる入力を 1 つ以上と、全ての定数（`S(c)`・`Q(c)`・`E`・`D`）の `−1・ちょうど・+1` を、区分と真偽値の全組み合わせで生成し、決定表の評価結果を期待値として `test/generated_cases.json` に出力する
- `pytest` で、生成したケースの全件について実装が期待値と一致することを確かめる
- `hypothesis` で、ランダムな入力について実装と決定表の評価器が一致することを確かめる（1,000 例以上）
- 範囲外の入力で `ValueError` になることを確かめる
- （任意）実装の分岐を Z3 の式に書き写し、決定表との等価性を証明する。書き写しの手作業が入る点は README に書く

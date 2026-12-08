# 実装計画書：形式手法で仕様から厳密に実装するサンプル集

## 1. 目的

形式手法ツールを 4 種類使い、「日本語の仕様 → 形式仕様 → 機械検証 → 実装 → 実装が仕様どおりかの照合」を一通り回すサンプルを作る。
各サンプルで次の 3 点を**再現可能な証拠**として残す。

1. 形式仕様が要件を満たすことを、ツールが機械的に確かめた（検証ログ）
2. わざと誤らせた設計・実装では、ツールが反例を出して検出した（検証が実際に効いている証拠）
3. 実装が形式仕様と一致することを、仕様から導いたテストで確かめた（照合テスト）

## 2. 対象パターン

| ID | ツール | 得意分野 | 題材 | 実装言語 | 照合の方法 |
|---|---|---|---|---|---|
| A | TLA+ / TLC | 並行処理・分散処理のモデル検査 | 在庫の同時引当（二重販売の防止） | Node.js | 実装の実行トレースを TLC で検証（トレース検証） |
| B | Dafny | 事前・事後条件つきの検証済みプログラム | 口座台帳（振替・残高不変条件・履歴の二分探索） | Dafny → JavaScript を生成し、Node.js から利用 | 生成コードと参照モデルのランダム差分テスト |
| C | Alloy 6 | データモデル・権限モデルの反例探索 | 問い合わせチケットの権限（RBAC＋所有関係＋状態） | Node.js | Alloy で列挙した許可・拒否の全事例と実装を全件照合 |
| D | Z3（SMT） | ルール集合の網羅性・無矛盾性の証明 | 架空の社内規程「契約方式の決定表」 | Python | Z3 が生成した境界値テスト＋ランダム差分テスト |

各題材の要件は `samples/<id>/SPEC.md` に書く。SPEC.md が唯一の入力で、形式仕様も実装もここから作る。

## 3. 共通の作り方（全サンプル共通の規約）

### 3.1 ディレクトリ構成

```
samples/<id>/
  SPEC.md          日本語の仕様（要件 R1..Rn）。実装担当は書き換えない
  formal/          形式仕様（正しい版）
  formal/buggy/    わざと誤らせた版（変異）。少なくとも 2 つ
  impl/            実装
  test/            照合テスト
  run.sh           検証とテストを 1 コマンドで実行。すべて成功なら exit 0
  evidence/        run.sh が出力するログ（検証結果、反例、テスト結果、metrics.json）
  README.md        経緯・結果・トレーサビリティ表
```

### 3.2 run.sh の約束

- 先頭で `source "${FMTOOLS:-/tmp/fmtools}/env.sh"` を読み込む（ツールは `scripts/setup-tools.sh` で導入）
- 次の順で実行する
  1. 正しい形式仕様を検証し、成功することを確かめる
  2. 各 buggy 変異を検証し、**失敗（反例が出る）こと**を確かめる。反例が出なければ run.sh は失敗にする
  3. 照合テストを実行する
  4. `evidence/metrics.json` を書き出す（下記）
- 出力は `evidence/` に保存する。大きな中間生成物（TLC の `states/` など）は `.gitignore` で除外する
- 外部の npm パッケージは使わない（Node.js 標準のみ。テストは `node:test` と `node:assert`）。Python は z3-solver・hypothesis・pytest のみ使う

### 3.3 metrics.json（サンプル間の比較用）

```json
{
  "sample": "a-tlaplus-inventory",
  "tool": "TLC 1.8.0",
  "verify_seconds": 0.0,
  "verify_size": "distinct states / proof obligations / SAT 変数数など、ツール固有の規模指標",
  "mutants_total": 0,
  "mutants_detected": 0,
  "conformance_tests": 0,
  "conformance_passed": 0,
  "loc_spec": 0,
  "loc_formal": 0,
  "loc_impl": 0,
  "loc_test": 0
}
```

### 3.4 README.md の必須項目

1. 題材と、なぜこのツールを選んだか
2. 実行方法（`./run.sh`）
3. トレーサビリティ表：要件 R*n* → 形式仕様の該当箇所（不変条件・事後条件・assert 名） → 照合テスト名
4. 変異ごとの反例の要約（何が誤りで、ツールが何を示したか）
5. 形式仕様と実装の間に残るギャップ（形式検証が保証しない範囲）を正直に書く
6. metrics.json の値

## 4. 進め方

| 段階 | 内容 | 担当 |
|---|---|---|
| 0 | ツールの導入確認（aarch64 で全ツールの動作を確認済み。下記） | 完了 |
| 1 | 計画書・README・各 SPEC.md を作成し、リポジトリを作って main に push | オーケストレーター（このセッション） |
| 2 | 4 サンプルを `run_workflow` で**並列**に実装。各ステップにレビューを付ける | Software Developer エージェント × 4、レビュアー × 4 |
| 3 | 統合：`scripts/verify-all.sh`、CI、ルート README の比較表 | Software Developer エージェント |
| 4 | 全体を手元で再実行し、作業ブランチから PR を作成（計画書の更新も PR に含める） | オーケストレーター（このセッション） |

### 4.1 ワークフローの構成（段階 2〜3）

```mermaid
flowchart LR
  A[sample_a TLA+] --> I[integrate]
  B[sample_b Dafny] --> I
  C[sample_c Alloy] --> I
  D[sample_d Z3] --> I
```

- 並列ステップは `samples/<id>/` 配下だけに書き込む（書き込み先の衝突を防ぐ）
- 各ステップは開始時に `scripts/setup-tools.sh` を実行する（ステップは別のランタイムで動くため）
- ステップ内では git を操作しない。コミットは段階 4 でまとめて行う
- レビュー基準：`run.sh` が exit 0、変異がすべて検出される、トレーサビリティ表に全要件がある、SPEC.md を書き換えていない

## 5. 段階 0 の結果（2026-12-08、aarch64 / Debian 12 / glibc 2.36）

| ツール | 版 | 導入方法 | 備考 |
|---|---|---|---|
| JDK | Temurin 21 | Adoptium の tarball | TLA+ と Alloy 用 |
| TLA+ TLC | 1.8.0 | `tla2tools.jar` | 動作確認済み（不変条件違反で反例を出力） |
| Alloy | 6.2.0 | `org.alloytools.alloy.dist.jar`、`exec` サブコマンド | aarch64 用のネイティブ SAT ソルバーはなく、Java 実装の SAT4J で動く |
| Dafny | 4.11.0 | .NET 8 SDK ＋ `dotnet tool install dafny` | Linux arm64 用のバイナリ配布がないため dotnet tool を使う |
| Z3 | 4.15.4 | GitHub のリリース（Dafny 用）、pip の `z3-solver`（Python 用） | Dafny 4.11 は Z3 4.15.4 で検証できることを確認済み |

Dafny から JavaScript と Python へのコード生成も動作を確認した。導入はおよそ 1 分、容量は約 1.2GB（ワークスペースの外 `/tmp/fmtools` に置く）。

## 6. リスクと対策

| リスク | 対策 |
|---|---|
| 状態数が爆発し、TLC が終わらない | 定数を小さくする（例：在庫 2〜3、利用者 2〜3）。「小さな範囲の仮説」の考え方を README に書く |
| Alloy は有限の範囲しか調べない | スコープを README に明記する。全件照合でスコープ内は網羅する |
| Dafny の生成コードと手書きの継ぎ目でずれる | 継ぎ目（adapter）は薄くし、差分テストで照合する。生成コードはコミットし、run.sh で再生成して差分がないことを確かめる |
| 形式仕様そのものが要件を取り違える | 変異と反例で「仕様が何を禁止しているか」を示し、トレーサビリティ表で要件との対応を人が確認できるようにする |
| CI（x86_64）と手元（aarch64）の違い | setup-tools.sh は両方に対応している。CI ではツールをキャッシュする |
| ワークフローのステップが要件を満たさない | ステップごとのレビュー（最大 2 回の差し戻し）と、段階 4 の手元での再実行 |

## 7. 完了の条件

- `scripts/verify-all.sh` が手元と CI の両方で exit 0
- 4 サンプルすべてで、変異の検出数＝変異の総数
- ルート README に 4 サンプルの比較表（metrics.json から作る）がある

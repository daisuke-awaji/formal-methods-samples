# formal-methods-samples

形式手法ツールを使い、**仕様から厳密にソフトウェアを実装する**サンプル集です。
各サンプルは「日本語の仕様 → 形式仕様 → 機械検証 → 実装 → 実装と仕様の照合」を一通り回し、検証ログと反例を証拠として残します。

| サンプル | ツール | 題材 | 実装 |
|---|---|---|---|
| [A](samples/a-tlaplus-inventory/) | TLA+ / TLC | 在庫の同時引当（二重販売の防止） | Node.js |
| [B](samples/b-dafny-ledger/) | Dafny | 口座台帳（振替・残高の不変条件・二分探索） | Dafny → JavaScript |
| [C](samples/c-alloy-rbac/) | Alloy 6 | 問い合わせチケットの権限モデル | Node.js |
| [D](samples/d-z3-decision-table/) | Z3（SMT） | 契約方式の決定表（架空の社内規程） | Python |

計画の詳細は [PLAN.md](PLAN.md)、各題材の要件は `samples/<id>/SPEC.md` にあります。

## 状態

計画段階です。SPEC.md とツールの導入スクリプトだけがあり、実装はまだありません。

## 使い方

```bash
# ツールを /tmp/fmtools に導入する（JDK 21、TLA+ 1.8.0、Alloy 6.2.0、.NET 8 + Dafny 4.11.0、Z3 4.15.4）
./scripts/setup-tools.sh

# 全サンプルの検証とテストを実行する
./scripts/verify-all.sh

# 1 つだけ実行する
cd samples/a-tlaplus-inventory && ./run.sh
```

- Linux の x86_64 と aarch64 に対応しています。root 権限は要りません
- 導入先は環境変数 `FMTOOLS` で変えられます（既定は `/tmp/fmtools`、容量は約 1.2GB）

## 各サンプルが示すこと

1. 形式仕様が要件を満たすことを、ツールが機械的に確かめる
2. わざと誤らせた版（変異）では、ツールが反例を出して誤りを検出する
3. 実装が形式仕様と一致することを、仕様から導いたテストで確かめる

## ライセンス

MIT

# 検証結果の比較

`scripts/verify-all.sh` が各サンプルの `evidence/metrics.json` から生成します。

| サンプル | ツール | 検証時間(秒) | 変異の検出 | 照合テスト | SPEC 行数 | 形式仕様 行数 | 実装 行数 | テスト 行数 |
|---|---|---|---|---|---|---|---|---|
| a-tlaplus-inventory | TLC 2026.12.06.053005 | 1.59 | 4/4 | 9/9 | 34 | 180 | 189 | 237 |
| b-dafny-ledger | Dafny 4.11.0 (Z3 4.15.4) | 1.95 | 4/4 | 28/28 | 37 | 254 | 122 | 276 |
| c-alloy-rbac | Alloy 6.2.0.202501090817 (SAT4J) | 19.04 | 5/5 | 20/20 | 56 | 221 | 90 | 361 |
| d-z3-decision-table | Z3 4.15.4 (z3-solver, Python) | 0.197 | 5/5 | 338/338 | 58 | 630 | 50 | 113 |

## 検証の規模

- **a-tlaplus-inventory**: MCInventory: 600 distinct states (Stock=2, Qty=<<1,1,2>>); MCInventory3: 786 distinct states (Stock=3, Qty=<<1,2,2>>)
- **b-dafny-ledger**: 23 verification tasks / 356 isolated assertions (proof obligations), 0 errors
- **c-alloy-rbac**: 12 checks (7 static R1-R7 + 5 temporal R8,R9,R2/R3/R5 reachable) for 4 User, 2 Team, 3 Ticket (temporal 1..8 steps), all UNSAT; enumeration Enumerate: 13758 instances in 49.97s -> 1527552 can() decisions compared; apply replay: 400 traces / 1527 events
- **d-z3-decision-table**: 46 Z3 queries for R1-R6 on table_v1 (incl. parametric R5 over symbolic constants); 7 rules; 312 boundary/witness cases generated

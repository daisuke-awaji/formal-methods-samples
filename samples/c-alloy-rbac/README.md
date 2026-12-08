# サンプル C：問い合わせチケットの権限モデル（Alloy 6）

## 1. 題材とツールを選んだ理由

問い合わせチケットの「誰が、どのチケットに、何をしてよいか」（要件は [SPEC.md](SPEC.md) の P1〜P3、R1〜R9）。
権限は役割だけでなく、所有者・チーム・担当者・状態の組み合わせで決まるので、規則どうしの組み合わせで抜け穴ができやすい。
Alloy は関係のモデルを書き、小さな範囲の**全ての組み合わせ**を SAT ソルバーで調べて反例を探す。Alloy 6 の `var` と時相演算子（`always`・`'`）で、操作を繰り返した後の状態（R8・R9、到達状態での R2・R3・R5）も同じ道具で調べられる。
さらに `run` の全インスタンス列挙（`-r 0`）を「正解表（オラクル）」として使い、手書きの JS 実装と全件で照合する。

## 2. 実行方法

```bash
../../scripts/setup-tools.sh   # 初回のみ（/tmp/fmtools に Alloy 6.2.0 と JDK を導入）
./run.sh                       # すべて成功なら exit 0（約 4 分）
ENUM_CMD=Enumerate2 ./run.sh   # 照合の範囲を Ticket 2 以下に縮める（速い）
node --test test/*.test.js     # Alloy なしで、コミット済みの fixture だけでテスト（1 Ticket・反例・トレース 40 本）
```

| 段階 | 内容 | 失敗にする条件 |
|---|---|---|
| 1 | `formal/static.als`（R1〜R7）と `formal/dynamic.als`（R8・R9・R2/R3/R5_Reachable）の全 `check` と健全性の `run`（Sanity・Lifecycle・SampleTraces） | `check` の 1 つでも `UNSAT` 以外、または `run` が `SAT` 以外 |
| 2 | `formal/buggy/M*.als` を `rules.als` と差し替え、static と dynamic を実行 | 狙った assert の行が `SAT`（反例あり）でない。判定は出力行 `NN. check <assert名> … SAT` の文字列 |
| 3 | `formal/enum.als` の `Enumerate` を `-r 0 -t text` で全件出し → `test/lib/build-oracle.js` で JSON Lines に → `SampleTraces` を 400 本出す → `node --test test/*.test.js` | テストが 1 つでも失敗 |
| 4 | `evidence/metrics.json` を書き出す | — |

成果物：`evidence/summary.txt`（要約）、`verify-*.txt`、`mutants.txt`（変異ごとの全 check の結果）、`counterexamples/`（変異の反例。`<変異>__<assert>.txt`）、`test-results.tap`、`conformance-summary.json`、`traces-summary.json`、`metrics.json`。列挙の生データ（約 125 MB）は `evidence/tmp/`（.gitignore 済み）。

## 構成

| ファイル | 内容 |
|---|---|
| `formal/rules.als` | データモデルの sig と、P1〜P3 を書いた `can` 述語（変異はこのファイルだけを差し替える） |
| `formal/world.als` | 静的な世界（Ticket、D1、`ok`・`allowed`） |
| `formal/static.als` | R1〜R7 の assert と check、`Sanity` |
| `formal/dynamic.als` | `var` を使う遷移モデル（`step`・`stutter`）、R8・R9・R2/R3/R5_Reachable、`Lifecycle`、`SampleTraces` |
| `formal/enum.als` | 照合用の `Oracle`（許可される組の集合）と `Enumerate`（Ticket ≤3）・`Enumerate2`（≤2）・`Enumerate1`（=1） |
| `formal/buggy/M1〜M5.als` | 変異 |
| `impl/rbac.js` | SPEC の「権限の規則」「状態の変化」から手で書いた `can`・`apply`（.als からの書き写しや生成ではない） |
| `test/conformance.test.js` | 全件列挙のオラクルと `can` の照合 |
| `test/traces.test.js` | Alloy のトレースを `apply` で再生し、次状態の一致を確かめる |
| `test/regression.test.js` | 変異の反例 12 個を回帰テストにしたもの |
| `test/lib/` | Alloy の text 出力の解析（`alloy-text.js`）、オラクル生成（`build-oracle.js`）、実装上で R* を評価する補助（`impl-props.js`） |
| `test/fixtures/` | Alloy なしで動かすための小さな fixture（1 Ticket の全 240 件、反例、トレース 40 本） |

## 3. トレーサビリティ表

検査範囲：static は `for 4 User, 2 Team, 3 Ticket`、dynamic は同じ範囲で `1..8 steps`。いずれも Alloy の Int ビット幅は既定（4）。

| 要件 | 形式仕様（assert／述語） | 正しい仕様の結果 | 照合・回帰テスト名（`test/*.test.js` に実在） |
|---|---|---|---|
| P1〜P3（権限の規則） | `rules.als` の `customerCan`・`agentCan`・`adminCan`・`can` | — | `conformance: can() matches Alloy Oracle on all {0,1,2,3}-ticket instances` |
| データモデル・D1 | `world.als` の `TicketShape`・`UserTeam`・`D1` | — | `conformance: oracle file is non-empty and every instance satisfies the data model` |
| R1 | `static.als` `R1_CustomerOnlyOwn` | UNSAT | conformance（上記）。加えて回帰テストは到達状態で `impl-props.violations` が R1 を含まないことを確かめる |
| R2 | `R2_ClosedOnlyViewReopenDelete`、`dynamic.als` `R2_Reachable` | UNSAT / UNSAT | `regression M1_agent_edit_closed__R2_ClosedOnlyViewReopenDelete: …`、`regression M1_agent_edit_closed__R2_Reachable: …` |
| R3 | `R3_AgentOnlyOwnTeam`、`R3_Reachable` | UNSAT / UNSAT | `regression M3_view_assignee_cross_team__R3_Reachable: …` |
| R4 | `R4_DeleteReopenAdminOnly` | UNSAT | `regression M5_assignee_reopen__R4_DeleteReopenAdminOnly: …` |
| R5 | `R5_AssignTargetInTeam`、`R5_Reachable` | UNSAT / UNSAT | `regression M2_assign_no_team_check__R5_AssignTargetInTeam: …`、`regression M2_assign_no_team_check__R5_Reachable: …`、`regression M3_view_assignee_cross_team__R5_AssignTargetInTeam: …`、`regression M3_view_assignee_cross_team__R5_Reachable: …` |
| R6 | `R6_SomeoneCanClose` | UNSAT | `regression M4_customer_no_close__R6_SomeoneCanClose: …` |
| R7 | `R7_EditorIsOwnerAssigneeOrAdmin` | UNSAT | conformance（上記）＋回帰テスト内の `violations` |
| 状態の変化（`apply`） | `dynamic.als` の `step`・`stutter`・`Traces`、`run SampleTraces` | SAT（400 本） | `traces: apply() reproduces every Alloy SampleTraces transition`、`traces: apply() throws PermissionDenied and leaves world unchanged when not allowed` |
| R8 | `R8_D1Preserved` | UNSAT | `regression M2_assign_no_team_check__R8_D1Preserved: …`、`regression M3_view_assignee_cross_team__R8_D1Preserved: …` |
| R9 | `R9_OnlyAdminReopens` | UNSAT | `regression M5_assignee_reopen__R9_OnlyAdminReopens: …` |
| 健全性（空虚でない） | `run Sanity`・`run Lifecycle`（Assign→Close→Reopen→Delete） | SAT | — |

`…` は全テスト共通の接尾辞 `counterexample is rejected by the correct implementation`。

R1・R7 には狙った変異がない。実装側では、全件照合（約 153 万の判定）で Alloy と同じ判定を返すことと、R1〜R7 が Alloy 上で UNSAT であることを合わせて担保している。

## 照合の方法と件数

- **列挙**：`formal/enum.als` の `one sig Oracle` に、`allow = {u, a, t | ok[u,a,t,none]}`（target なしの許可）と `allowAssign = {u, t, tg | ok[u,Assign,t,tg]}` を事実として定義し、`run Enumerate {} for 4 User, 2 Team, 3 Ticket` を `exec -r 0 -t text`（全インスタンス）で出す。各インスタンスの Oracle が「その世界での Alloy の許可・拒否の全表」になる
- **件数**（4 User・2 Team、対称性除去は既定の 20）：

| Ticket 数 | インスタンス |
|---|---|
| 0 | 100 |
| 1 | 240 |
| 2 | 1,770 |
| 3 | 11,648 |
| **計（3 以下）** | **13,758** |

- **照合する組み合わせ**：各インスタンスの各チケット t、各利用者 u について、7 操作すべてを target なしで（`can(w,u,a,t)`）、加えて全利用者 g を相手に `can(w,u,'Assign',t,g)`。合計 **1,527,552 判定**（うち許可 285,043）、不一致 0。Alloy の `allow` に `Assign` が入らない（`can` は Assign に target を必須とする）ので、target なしの Assign が拒否されることも照合に含まれる
- 列挙は約 70〜75 秒、照合テストは数秒。SPEC の要求「全件」を 3 Ticket 以下で満たした（課題の基本範囲 2 Ticket 以下を超える）
- **apply の照合**：`run SampleTraces`（Assign・Close・Reopen か Delete を含む 1..5 ステップ、2 Ticket 以下）を 400 本出し、各ステップの `Ev`（actor・act・tk・tgt）で `apply` を呼んで次状態（Live のチケットの status・assignee、Delete での消滅）が Alloy と一致することを確かめた。最後の状態はループ先の状態と比べる。400 本・1,527 イベント（Assign 436、Close 448、Reopen 386、View 110、Comment 72、Edit 61、Delete 14）

## 4. 変異ごとの反例の要約

| 変異 | 誤り | 狙い | 反例が出た check（全 12 中） | Alloy が示した反例 |
|---|---|---|---|---|
| M1_agent_edit_closed | 担当者の Edit から `status ≠ Closed` を外す | R2 | R2_ClosedOnlyViewReopenDelete、R2_Reachable | Closed のチケットで、その assignee の Agent（同チーム）に Edit が許可される（初期状態のまま、0 ステップ） |
| M2_assign_no_team_check | 担当者の Assign で target のチームを確かめない | R5・R8 | R5_AssignTargetInTeam、R8_D1Preserved、R5_Reachable | Team1 の Agent が Team1 のチケットに Team0 の Agent を Assign できる。R8 は 1 ステップ：Agent が他チームの Agent を Assign → 次状態で D1（assignee は同チーム）が破れる |
| M3_view_assignee_cross_team | 担当者は assignee なら他チームでも View 可 ＋ 管理者は他チームの Agent を Assign 可（2 つの規則の組み合わせ） | R3 | R5_AssignTargetInTeam、R8_D1Preserved、R3_Reachable、R5_Reachable | 静的な R3（D1 を満たす世界）には反例がない。1 ステップ：Admin が Team1 のチケットに Team0 の Agent を Assign → その Agent が他チームのチケットを View できる（R3_Reachable）。組み合わせで初めて出る抜け穴を時相検査が拾う |
| M4_customer_no_close | 顧客の Close を外す | R6 | R6_SomeoneCanClose | 未割り当て（assignee なし）の InProgress チケットで、Admin のいない世界では誰も Close できない |
| M5_assignee_reopen | assignee の Agent にも Reopen を許す | R4・R9 | R4_DeleteReopenAdminOnly、R9_OnlyAdminReopens | Closed のチケットの assignee（Agent）に Reopen が許可される。R9 は 1 ステップ：その Agent が Reopen → Closed が Open に戻る |

5 変異すべてで狙った assert に反例が出た（run.sh は出力行の `SAT` で判定）。各反例（`evidence/counterexamples/` と同じものを `test/fixtures/counterexamples/` に固定）を回帰テストにした。合格の条件は：
- 静的な反例（skolem の u・a・t（・tg））：正しい `can` がその操作を拒否する
- 動的な反例（イベントを含むトレース）：正しい `apply` がトレースのどこかで `PermissionDenied` を投げる
- R6：その世界で誰かが Close できる
- 共通：実装が受け入れたステップで到達した全状態で、実装上で評価した R1〜R7・D1 が破れていない

回帰テストが空振りでないことは、実装に誤りを入れて確かめた（作業中に /tmp のコピーで実施）：担当者の Edit から `status ≠ Closed` を外すと M1・M5 の回帰テスト 4 本と照合テストが失敗した。管理者の Assign からチーム条件を外すと M3 の回帰テスト 4 本と照合テストが失敗した。

## 5. 形式検証が保証しない範囲（ギャップ）

- **範囲の上限**：check は 4 User・2 Team・3 Ticket（時相は 8 ステップまで）、照合は 3 Ticket 以下。それより大きな世界（チーム 3 以上、利用者 5 以上など）は調べていない。規則はどれも 1 チケットと 1〜2 人の利用者の局所的な条件なので、小さな範囲の仮説（small scope hypothesis）が効きやすい題材だが、証明ではない
- **対称性除去**：`-r 0` の列挙は、Alloy の対称性除去（既定 20）を通った代表だけを出す。atom の名前を入れ替えただけの世界は省かれる。JS の `can` は atom の名前に依存しないので問題にならないはず。ただし「全ての具体的な世界」を列挙したわけではない。また対称性除去は完全ではないので、同型の世界が重複して出る場合もある（件数は「対称性除去後のインスタンス数」で、同型類の数とは一致しない）
- **.als と JS の継ぎ目**：
  - 照合は `test/lib/alloy-text.js` の解析と変換（atom 名、役割・状態名の対応、Live でないチケットを除くこと）を信頼している。解析器の誤りは照合を誤らせうる（反例の形を確かめる assert と、データモデルの検査テストで一部を抑えている）
  - JS には Alloy の範囲外の入力がある：存在しない利用者やチケットの ID、未知の操作名、Assign 以外への target、データモデルに反する world（チームのない Agent、D1 に反する assignee）。Alloy のオラクルには出ない。実装はこれらを拒否する（`false`）が、照合では確かめていない
  - `apply` は新しい world を返す（不変）。並行に呼んだときの振る舞い（2 人の同時 Assign など）は Alloy の 1 ステップ 1 操作のモデルの外
- **var モデルの JSON 出力の問題**：Alloy 6.2.0 の `exec -t json` は、`var` を含むモデル（dynamic.als）で Ticket・Live などの可変関係の値を出さない（空になる）。そのため動的な反例とトレースは `-t text` を解析している。text 形式は公開された安定形式ではないので、Alloy の版が変わると解析器の修正が要るかもしれない
- **apply の照合はサンプル**：`SampleTraces` は 400 本（2 Ticket・5 ステップ以下）の抽出で、全トレースの列挙ではない。R8・R9 は Alloy 上では 3 Ticket・8 ステップの全トレースで UNSAT だが、実装の `apply` がその全てと一致することまでは確かめていない
- **SAT ソルバー**：SAT4J（aarch64 ではネイティブソルバーが使えない）。ソルバーと Alloy の翻訳は信頼の基盤に入る

## 6. metrics.json

```json
{
  "sample": "c-alloy-rbac",
  "tool": "Alloy 6.2.0.202501090817 (SAT4J)",
  "verify_seconds": 28.79,
  "verify_size": "12 checks (7 static R1-R7 + 5 temporal R8,R9,R2/R3/R5 reachable) for 4 User, 2 Team, 3 Ticket (temporal 1..8 steps), all UNSAT; enumeration Enumerate: 13758 instances in 69.6s -> 1527552 can() decisions compared; apply replay: 400 traces / 1527 events",
  "mutants_total": 5,
  "mutants_detected": 5,
  "conformance_tests": 20,
  "conformance_passed": 20,
  "loc_spec": 56,
  "loc_formal": 221,
  "loc_impl": 90,
  "loc_test": 361
}
```

`verify_seconds` は正しい仕様の static と dynamic の check（と健全性の run）にかかった時間。列挙の時間は含まない。`conformance_tests` は node:test のテストの数。照合した判定の数は `verify_size` と `evidence/conformance-summary.json` にある。数値は実行ごとに少し変わる（最新は `evidence/metrics.json`）。

# SPEC C：問い合わせチケットの権限モデル（Alloy 6）

## 背景

問い合わせチケット管理アプリの「誰が、どのチケットに、何をしてよいか」を決める。権限は役割（RBAC）だけでなく、チケットの所有者・担当チーム・担当者・状態の組み合わせで決まるため、規則どうしの思わぬ抜け穴が生まれやすい。
Alloy で権限の規則と守りたい安全性を書き、小さな範囲の全ての組み合わせで反例がないことを確かめてから実装する。

## データモデル

- **利用者** `User`：役割を 1 つだけ持つ。役割は `Customer`（顧客）・`Agent`（担当者）・`Admin`（管理者）
- **チーム** `Team`：`Agent` はちょうど 1 つのチームに属する。`Customer` と `Admin` はどのチームにも属さない
- **チケット** `Ticket`：
  - `owner`：ちょうど 1 人の `Customer`
  - `team`：ちょうど 1 つの `Team`
  - `assignee`：0 人または 1 人の `Agent`。いる場合は、その `Agent` は `team` に属する（データの不変条件 D1）
  - `status`：`Open`・`InProgress`・`Closed` のいずれか
- **操作** `Action`：`View`・`Comment`・`Edit`・`Assign`・`Close`・`Reopen`・`Delete`
- `Assign` だけは、担当にする相手 `target`（`Agent`）を引数に取る

## 権限の規則（許可される場合。ここに書いていない組み合わせは全て拒否）

- **P1 顧客**：自分が `owner` のチケットについて
  - `View` は常に可
  - `Comment` と `Close` は `status ≠ Closed` のとき可
  - `Edit` は `status = Open` のときだけ可
- **P2 担当者**：自分のチームのチケット（`ticket.team = actor.team`）について
  - `View` は常に可
  - `Comment` は `status ≠ Closed` のとき可
  - `Assign` は `status ≠ Closed` で、`target` が同じチームの `Agent` のとき可
  - `Edit` と `Close` は、自分が `assignee` で `status ≠ Closed` のとき可
- **P3 管理者**：全てのチケットについて
  - `View`・`Delete` は常に可
  - `Comment`・`Edit`・`Close` は `status ≠ Closed` のとき可
  - `Assign` は `status ≠ Closed` で、`target` がチケットの `team` に属する `Agent` のとき可
  - `Reopen` は `status = Closed` のとき可

## 守りたい安全性（Alloy の assert として検査する要件）

- **R1**：顧客は、他人が `owner` のチケットに対して、どの操作も許可されない
- **R2**：`Closed` のチケットに対して許可される操作は `View`・`Reopen`・`Delete` だけ
- **R3**：担当者は、他のチームのチケットに対して、どの操作も許可されない
- **R4**：`Delete` と `Reopen` を許可されるのは管理者だけ
- **R5**：`Assign` が許可されるなら、`target` はチケットの `team` に属する（`Assign` を実行しても D1 が保たれる）
- **R6**：`Closed` でない全てのチケットには、`Close` を許可される利用者が少なくとも 1 人いる（放置されたチケットが生まれない）
- **R7**：`Edit` を許可される利用者は、`owner`・`assignee`・管理者のいずれか

## 状態の変化（Alloy 6 の時相論理で検査する要件）

操作の効果：`Assign` は `assignee := target` にし、`Open` なら `InProgress` にする。`Close` は `Closed` に、`Reopen` は `Open` にする。`Delete` はチケットを無くす。それ以外の操作は状態を変えない。

- **R8**：許可された操作だけで状態が変わるとき、D1 は常に保たれる
- **R9**：存在し続ける `Closed` のチケットが `Closed` でなくなるのは、管理者の `Reopen` によるときだけ（`Delete` で無くなる場合は対象外）

## 検証の範囲

- 利用者 4、チーム 2、チケット 3 程度（R8・R9 は時間ステップも 5〜10 程度）。範囲は README に明記する

## わざと誤らせる版（少なくとも 3 つ）

1. 担当者の `Edit` 条件から「`status ≠ Closed`」を外す → R2 の反例
2. `Assign` で `target` のチームを確かめない → R5 または R8 の反例
3. 担当者の閲覧条件を「自分のチーム、または自分が `assignee`」にし、さらに `assignee` を他チームの担当者にできる誤りを組み合わせる、など規則の組み合わせで起きる抜け穴 → R3 の反例
4. （任意）顧客の `Close` を外す → R6 の反例（未割り当てのチケットを Close できる人がいなくなるか）

## 実装の要件

- Node.js（標準ライブラリのみ）で `can(world, actorId, action, ticketId, targetId?)` を実装する。`world` は利用者・チーム・チケットを持つ単純なオブジェクト
- 実装は SPEC.md の「権限の規則」から書く（Alloy のモデルから自動生成しない）
- `apply(world, actorId, action, ticketId, targetId?)` で状態の変化も実装する（許可されないときは例外）

## 照合の要件

- Alloy で、範囲内の全ての「世界 × 利用者 × 操作 × チケット（× target）」の組み合わせを列挙し、Alloy が判定した許可・拒否を JSON に書き出す。列挙の方法（`run` を繰り返して全インスタンスを出す、など）と件数を README に書く
- `node:test` で、JSON の全件について実装の `can` が同じ判定を返すことを確かめる
- 誤らせた版の Alloy モデルが出した反例を、実装の回帰テストとして追加する（正しい実装ではその反例の操作が拒否されること）

# bound-guidance-evidence — Archive Summary

- **Archived**: 2026-12-13
- **Original Created**: 2026-12-13T02:00:24.490Z
- **Quality Grade**: S
- **Issue**: #493
- **Plan Decision**: plan (graded_by: human)

## User Story

Prospec 維護者可以固定執行環境，比較兩版 Verify 評級指示的送達、操作和結果，逐項檢視退步與缺失，據以決定保留或撤回。

## Affected Modules

| Module | Impact | Description |
|---|---|---|
| tests | High | 新增配對實驗與獨立探針、凍結清單、兩個 native adapter 的共用命令判讀和離線回歸測試。 |

## Requirements

| REQ ID | Status | Description |
|---|---|---|
| REQ-TESTS-166 | ADDED | 固定八情境與兩種 executor，核對起點、版本、指示送達和完整配對，分別報告路由、操作證據、實際狀態及未觀測項目。 |

## Completion

- **Tasks**: 15/15 (100%)，另完成 1/1 項驗證。
- **Acceptance Criteria**: 5/5。主實驗啟動 0/32 次，獨立探針 0/4 次。離線清單以相同 CLI 驗證起點。沒有可比較的模型結果，暫留現行指示，保留原有 gate。
- **Limitations**: 命令判讀只採認支援的字面語法。方言不明且分隔字判讀有歧義時，保留未觀測標記。合成 shell 對照無法證明模型行為。

## Review & Verify

- **Review**: 4 輪各 8 個面向。累計 3 critical、0 major，全部經獨立覆核確認已解決。修正分隔字的字面內容和續行、env 引數賦值、dash 本文邊界。兩個 adapter 都通過所有 58 個分隔字續行正例。
- **Verify**: Grade S。任務、規格 1/1、Constitution 8/8、Knowledge 和測試通過，Design 不適用。Vitest 4.0.18 共 375/375 檔案、10,473/10,477 項通過，4 項略過。63/63 種記憶體內變異各觸發測試失敗。
- **Quality Log**: 前兩輪 WARN 分別記錄字面分隔字與 env 判讀缺口，以及分隔字引用與 dash 跨行差異。第三輪仍漏記未加引號分隔字內續行後的命令，達到輪次上限。經使用者授權一次並取得獨立確認後，統一分隔字續行處理。第四輪 PASS。

<!-- prospec:escalation-history -->
## Escalation History

Lifetime events: 1. Overrides: 1. Completeness: legacy-partial.

| Ordinal | Station | Trigger | Event | State |
|---|---|---|---|---|
| 1 | prospec-review | max_rounds_exceeded | review:3 | not pending |

| Event | Station | Reason | Usage |
|---|---|---|---|
| review:3 | prospec-review | 統一分隔字續行判讀，消除漏判並重新驗證 | consumed by prospec-review:49595cc99b90042f0c7d03b6f2b18616ed7041e3973c7a4ec2e8d1efeafab01b |
<!-- prospec:escalation-history-end -->

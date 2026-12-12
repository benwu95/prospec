# compare-workflow-verification — Archive Summary

- **Archived**: 2026-12-12
- **Original Created**: 2026-12-12T20:20:40.442Z
- **Quality Grade**: S
- **Issue**: #490
- **Plan Decision**: plan (graded_by: human)

## User Story

Prospec 維護者可用相同的評級輸入和重評情境比較四種驗證方法，依偵測範圍與維護成本選擇日常檢查。

## Affected Modules

| Module | Impact | Description |
|---|---|---|
| tests | Low | tests/workflow-verification.md 記錄歷史反例、正式程式與模型變異、試改成本及採用決策。 |

## Requirements

| REQ ID | Status | Description |
|---|---|---|
| REQ-TESTS-163 | ADDED | 區分已觀察與自動攔截的歷史缺陷，對照同版評級及重評路由的反例。 |
| REQ-TESTS-164 | ADDED | 記錄四種方法的重跑方式、規則維護成本、採用和撤回條件。 |

## Completion

- **Tasks**: 4/4 (100%)，另完成 6/6 項驗證。
- **Acceptance Criteria**: 4/4。將舊版正式程式配上修正後斷言，攔截 13/13 個獨立案例。seed 549 拆開後攔截 4/4。加入共同輸入後，Lean 比對差異由 0/1,297 變為 644/1,297。TLC 的舊評級反例於第 9 個狀態出現。維持既有 CI，按需使用模型。

## Review & Verify

- **Review**: 1 輪共 8 個面向，0 critical、0 major、0 minor。
- **Verify**: Grade S，任務、規格 2/2、Constitution 8/8、Knowledge 與測試均通過，Design 不適用。macOS 上 Vitest 4.0.18 通過 10,407/10,411 項，略過 4 項 Windows 測試。
- **Quality Log**: plan WARN 建議區分讀取舊 A 和停用重評路由的機制，並在規則試改時保留 FAIL 輸入。已分列兩種變異，並同步試改副本的輸入判斷、預期值與路由。

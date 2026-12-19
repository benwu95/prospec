# collect-test-counts — Archive Summary

- **Archived**: 2026-12-19
- **Original Created**: 2026-12-19T02:33:19.111Z
- **Quality Grade**: S
- **Issue**: #519
- **Plan Decision**: plan (graded_by: human)

## User Story

維護者修改程式碼後，先同步文件中的測試數量，再對最終內容執行一次全套測試並記錄證據。

## Affected Modules

| Module | Impact | Description |
|--------|--------|-------------|
| tests | High | 本機計數工具、報告判定、收集失敗保護與 CI 契約測試。 |

## Requirements

| REQ ID | Status | Description |
|--------|--------|-------------|
| REQ-TESTS-150 | MODIFIED | 本機報告失效時，寫入模式收集測試清單，檢查模式保留排隊執行。收集失敗時不寫入任何計數。 |
| REQ-TESTS-070 | MODIFIED | 文件數字按登錄的測試案例計算，包含跳過與參數化案例。CI 沿用 coverage 報告唯讀檢查。 |

## Completion

- **Tasks**: 7/7 (100%)。另完成 2/2 項驗證。
- **Acceptance Criteria**: 5/5。修改原始碼後，兩步流程的全套測試次數從 1 + 1 降為 0 + 1。收集耗時 12.42 秒，與同一工作樹的報告逐檔比對，389 檔的案例名稱、數量及六項計數均相同。

## Review & Verify

- **Review**: 兩輪，1 critical、1 major 均已修正。關閉 worker 後再次檢查未處理錯誤，並補上檢查模式與有效報告重用的入口測試。封存時尚有一項 minor，完整收集會留下 17 個空暫存目錄。
- **Verify**: Grade S。任務、Knowledge、測試、規格符合性與 Constitution 均 PASS，設計驗證不適用。Vitest 4.0.18 共 10,864 項通過、4 項跳過。
- **Quality Log**: Plan 的 WARN 涉及報告重用條件、佇列中止與 CI 檢查範圍，修訂後確認通過。首輪 Review 的 WARN 在第二輪確認修正。無 FAIL。

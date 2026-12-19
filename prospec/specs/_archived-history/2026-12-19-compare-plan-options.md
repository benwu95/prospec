# compare-plan-options — Archive Summary

- **Archived**: 2026-12-19
- **Original Created**: 2026-12-19T02:40:52.935Z
- **Quality Grade**: S
- **Issue**: #524
- **Plan Decision**: plan (graded_by: human)

## User Story

身為決定實作方向的開發者，我需要在授權前看見不同作法在同一情境下會產生什麼結果，了解推薦理由、採用代價與改選條件。

## Affected Modules

| 模組 | 影響 | 變更 |
|---|---|---|
| templates | 中 | plan、ff、cascade 共用比較規則。一般 standard 可比較既有作法，只有正式候選另列量測。 |
| tests | 中 | 檢查比較表、摘要、排除理由、授權順序與恢復請求，並用突變測試防止比較條件退回僅限正式候選。 |

## Requirements

| REQ ID | 狀態 | 說明 |
|---|---|---|
| REQ-TEMPLATES-247 | MODIFIED | 依同一決策已有的具體作法數量呈現。多案保留排除理由，除了九個固定面向，還要比較同一情境下的不同結果，並解釋得失與改選條件。 |
| REQ-TEMPLATES-236 | MODIFIED | 分開判定比較呈現與候選產生。維持原有授權選項、無暫停時自主選擇及只驗證實選方向的規則。 |
| REQ-TESTS-124 | MODIFIED | 檢查各入口與單案、多案、恢復及自主流程，移除必要指引或限縮觸發條件時測試要失敗。 |

## Completion

- **Tasks**: 7/7 (100%)
- **Acceptance Criteria**: 5/5，另完成兩項驗證任務。
- 以 #519 示範。拿掉方案名稱與固定列後，獨立 agent 仍能從剩餘內容說明新增案例的可見性、完整測試次數、推薦理由與改選條件。未進行真人使用者測試。
- 本 repo 另啟用 `test_evidence.reuse_full_run`。review 與 verify 引用同一筆涵蓋 Knowledge 的完整測試證據。下游專案的預設值保持不變。

## Review & Verify

- **Review**: 3 輪，0 critical、1 major、2 minor。第一輪發現比較條件縮回正式候選時測試仍通過，另有兩處舊說明。修正後第二輪確認三項皆已解決。啟用重用設定後再次審查，無新增發現。
- **Verify**: Grade S。任務、規格 3/3、Constitution 8/8、Knowledge、測試皆 PASS。無設計來源，設計比對不適用。`pnpm test` 共 387 份測試檔，10,833 項通過，4 項限 Windows 執行。行覆蓋率 98.23%。
- **Quality Log**: 4 筆 WARN，0 筆 FAIL。規劃時移除把授權規則歸因於 router 的錯誤說明，確認通過。其餘三筆為首輪 review 的發現與結案紀錄，後續皆已修正。

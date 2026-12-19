# authorize-plan-direction — Archive Summary

- **Archived**: 2026-12-19
- **Original Created**: 2026-12-18T16:13:45.986Z
- **Quality Grade**: S
- **Issue**: #520
- **Plan Decision**: option-b (graded_by: human)

## User Story

身為負責技術取捨的開發者，我要在驗證前比較可行方案並授權一個方向，讓 agent 在承諾範圍內完成規劃，只驗證採用的方案。通過後可直接進入 tasks，遇到新的重大取捨才再次等待決定。

## Affected Modules

| 模組 | 影響 | 變更 |
|---|---|---|
| types | 高 | 分開方向歷史與報告證據，保留舊資料讀取 |
| lib | 高 | 核對請求、實選方向、版本及必要修正，統一前進條件 |
| services | 高 | 寫入獨立授權，重查輸入，保留實選與封存紀錄 |
| cli | 高 | 新增 change direction，顯示待答請求與驗證狀態 |
| templates | 高 | 統一 plan、ff、cascade 的比較表、授權順序與修正流程 |
| tests | 高 | 涵蓋直接寫入、改選、過期、舊版資料及表格結構 |

## Requirements

| REQ ID | 狀態 | 說明 |
|---|---|---|
| REQ-SERVICES-134 | ADDED | 獨立保存方向請求與答覆 |
| REQ-TYPES-106 | MODIFIED | 人工暫停的路由狀態 |
| REQ-TYPES-022 | MODIFIED | 驗證報告關聯授權 |
| REQ-LIB-088 | MODIFIED | 辨識有效報告與舊簽核 |
| REQ-LIB-087 | MODIFIED | 驗證前等待選擇 |
| REQ-SERVICES-116 | MODIFIED | 讀取暫停設定與實選 |
| REQ-SERVICES-117 | MODIFIED | 限制版本簽核適用範圍 |
| REQ-TYPES-096 | MODIFIED | 完整報告與確認報告的方向證據 |
| REQ-SERVICES-109 | MODIFIED | 檢查授權、版本及累積必修項目 |
| REQ-LIB-115 | MODIFIED | 兩個 tasks 入口套用相同前進條件 |
| REQ-SERVICES-119 | MODIFIED | 封存摘要保留實選 |
| REQ-CLI-056 | MODIFIED | 命令與狀態指引 |
| REQ-TEMPLATES-236 | MODIFIED | 區分自主與人工決策 |
| REQ-TEMPLATES-247 | MODIFIED | 九個面向逐欄比較與授權邊界 |
| REQ-TEMPLATES-059 | MODIFIED | 規劃時先選後驗 |
| REQ-TEMPLATES-184 | MODIFIED | 保留推薦與實選的差異 |
| REQ-TEMPLATES-185 | MODIFIED | 多案選擇與驗證範圍 |
| REQ-TEMPLATES-193 | MODIFIED | 串接流程的暫停條件 |
| REQ-TEMPLATES-195 | MODIFIED | 各站執行與升級 |
| REQ-TEMPLATES-228 | MODIFIED | 共用判定與路由 |
| REQ-TEMPLATES-259 | MODIFIED | 依授權範圍處理規劃缺失 |
| REQ-TEMPLATES-265 | MODIFIED | 必修確認與規格複核 |
| REQ-TEMPLATES-280 | MODIFIED | 實作期間範圍變更重驗 |
| REQ-TESTS-124 | MODIFIED | 授權與簽核回歸測試 |
| REQ-TESTS-168 | MODIFIED | 入口與轉移矩陣 |
| REQ-TESTS-153 | MODIFIED | 必修確認與版本失效測試 |

## Completion

- **Tasks**: 23/23（100%），另完成 1 項驗證任務。
- **Acceptance Criteria**: 7/7，凍結版本 2。26/26 條需求通過。

## Review & Verify

- **Review**: 4 輪。已修正 4 項 critical 與 1 項 major，涵蓋首次凍結及修訂後的方向身分、提前簽核、單案誤讀候選、終端換行及表格結構測試。剩餘 2 項 minor 為推薦與實選的欄位說明，以及 CLI README 的 registrar 數量。
- **Verify**: S。任務、規格、Constitution、Knowledge、測試均 PASS，無 Design Source。macOS 完整測試 10,833 項通過、4 項 Windows 專用測試略過。
- **Quality Log**: 規劃曾因缺少量測基準、路由與摘要條款不符而 FAIL，後續 WARN 指出呼叫順序與舊簽核指引，修正後確認通過。前兩輪 review 的 WARN 均已處理。首次 verify 因模組 README 手動計數錯誤評為 C，更新檔案數與 CLI 說明數後重新審查及驗證為 S。

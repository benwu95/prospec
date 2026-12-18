# scope-change-evidence — Archive Summary

- **Archived**: 2026-12-18
- **Original Created**: 2026-12-18T08:38:43.936Z
- **Quality Grade**: S
- **Issue**: #514
- **Plan Decision**: option-a (graded_by: human)

## User Story

維護既有專案的開發者可以保留預設的 repository 證據與 Knowledge 排除政策。選用 `test_evidence.scope: change` 後，同步主線若只帶入範圍外修改，即可保留 review 與符合條件的全套測試結果。審查者可從紀錄、status、verify 和 archive 查核範圍與重用依據。

## Affected Modules

| Module | Impact | Description |
|---|---|---|
| types | 高 | 定義政策、範圍、digest 與報告契約。 |
| lib | 高 | 共用 Git 觀測，依 change 與模組選取輸入，逐一判定證據。 |
| services | 高 | 記錄前後與發布前重查，保留失敗優先與測試 tier 限制。 |
| cli | 中 | 顯示設定、實際範圍、原執行與診斷。 |
| templates | 中 | 同步設定範例、生命週期、review 與 verify 指引。 |
| tests | 高 | 以真實 Git 分支、工作樹及子模組驗證相容性和失效條件。 |

## Requirements

| REQ ID | Status | Description |
|---|---|---|
| REQ-LIB-120 | ADDED | 合併 merge base 差異、模組路徑及宣告的共用相依檔。 |
| REQ-TESTS-172 | ADDED | 比對預設政策及跨站重用，涵蓋局部與全套測試組合。 |
| REQ-TYPES-115 | MODIFIED | 驗證 scope、base、dependencies 與 Knowledge 排除的相容性。 |
| REQ-LIB-070 | MODIFIED | 共用 Git 擷取與 glob 查詢結果。 |
| REQ-LIB-024 | MODIFIED | 逐一判定 review 證據。 |
| REQ-SERVICES-062 | MODIFIED | 讓 review merge 與紀錄使用同一範圍。 |
| REQ-TYPES-053 | MODIFIED | 記錄 review 的 scope_digest。 |
| REQ-TYPES-066 | MODIFIED | 保留測試紀錄與 attempt 的政策及範圍。 |
| REQ-LIB-033 | MODIFIED | 檢查測試來源、失效原因與重用條件。 |
| REQ-SERVICES-068 | MODIFIED | 核對測試前後及發布時的輸入。 |
| REQ-LIB-080 | MODIFIED | 共用逐目標判定並保留入口的 tier 限制。 |
| REQ-CLI-052 | MODIFIED | 顯示範圍與不相容原因。 |
| REQ-SERVICES-115 | MODIFIED | 保留完整驗證上下文並納入目標證據。 |
| REQ-SERVICES-102 | MODIFIED | 依實際範圍檢查封存資格。 |
| REQ-TEMPLATES-154 | MODIFIED | verify 僅重用已認證的全套測試。 |
| REQ-TEMPLATES-172 | MODIFIED | 說明證據範圍與完整驗證的差異。 |
| REQ-TEMPLATES-251 | MODIFIED | 審查缺少依據的測試限制放寬。 |

## Completion

- **Tasks**: 26/26 (100%)，另完成 1 項 [V] 驗證。
- **Acceptance Criteria**: 8/8

## Review & Verify

- **Review**: 7 輪，6 critical、1 major、1 minor，均已修正。涵蓋巢狀 gitlink 漏列、測試與發布前診斷、無命令時的證據追溯、生命週期文件、繼承屬性誤判及 glob 查詢失敗後的重試。
- **Verify**: Grade S。tasks、Knowledge、測試均 PASS，獨立核對 17/17 條需求與 8/8 條 Constitution 規則，Design 不適用。Vitest 385 個檔案，10,789 通過、4 個 Windows 測試跳過，行覆蓋率 98.23%。
- **Quality Log**: plan 的 FAIL 與 WARN 已補齊 Git 查詢基準並校正規格。tasks 曾超過建議項數。review 第 1 至 3 輪和第 6 輪有待修正項目，後續完整複審已通過。首次驗證 Grade A 的兩個模組檔案數已修正，同步主線後重驗仍為 S。
- **整合決策**：保留主線的局部測試 tier，僅供 review 修正輪使用。兩條新增需求改用未占用的編號。最低 CLI 版本由 release commit 統一調整。
- **使用限制**：範圍外未宣告的共用輸入仍可能影響結果。合併前須獨立執行完整 CI。

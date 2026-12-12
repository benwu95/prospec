# unify-workflow-admission — Archive Summary

- **Archived**: 2026-12-12
- **Original Created**: 2026-12-12T17:31:35.396Z
- **Quality Grade**: A
- **Issue**: #476
- **Plan Decision**: option-a (graded_by: human)

## User Story

開發者可從 status 取得缺少 verifier 報告時的補救指令。直接操作 CLI 時，所有寫入端都要確認目前站別及證據符合條件，保留適用的 scale 例外、授權和重播。

## Affected Modules

| Module | Impact | Description |
|--------|--------|-------------|
| types | Medium | 登錄 tasks 等待報告的路由碼和 review 證據欄位。 |
| lib | High | 共用轉站及證據規則，保留路由專用的簽核停頓。 |
| services | High | 僅收集必要事實，寫入前重查站別、晉升證明及 review 證據。 |
| cli | Medium | 同步操作說明和拒絕時的指引。 |
| templates | Medium | 更新 lifecycle、cascade 和衍生檔。 |
| tests | High | 量測準入成本，重播反例，讓離線情境使用正式 review 流程。 |

## Requirements

| REQ ID | Status | Description |
|--------|--------|-------------|
| REQ-LIB-115 | ADDED | 依目前站別和 scale 共用 verifier 及寫入規則。 |
| REQ-TESTS-158 | ADDED | 保留修正前量測、重播、正向控制及升級指引。 |
| REQ-TYPES-106 | MODIFIED | 補上 tasks 等待 verifier 的狀態。 |
| REQ-LIB-087 | MODIFIED | 區分缺少 verifier 與選用的人工簽核。 |
| REQ-CLI-025 | MODIFIED | 限制跳站、切換 scale 和組裝評級。 |
| REQ-SERVICES-062 | MODIFIED | 取得目前 review 的有效合併證明才可記錄。 |
| REQ-TEMPLATES-142 | MODIFIED | 歸檔時拒絕未驗證、有待處理事件或最新評級過低的變更。 |

## Completion

- **Tasks**: 18/18 (100%)，另完成 1/1 項驗證。
- **Acceptance Criteria**: 8/8。對照 #476 的 11 項條件，詳見 tests/workflow-invariants.md。

## Review & Verify

- **Review**: 3 輪，共修正 3 個 critical 和 2 個 major，涵蓋 Git 查詢無法判定、路徑與使用者設定、歷史評級、逆向提示及文件測試。末輪未解決 0 個 critical、0 個 major，保留 2 個 minor，分別為重複測試 helper 和跳站提示的文件敘述。
- **Verify**: Grade A。任務、Knowledge、測試和 7/7 條需求均 PASS。Constitution WARN，Design 不適用。Vitest 4.0.18 通過 10404/10408 項，4 項因平台跳過。
- **Quality Log**: 首輪 plan WARN 的五項修訂經複核通過。tasks WARN 涉及跨層接線順序，實作先完成純函式。前兩輪 review WARN 均已處理。Verify 保留一項文件 WARN，雙語 CLI reference 和 JSDoc 將列出合法目標的提示套用到所有非法跳站，實際只有逆向請求列出目標，向前跳站會建議執行 prospec status。

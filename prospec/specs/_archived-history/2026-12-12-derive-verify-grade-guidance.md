# derive-verify-grade-guidance — Archive Summary

- **Archived**: 2026-12-12
- **Original Created**: 2026-12-12T20:53:49.908Z
- **Quality Grade**: S
- **Issue**: #491
- **Plan Decision**: plan (graded_by: human)

## User Story

Prospec 維護者可從型別化規則產生 Verify 說明，讓各 host 的執行者辨識評級資格和實際寫入限制。

## Affected Modules

| Module | Impact | Description |
|---|---|---|
| lib | High | 共用評級輸入和允許記錄結果的站別，維持 CLI 的判定與寫入流程。 |
| templates | High | 同步 Verify 的門檻、自評上限、晉級及重評說明。 |
| tests | High | 以獨立的行為案例和渲染比對分別檢查兩種漂移，保留前後版本。 |

## Requirements

| REQ ID | Status | Description |
|---|---|---|
| REQ-LIB-116 | ADDED | 將評級和工作流程各自的判定來源提供給範本。 |
| REQ-TEMPLATES-281 | ADDED | 區分 S/A 與寫入前提，說明已 verified 的變更重評為 B/C/D 時不得封存。 |
| REQ-TESTS-165 | ADDED | 偵測過期渲染與同步後的錯誤規則，檢查部署和既有預算。 |

## Completion

- **Tasks**: 6/6 (100%)，另完成 2/2 項驗證。
- **Acceptance Criteria**: 4/4。分別將 WARN、FAIL 門檻從 2 降至 1，兩次都攔截過期渲染。同步後，手寫評級案例各有 3/29 與 2/29 項失敗。4/4 個 host 同步通過。Lean 4.24.0 與 TypeScript 差分為 0/1,296。tests/verify-grade-guidance.md 記錄兩份部署版本及變更片段。

## Review & Verify

- **Review**: 2 輪各查 8 個面向，共 0 critical、1 major、0 minor。首輪發現文字片段無法攔截等級與動作錯配，改為逐列核對 5 個等級和兩組狀態動作，12/12 種變異均觸發斷言。第二輪確認修復。
- **Verify**: Grade S，任務、規格 3/3、Constitution 8/8、Knowledge 和測試均通過，Design 不適用。macOS 上 Vitest 4.0.18 通過 10,411/10,415 項，略過 4 項 Windows 測試。
- **Quality Log**: plan WARN 提醒釐清低分重評和重複敘述，已由共用規則投影 B/C/D 並逐處檢查門檻。review WARN 為上述渲染契約缺口，複審通過。

# specify-workflow-invariants — Archive Summary

- **Archived**: 2026-12-12
- **Original Created**: 2026-12-12T13:55:10.600Z
- **Quality Grade**: S
- **Issue**: #486
- **Plan Decision**: plan (graded_by: human)

## User Story

維護者需要獨立驗證狀態轉移、評級和重播，並能在相同輸入上比對 CLI 建議、結束碼及持久寫入，以追查越站風險。

## Affected Modules

| Module | Impact | Description |
|--------|--------|-------------|
| tests | Medium | 增加跨條件斷言與隔離診斷，保留修正前的觀測。 |

## Requirements

| REQ ID | Status | Description |
|--------|--------|-------------|
| REQ-TESTS-154 | ADDED | 檢查狀態、重評路由、證據、授權和重播，以移除單一規則作為負向對照。 |
| REQ-TESTS-155 | ADDED | 用 13 組輸入重播兩個 verifier 缺口與九項落差，分別記錄路由與寫入。 |

## Completion

- **Tasks**: 15/15 (100%)，另完成 2/2 項驗證。
- **Acceptance Criteria**: 6/6。原表誤導向 archive 為 0/24,192，移除重評規則的副本為 864/24,192。

## Review & Verify

- **Review**: 3 輪，2 critical、3 major、1 minor 皆已修正。隔離外部 Git index、設定與 trace，補強拒絕結果、命令抵達目標服務和 review 證據的檢查。
- **Verify**: Grade S。任務、規格、Constitution、Knowledge、測試均通過，Design 不適用。Vitest 4.0.18 通過 10,324 項，略過 4 項 Windows 測試。
- **Quality Log**: plan WARN 的建議已納入，使用不暫停的前提並分測三種提前驗證起點。前兩輪 review WARN 均已解決，第三輪 PASS，無 FAIL。

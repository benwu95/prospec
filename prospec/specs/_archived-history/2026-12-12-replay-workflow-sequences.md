# replay-workflow-sequences — Archive Summary

- **Archived**: 2026-12-12
- **Original Created**: 2026-12-12T16:37:04.521Z
- **Quality Grade**: S
- **Issue**: #487
- **Plan Decision**: plan (graded_by: human)

## User Story

維護者可重播授權、接受、證據失敗與修補的先後順序，核對重評與實際歸檔結果，並比較指定錯誤版本在既有案例與新 property 的偵測能力。

## Affected Modules

| Module | Impact | Description |
|--------|--------|-------------|
| tests | Medium | 使用固定版本的開發相依套件 fast-check、memfs 與隔離 Git fixture。變異僅套用於記憶體。 |

## Requirements

| REQ ID | Status | Description |
|--------|--------|-------------|
| REQ-TESTS-156 | ADDED | 產生有限操作序列、縮減失敗並重播修正前的四類反例。 |
| REQ-TESTS-157 | ADDED | 比較評級、重評路由與 grant 重複消耗，分開偵測、漏失、等價、逾時及無效執行。 |

## Completion

- **Tasks**: 11/11 (100%)，另完成 2/2 項驗證。
- **Acceptance Criteria**: 6/6。seed 487 執行 45 個操作並略過 102 個，seed 549 重播四項診斷。既有 183 個案例與新 property 各偵測 3/3 種變異，未證明其他錯誤的偵測率。

## Review & Verify

- **Review**: 2 輪，0 critical、1 major。比較器曾將初始化失敗誤列為偵測，修正後兩組測試都會標記無效，回歸測試已驗證。
- **Verify**: Grade S。任務、規格、Constitution、Knowledge、測試均通過，Design 不適用。Vitest 4.0.18 在 macOS 通過 10,332/10,336 項，略過 4 項 Windows 測試。
- **Quality Log**: plan 首輪 FAIL 後採用既有 readReport 讀取報告，第二輪 WARN 的逾時建議已實作。review 首輪 WARN 在修正並重驗後以 PASS 結案。

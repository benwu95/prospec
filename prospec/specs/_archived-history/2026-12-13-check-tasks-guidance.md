# check-tasks-guidance — Archive Summary

- **Archived**: 2026-12-13
- **Original Created**: 2026-12-13T05:11:28.652Z
- **Quality Grade**: S
- **Issue**: #506
- **Plan Decision**: plan (graded_by: human)

## User Story

維護者需要分別驗證 Tasks 是否允許進入 Implement，以及工作項目與測試證據是否允許寫入 implemented。即使合法豁免測試，未完成的程式工作與缺少的 Task Verifier 報告仍應阻擋寫入。

## Affected Modules

| Module | Impact | Description |
|---|---|---|
| tests | 中 | 重用 Plan 測試介面，獨立核對 Tasks 路由、寫入、持久化結果與部署指引。 |

## Requirements

| REQ ID | Status | Description |
|---|---|---|
| REQ-TESTS-169 | ADDED | 對照 Task Verifier 歷程、工作種類與測試證據，區分進入 Implement 和完成實作，驗證指引及變異偵測。 |

## Completion

- **Tasks**: 7/7（100%），另完成 2/2 項驗證。
- **Acceptance Criteria**: 4/4 個凍結情境。quick、standard、full 各 32 組，另驗證 backfill 缺少草稿與已晉升兩組。97/97 個目標測試通過，共 98 組路由與寫入對照。
- 6/6 組具名變異皆觸發預期失敗。固定字串斷言 7 → 5，正規表示式 1 → 3。移除兩項重複檢查前後皆偵測相同錯誤，補上進入與完成條件。逐項理由與重播方式見 `tests/tasks-guidance.md`。

## Review & Verify

- **Review**: 獨立審查 1 輪、8 個面向，0 critical、0 major、0 minor。
- **Verify**: S。任務、1/1 條需求、8/8 條 Constitution、6/6 個模組 Knowledge 與測試均 PASS，Design 不適用。Vitest 4.0.18 共 377/377 個檔案通過，10,617/10,621 項測試通過，4 項平台限定測試略過。
- **Quality Log**: Plan WARN 指出略過未完成工作項目的變異須作用於實際執行檢查的 service。已在 `change-status.service.ts` 注入變異，三種 scale 在通過測試與合法豁免時的 6 組未完成案例均如預期失敗，12 組對照仍通過。無人工覆寫。

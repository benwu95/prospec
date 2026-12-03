# batch-ratchet-blobs — Archive Summary

- **Archived**: 2026-12-03
- **Original Created**: 2026-12-03T15:50:11.940Z
- **Quality Grade**: S
- **Issue**: https://github.com/benwu95/prospec/issues/458
- **Plan Decision**: plan (graded_by: human)

## User Story

身為用 `prospec check --strict` 管理 Knowledge 大小的維護者，我需要在一個固定時限內量測超標的 L1/L2 檔案。可安全合併的 Git 讀取共用一個 batch，並保留 checkout 轉換和既有評級規則。

## Affected Modules

| Module | Impact | Description |
|---|---|---|
| lib | 行為更新 | Collector 共用 30 秒 Git deadline，依實際 Git 屬性與路徑選擇讀取方式；失敗或逾時不發布部分量測。 |
| tests | 回歸覆蓋 | 驗證 batch 行程數、共用時限、二進位分界、缺筆、巢狀路徑和 Git checkout 轉換。 |
| templates | 文件規格 | 雙語設定參考說明批次 `-Z`、Git 2.42、256 MiB 和錯誤修正方式。 |

## Requirements

| REQ ID | Status | Description |
|---|---|---|
| REQ-LIB-111 | MODIFIED | 為 merge-base 量測加上單一 filtered batch 與共用 deadline。 |
| REQ-TESTS-148 | MODIFIED | 記錄 batch、deadline、全部成功才套用和 checkout 相容性的回歸案例。 |
| REQ-TEMPLATES-274 | MODIFIED | 雙語文件記載批次 Git 版本、時限和環境錯誤處理。 |

## Completion

- **Tasks**: 13/13 程式任務完成，3/3 驗證任務完成。
- **Acceptance Criteria**: 5/5 個凍結情境已核對。200 個超標 L2 檔案的啟用中位數由 1,978.05 ms 降至 100.59 ms，關閉由 25.04 ms 至 23.95 ms。

## Review & Verify

- **Review**: 3 輪累計 1 critical、1 major，均已修正。巢狀專案的 batch 路徑以 Git 實際回報的 prefix 為準，雙語文件準確區分一般 merge-base 失敗與逾時。
- **Verify**: 最終 Grade S。Tasks、delta spec、Constitution、Knowledge 與測試均 PASS，3/3 條 REQ 和 8/8 條 Constitution 規則通過，design 不適用。Vitest 368/368 個檔案通過，10,001 個案例通過、4 個略過，行覆蓋率 98.19%。
- **Quality Log**: Plan 首輪確認 raw batch 會漏掉 Git conversion 設定驗證，後續改用 filtered batch。Tasks 首輪補齊雙語合約與測試先行順序。Review 首輪 WARN 隨兩項修正結案。Verify 首輪 Grade C 的雙語 `-Z` 缺漏已補齊並通過第二輪。

## Knowledge Update

`lib`、`tests`、`templates` 的 Knowledge 已同步並蓋章，內容涵蓋 batch 讀取、測試證據與設定文件。

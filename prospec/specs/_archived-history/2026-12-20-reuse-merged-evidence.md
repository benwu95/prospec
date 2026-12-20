# reuse-merged-evidence — Archive Summary

- **Archived**: 2026-12-20
- **Original Created**: 2026-12-20T08:29:01.272Z
- **Quality Grade**: S
- **Issue**: #530
- **Plan Decision**: option-b (graded_by: human)

## User Story

身為合併後才歸檔的專案維護者，我希望立即歸檔或延後處理積壓時，能逐件沿用輸入仍等價的 review 與全套測試，並知道哪些證據需要重新取得。

## Affected Modules

| Module | Impact | Description |
|---|---|---|
| types | 高 | 定義選用設定與分項證明。 |
| lib | 高 | 核對 Git 歷史並重建受驗範圍。 |
| services | 高 | 記錄證明並在逐件歸檔前複核。 |
| cli | 中 | 接收合併對應並說明每項判定。 |
| templates | 中 | 讓具名預覽與執行沿用同一組對應。 |
| tests | 高 | 用真實 Git 歷史和 TLC 驗證證據重用及拒絕條件。 |

## Requirements

| REQ ID | Status | Description |
|---|---|---|
| REQ-TYPES-123 | ADDED | 僅 change scope 可選用，舊紀錄維持原判定。 |
| REQ-LIB-122 | ADDED | 分別比對分支端、雙親合併結果與目前受驗輸入。 |
| REQ-TESTS-175 | ADDED | 覆蓋立即、延後、批次、衝突、改寫歷史與受驗範圍異動。 |
| REQ-LIB-120 | MODIFIED | 保存重建範圍所需的非空 diff 與歷史依據。 |
| REQ-SERVICES-062 | MODIFIED | 隨核准的 review 一併記錄其證明。 |
| REQ-SERVICES-068 | MODIFIED | 將全套測試證明綁定成功的執行紀錄。 |
| REQ-SERVICES-102 | MODIFIED | 逐件評估並保留其他 gate，在寫入前重查。 |
| REQ-CLI-024 | MODIFIED | 支援重複指定 `--merged`，逐項列出原因與下一步。 |
| REQ-TEMPLATES-285 | MODIFIED | 區分一般初篩與具名預覽，保留批次復原指引。 |

## Completion

- **Tasks**: 20/20 (100%)，另完成 2/2 項驗證工作。
- **Acceptance Criteria**: 5/5。

## Review & Verify

- **Review**: 4 輪，4 critical、2 major、1 minor，均已修正。歷史屬性、檔名歧義與 checkout 轉換無法證明時不沿用，發布後同步失敗仍保留診斷。
- **Verify**: S。任務、規格、Constitution、Knowledge 與測試皆 PASS，設計不適用。9/9 項需求符合。Vitest 4.0.18 通過 11,142 項，略過 4 項 Windows 專用測試。
- **Quality Log**: Plan 提醒初篩可能顯示過期，已補具名預覽指引及一般判定對照。前三輪 review 的 WARN 涵蓋 Git 歷史判讀、效能量測、分項測試與診斷。達輪數上限後經授權排除 GIT_CONFIG 重新導向，第四輪通過。沒有 FAIL 紀錄。

<!-- prospec:escalation-history -->
## Escalation History

Lifetime events: 1. Overrides: 1. Completeness: legacy-partial.

| Ordinal | Station | Trigger | Event | State |
|---|---|---|---|---|
| 1 | prospec-review | max_rounds_exceeded | review:3 | not pending |

| Event | Station | Reason | Usage |
|---|---|---|---|
| review:3 | prospec-review | 開發者確認授權第 4 輪，修正 GIT_CONFIG 隱藏 checkout 轉換造成的證據誤判，重新驗證並獨立審查。 | consumed by prospec-review:a943ec5ee799ee86f8caa6d0003ed5a4662e00383df4f481af1f70419c15d5d1 |
<!-- prospec:escalation-history-end -->

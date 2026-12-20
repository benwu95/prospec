# archive-pending-changes — Archive Summary

- **Archived**: 2026-12-20
- **Original Created**: 2026-12-20T00:55:20.149Z
- **Quality Grade**: S
- **Issue**: #518
- **Plan Decision**: option-b (graded_by: human)

## User Story

維護者可以在本機查看已驗證但尚未歸檔的 change、等待天數及受阻原因。確認要處理的名稱後，逐件重新檢查並歸檔，依原始識別碼接續尚未完成的規格審閱與收尾。

## Affected Modules

| Module | Impact | Description |
|--------|--------|-------------|
| cli | High | 顯示待歸檔提醒、候選、衝突與逐件重試方式。 |
| services | High | 共用預覽結果，執行前重查每件，保留部分發布的歸檔位置。 |
| lib | High | 每個階段統一讀取核心檔案，區分缺檔與不支援的檔案型別。 |
| types | Medium | 定義等待天數、候選數與證據過期的判定欄位。 |
| templates | High | 先確認目標，再逐件審閱需求、完成摘要及 finalize。 |
| tests | High | 覆蓋批次衝突、來源保全、證據失效、部分成功與 CLI 相容性。 |

## Requirements

| REQ ID | Status | Description |
|--------|--------|-------------|
| REQ-CLI-069 | ADDED | 顯示待歸檔件數與等待天數。 |
| REQ-SERVICES-137 | ADDED | 唯讀診斷、衝突辨識、逐件准入與復原。 |
| REQ-SERVICES-138 | ADDED | 四個核心輸入限一般檔案，移交前與 staging 核對內容。 |
| REQ-TEMPLATES-285 | ADDED | 確認批次範圍並依原始歸檔識別碼收尾。 |
| REQ-CLI-024 | MODIFIED | 開放不帶名稱的 `archive --pending --dry-run`，實際歸檔仍須指定名稱。 |
| REQ-SERVICES-071 | MODIFIED | 在相同輸入下維持預覽與執行結果一致，逐件判斷變動。 |

## Completion

- **Tasks**: 24/24 (100%), 1/1 [V] (not counted)
- **Acceptance Criteria**: 15/15

## Review & Verify

- **Review**: 累計 5 輪完整審查，3 項 critical、0 項 major。已修正共用掃描讀取受拒輸入、非字串狀態誤列候選及拒絕訊息漏報檔名。第 4 輪通過，文件計數更正後再審未發現新問題。
- **Verify**: Grade S。任務、需求、Constitution、Knowledge 及測試均通過，未指定設計來源。11,091 項測試中 11,087 項通過，4 項限 Windows 略過。行覆蓋率 98.28%。
- **Quality Log**: 規劃審查後更正 product.md 更新條件。第 3 輪達審查上限，開發者授權釐清範圍並移除跨入口連結追蹤。其他子系統另行連回受拒輸入的設定不在保證範圍。首次驗證因 lib 文件檔案數過期取得 C，更正為 86 後重新驗證通過。

<!-- prospec:escalation-history -->
## Escalation History

Lifetime events: 1. Overrides: 1. Completeness: legacy-partial.

| Ordinal | Station | Trigger | Event | State |
|---|---|---|---|---|
| 1 | prospec-review | max_rounds_exceeded | review:3 | not pending |

| Event | Station | Reason | Usage |
|---|---|---|---|
| review:3 | prospec-review | 依開發者授權，#518 只保證 archive 核心輸入與批次掃描，排除將 .agents、SKILL.md 等其他入口另行連回受拒檔案的非正常設定。移除跨入口追蹤，依此範圍繼續第 4 輪。 | consumed by prospec-review:c549a0220d0edb8766e563918a43fd440937e05776f360f938d3c0aa4e679e46 |
<!-- prospec:escalation-history-end -->

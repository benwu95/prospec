# resume-backfill-drafts — Archive Summary

- **Archived**: 2026-12-20
- **Original Created**: 2026-12-20T15:04:24.485Z
- **Quality Grade**: S
- **Plan Decision**: option-a (graded_by: human)

## User Story

維護者可在下一次工作階段透過 `prospec status` 找回既有專案的 Backfill 草稿，與領域專家核對行為並確認 feature slug。人工確認後，開發者可在原目錄晉升，保留草稿、模組追溯與中斷前已完成的內容。

## Affected Modules

| Module | Impact | Description |
|--------|--------|-------------|
| types | Medium | 區分待審項目與正式站點路由。 |
| lib | High | 辨識純草稿，檢查各層目錄與檔案，排他建立 metadata。 |
| services | High | 分流待審草稿，重查位元組後在原處建立晉升文件。 |
| cli | High | 新增明示晉升旗標及人工審閱提示。 |
| templates | High | 區分萃取、審閱、首次晉升與中斷接續。 |
| tests | High | 以單元、整合、E2E、契約測試及 TLA+ 驗證路由與檔案保護。 |

## Requirements

| REQ ID | Status | Description |
|--------|--------|-------------|
| REQ-LIB-123 | ADDED | 共用純草稿資格檢查。 |
| REQ-SERVICES-139 | ADDED | 在原目錄安全啟動晉升。 |
| REQ-TESTS-176 | ADDED | 覆蓋狀態分流、晉升與拒絕路徑。 |
| REQ-LIB-031 | MODIFIED | 以相同結構驗證排他建立 metadata。 |
| REQ-CHNG-001 | MODIFIED | 限定純稿原地建立的入口。 |
| REQ-CHNG-003 | MODIFIED | 晉升要求至少一個追溯模組。 |
| REQ-CHNG-005 | MODIFIED | 同名拒絕時保留既有工作。 |
| REQ-TYPES-070 | MODIFIED | 新增選填的 backfillDrafts，維持站點順序。 |
| REQ-SERVICES-070 | MODIFIED | 分開列出草稿、錯誤及一般 change。 |
| REQ-SERVICES-095 | MODIFIED | 有待審稿時不顯示 drift。 |
| REQ-CLI-023 | MODIFIED | 文字與 JSON 均提示人工審閱。 |
| REQ-TEMPLATES-104 | MODIFIED | 首次僅建立草稿，重入保留現有內容。 |
| REQ-TEMPLATES-118 | MODIFIED | 確認後依原名建立，中斷時補缺件。 |
| REQ-TEMPLATES-119 | MODIFIED | 區分待審、晉升中及完成三種情況。 |
| REQ-TEMPLATES-165 | MODIFIED | 由 CLI 檢查草稿與建立晉升記錄。 |

## Completion

- **Tasks**: 24/24 (100%)，另完成 1 項驗證。
- **Acceptance Criteria**: 8/8

## Review & Verify

- **Review**: 2 輪完整審查，1 critical / 1 major 已修正並經獨立複驗。拒絕透過父目錄 symlink 寫入信任區，補強 Skill 契約及中斷狀態說明。保留 1 minor，Backfill 指引可明示以 `prospec status --json` 讀取 action。
- **Verify**: Grade S。Tasks、Knowledge、Tests、Delta Spec（15/15）、Constitution（8/8）皆通過，Design 不適用。Vitest 4.0.18 共 11,189 項通過、4 項限 Windows 略過，行覆蓋率 98.29%。
- **Quality Log**: Plan 初審 FAIL，補正後複驗 WARN，已把待審稿與 drift 共存、重入審閱及中斷復原納入測試。Review 首輪 WARN，第二輪 PASS。TLC 正常模型遍歷 11 個狀態，略過審閱與接納損壞目錄均觸發預期反例。

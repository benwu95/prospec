# flip-test-evidence-defaults — Archive Summary

- **Archived**: 2026-12-23
- **Original Created**: 2026-12-23T04:15:45.736Z
- **Quality Grade**: A
- **Plan Decision**: option-b (graded_by: human)

## User Story

採用 prospec 的下游專案開發者未設定 `test_evidence` 時，只修改 Knowledge 文件不會讓測試 evidence 過期；明寫 `exclude_knowledge: false` 的專案仍可引用同一個 change 已認證的 full run，輸入與指令沒變就不必重跑測試。

使用 change scope 的開發者未設定 `reuse_after_merge` 時，evidence 會附上 merge proof，合併後才決定用 `prospec archive --merged` 也來得及。

既有專案的維護者能從升級指南得知新預設，並以一行設定關閉各項；測試會讀 Knowledge 的專案應設 `exclude_knowledge: false`，本 repo 即如此設定。

## Affected Modules

| Module | Impact | Description |
|--------|--------|-------------|
| lib | High | `resolveTestEvidenceSettings` 集中解析三個預設；預設排除無法認證時，原因訊息指出可設 `exclude_knowledge: false`；目錄被同名檔案取代時可正常記錄。 |
| types | Low | 修正已不成立的 opt-in 註解；schema 邏輯不變。 |
| services | Low | `agent sync` 以解析後的設定決定 verify 的重用路徑；README 內容不受影響。 |
| templates | Medium | verify Step 0 依解析結果渲染；設定範例、lifecycle 與 test-quality lens 改寫為新預設。 |
| tests | Medium | 新增預設解析與未設定時的端對端測試；依賴舊預設的測試改為明寫設定。 |

## Requirements

| REQ ID | Status | Description |
|--------|--------|-------------|
| REQ-LIB-124 | ADDED | 三個 test evidence 設定的單一解析處 |
| REQ-TESTS-179 | ADDED | 預設設定的回歸測試（規劃時編號為 177，因 `main` 已占用而改號） |
| REQ-TYPES-115 | MODIFIED | Knowledge 排除在 repository scope 預設啟用 |
| REQ-TYPES-121 | MODIFIED | full-run 重用預設啟用 |
| REQ-TYPES-123 | MODIFIED | change scope 預設記錄 merge proof |
| REQ-LIB-033 | MODIFIED | 測試 evidence 判定改用中性的政策名稱 |
| REQ-LIB-119 | MODIFIED | 認證重用以 `reuse_full_run: false` 關閉 |
| REQ-TEMPLATES-284 | MODIFIED | verify 渲染解析後的重用路徑 |
| REQ-TEMPLATES-251 | MODIFIED | 無依據移除明寫的 `exclude_knowledge: false` 屬放寬測試關卡 |
| REQ-TEMPLATES-154 | MODIFIED | verify Step 0 引用 REQ-TEMPLATES-284 的路徑 |
| REQ-TESTS-137 | MODIFIED | Knowledge 排除的重用回歸測試改用中性名稱 |

## Completion

- **Tasks**: 22/22 (100%)，另完成 3/3 項 [M]/[V]
- **Acceptance Criteria**: 17/17

## Review & Verify

- **Review**: 5 輪完整審查，共 1 critical / 2 major，皆已修正，末輪 0 critical / 0 major。critical：目錄被同名檔案取代時，預設排除會拒絕記錄。major：設定範例仍寫 `reuse_after_merge: false`；首頁仍稱測試 evidence 預設包含 Knowledge。保留 3 minor：`src/types/status.ts:31` 與 `src/services/knowledge-verify.service.ts:47` 的註解仍把 Knowledge 列為測試輸入；evidence 格式說明未註明只適用 repository scope；`docs/i18n.js:83` 中文漏了「合併後」。
- **Verify**: Grade A。Tasks、Knowledge、Tests、Delta Spec（11/11）通過，Constitution 為 WARN，Design 不適用。acceptance baseline 為 revision 2（late-capture），等級上限為 A。完整測試 11,288 項通過、4 項略過。
- **Quality Log**: INVEST WARN（US-4 無法獨立於 US-1 至 US-3 交付）。Plan 初審 WARN（三條既有 REQ 與新預設矛盾），rebase 後再審 WARN（CI 檢查數與 token 上限敘述錯誤）；Tasks 初審兩次 WARN（部署指令、token 基準漏列 skill）；補正後皆確認 PASS。Review 第 1、3 輪 WARN，修正後 PASS。兩次審查委派因用量限制與當機中斷，重新執行。
- **已知取捨**: 啟用 Knowledge 排除時，30,003 個追蹤檔的 `check --json` 中位數由 1.48 秒增為 1.83 秒。其他 8 條既有 REQ 仍以「opt-in」稱呼這些行為，條件仍成立，未改寫。

## Knowledge Update

- `prospec/ai-knowledge/modules/{lib,types,templates,tests}/README.md`

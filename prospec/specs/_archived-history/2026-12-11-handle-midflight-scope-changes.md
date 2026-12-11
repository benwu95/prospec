# handle-midflight-scope-changes — Archive Summary

- **Archived**: 2026-12-11
- **Original Created**: 2026-12-11T06:44:19.481Z
- **Quality Grade**: S
- **Issue**: https://github.com/benwu95/prospec/issues/479
- **Plan Decision**: option-a (graded_by: human)

## User Story

身為以 prospec workflow 推進 change 的開發者，
我希望驗收情境在實作開始前（story 或 plan 站）的修訂仍被視為實作前凍結，
以便依 plan verifier 或我自己的要求修正情境時，verify 仍可給出 S，且不佔用 A 的 WARN 額度。

另含 US-2（implement 途中發現 task、REQ、驗收情境或方向被推翻時，依被推翻的最低一層處理，範圍決定交給開發者）。

## Affected Modules

| Module | Impact | Description |
|--------|--------|-------------|
| lib | Medium | `acceptance-baseline.ts` 新增 `isPreImplementationCapture`（以 `isStatusBefore(status, 'tasks')` 實作），是 verify 界線的單一來源；`requirement-assessment.ts` 缺口訊息改為「at tasks or later」 |
| services | Low | `verify-record.service.ts` 依 current revision 的 `captured_status` 判定 `frozen`／`late-capture`，不再讀 origin |
| types | Low | `station-references.ts` 為 `prospec-implement` 註冊 in-phase reference `scope-change.md`（site：Error Handling，含 `conditionHint`）；acceptance schema 與 origin 推導不變 |
| templates | Medium | 新增 `references/scope-change.hbs`（task／REQ／驗收情境／方向四層加 quick 段與開發者決定規則）；implement 的 Error Handling 改指向該 reference、不再導回 plan，新增「不得把沒實作的 task 打勾」的 NEVER；`metadata-format` 改寫 late-capture 的界線說明 |
| docs | Low | 雙語 CLI reference 的 `--amend-scenarios` 說明改為 tasks 起才是缺口、origin 只記錄是否在 story 擷取；reference 計數 26→27 |
| tests | Medium | 界線真值表、只有 reason 不同的修訂、plan／tasks／手寫舊紀錄的 verify 整合案例、section-scoped 與逐 host 的 contract 斷言與 mutation、CLI reference 文件契約；兩份 baseline fixture 重新擷取 |

## Requirements

| REQ ID | Status | Description |
|--------|--------|-------------|
| REQ-TEMPLATES-280 | ADDED | Implement handles mid-implement scope changes by the lowest overturned layer（新 slice US-59） |
| REQ-DOCS-004 | ADDED | CLI references describe the late-capture gap boundary（US-1） |
| REQ-LIB-085 | MODIFIED | Requirement coverage and judgment floor（缺口改為 captured_status 為 tasks 起；story／plan 為實作前凍結） |
| REQ-TYPES-103 | MODIFIED | Acceptance baseline revision contract（origin 只是 provenance） |
| REQ-TEMPLATES-150 | MODIFIED | metadata.yaml Format Reference（late-capture 界線與 origin 的關係） |
| REQ-TESTS-123 | MODIFIED | Frozen acceptance and per-REQ verification regression suite（plan／tasks／舊紀錄與 reason-only 案例） |
| REQ-TEMPLATES-161 | MODIFIED | Workflow Skills Delegate Scaffold, Status and quality_log（Phase 4 bullet 只釘 Phase 4 的 load point） |

五條 MODIFIED REQ 被取代的 bullet 依 delta-spec 的 `**Dropped:**` 宣告移除。REQ-TEMPLATES-280 由 archive 機械插入 feature 索引後移入新 slice `sdd-workflow/us-59.md`，Task Layer bullet 依 review 修正收斂為「移除或改寫為未勾選的新 task 行」，摘要句補上被擋住的 task 維持未勾選並記錄 blocker。

## Completion

- **Tasks**: 16/16 (100%), 5/5 [M]/[V] (not counted)
- **Acceptance Criteria**: 9/9 凍結 scenarios（revision 2）無語意偏離（verify 2/5）；US-1 第 5 條情境於 plan 站依 r1 verifier 修訂，新規則下不構成缺口

## Review & Verify

- **Review**: 3 round(s), 0 critical / 1 major — R1-01（major，docs-claims）：implement 的新 NEVER 把補救寫成無條件，對被 blocker 擋住的 task 不成立；另有 minor：R1-02 已打勾 task 改寫後的 checkbox 狀態、R1-03 contract 斷言缺 mutation 與逐 host 斷言（round 2 再次出現同類）、R1-04 load point 缺 `conditionHint`、R1-05 舊紀錄測試缺獨立 oracle、R2-01 R1-04 的修正缺回歸測試、R3-01 整合測試 regex 讀到 revision 1。開發者選擇全部修正，每項都有 mutation 轉紅的回歸測試；R3-01 於 round 3 之後修正、未再派第 4 輪 fresh review，以 session 內 probe 驗證。review.md 的 Status 欄仍為 open（re-review 未重新歸檔已修正項），修正紀錄見 tasks.md 的 Review 修正各節；reviewer 皆為 fresh-subagent，fix-induced 28.6%。
- **Verify**: Grade S — task-completion、knowledge、tests（machine）PASS；delta-spec-compliance 7/7 REQ、constitution 8/8 條（judgment，fresh-subagent）PASS；design not-applicable；`pnpm test` exit 0（10,069 passed／4 skipped）。
- **Quality Log**: new-story PASS；plan 第 1 輪 FLAWS（knowledge-size L2 baseline 缺漏），r2–r7 WARN（各輪不成立子句逐類修正，r6、r7 無不成立子句），開發者簽核 option-a 並決定三個範圍問題（不重跑 Task Verifier、plan 直轉 implemented 與 verify record 路徑列為接受的限制、情境層連帶處理移至 #480）；tasks WARN（fixture 列與 RED 記錄區分，已採納）；review 第 1 輪 WARN（R1-01），第 2、3 輪 PASS。

## Known Limitations

- `prospec change status` 允許沒有 tasks.md 時由 plan 直接轉 implemented，`verify record` 也不檢查進入 status；這兩條路徑上 plan 站的修訂會被視為實作前。開發者接受為限制，寫入端 admission 屬 #476。
- REQ 層要求的重錄 plan verifier 與重新簽核只由 reference 文字要求，CLI 不強制（#476）。
- 情境層修訂連帶改寫 delta-spec、plan、tasks.md 時的處理，以及「最低一層」的判定，移至 #480。
- origin 仍對 plan 站修訂記 `late-capture`（provenance），與 verify 不視為缺口的差別由 REQ-TYPES-103、metadata-format 與 CLI reference 說明。
- `prospec/ai-knowledge/_lessons-ledger.md:228`、`:310` 敘述 plan 站修訂使 S 不可達，本 change 後不再成立，列為 `prospec-learn` Staleness Sweep 候選。

## Knowledge Update

Module documentation to check:
- `prospec/ai-knowledge/modules/lib/README.md`
- `prospec/ai-knowledge/modules/services/README.md`
- `prospec/ai-knowledge/modules/templates/README.md`
- `prospec/ai-knowledge/modules/types/README.md`
- `prospec/ai-knowledge/modules/tests/README.md`

# cascade-scope-change-artifacts — Archive Summary

- **Archived**: 2026-12-11
- **Original Created**: 2026-12-11T14:18:04.433Z
- **Quality Grade**: S
- **Issue**: https://github.com/benwu95/prospec/issues/480
- **Plan Decision**: plan (graded_by: human)

## User Story

身為看著 agent 逐一完成 task 的開發者，
我希望 implement 途中的範圍變更，不論從哪一層開始處理，凡是改寫到的工件都依它所屬的層完成處理，而且需要我決定的情況不會因為層級怎麼判定而被略過，
以便改過的 delta-spec 與 plan 一定經過獨立 verifier（簽核過的也重新給我簽核），改過的 tasks.md 也維持 task 層的紀錄規則。

## Affected Modules

| Module | Impact | Description |
|--------|--------|-------------|
| templates | Medium | `references/scope-change.hbs`：開頭把「最低一層」定義為能解決發現的最低一層，也就是被推翻的最上游一層（發現所屬的層，決定從哪條路徑開始）；新增 `## Rewritten Artifacts`，不論發現屬哪一層，改寫到的 delta-spec.md、plan.md 走 REQ 層步驟，tasks.md 走 task 層步驟；`## Developer Decision` 改為在改寫 delta-spec.md 或 plan.md 之前停下等決定，只改 tasks.md 的 task 層發現不需決定；quick 段不變 |
| tests | Low | REQ-TEMPLATES-280 區塊新增段落順序、開頭段與 Rewritten Artifacts 的 section-scoped 斷言，十二條先斷言已套用再轉紅的 mutation；`startup-loading-baseline.json` 的 scope-change 596 → 773 tokens |
| lib | Low | 只重新產生 `bundled-templates.ts`（diff 歸屬的 freshness stamp） |

## Requirements

| REQ ID | Status | Description |
|--------|--------|-------------|
| REQ-TEMPLATES-280 | MODIFIED | Implement handles mid-implement scope changes by the lowest overturned layer（摘要句改為「能解決發現的最低一層」；新增多層巢狀取最上游、改寫工件各走所屬層兩條；開發者決定條件改以發現所屬的層與改寫 delta-spec／plan 為觸發） |

原「WHEN the overturned layer is a REQ, …」bullet 依 delta-spec 的 `**Dropped:**` 宣告由改寫後的決定 bullet 取代。US-59 的 I want 句與一條新驗收情境依 plan 的 Manual Convergence 於 Phase 3.5 收斂；標題不變。

## Completion

- **Tasks**: 5/5 code tasks (100%), 4/4 [M]/[V] (not counted)
- **Acceptance Criteria**: 5/5 凍結 scenarios（revision 1）無語意偏離（verify 2/5）

## Review & Verify

- **Review**: 1 round(s), 0 critical / 0 major — review-clean（fresh-subagent，lenses：correctness、security、spec-architecture、test-quality、docs-claims、parallel-site-completeness）；reviewer 未歸檔的觀察：撤回 task 連帶還原程式碼時，Developer Decision 兩句都不涵蓋，最多造成一次不必要的詢問。
- **Verify**: Grade S — task-completion、knowledge、tests（machine）PASS；delta-spec-compliance 1/1 REQ、constitution 8/8 條（judgment，fresh-subagent）PASS；design not-applicable；`pnpm test` exit 0。
- **Quality Log**: new-story PASS；plan r1 FAIL（SC-002 closure baseline 未量測、Spec 首句歧義），r2、r3 WARN，開發者選擇「收進 plan 後簽核」並簽核；tasks WARN（子句層級的斷言覆蓋與尺寸建議，已在實作時補上斷言與 mutation）；review PASS。

## Known Limitations

- 改寫工件各走所屬層的規則只由 reference 文字要求，CLI 不強制重跑 verifier 或重新簽核（#476）。
- plan.md 內有兩處簽核後未修改的過時描述：Simpler Alternative 的 Chosen 列寫「情境層一句」，Step 5 寫 templates README 的 Ripple Effects（實際段落為 Pitfalls）；記錄於 plan 簽核 note。

## Knowledge Update

Module documentation to check:
- `prospec/ai-knowledge/modules/templates/README.md`
- `prospec/ai-knowledge/modules/tests/README.md`

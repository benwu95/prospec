# mark-station-context-boundaries — Archive Summary

- **Archived**: 2026-12-10
- **Original Created**: 2026-12-09T11:00:01.869Z
- **Quality Grade**: S
- **Issue**: #471
- **Plan Decision**: option-a (graded_by: human)

## User Story

身為使用額度受限訂閱方案的開發者，
我需要每一站結束時的交接與 `prospec status` 告訴我下一站適合在新的 context 開始，以及怎麼進站，
以便不必帶著前面各站累積的 context 繼續。

另含 US-2（離站前把只存在於對話的決定寫進 change 工件）與 US-3（ff cascade 在站別邊界的 context 規則）。

## Affected Modules

| Module | Impact | Description |
|--------|--------|-------------|
| templates | High | 共用 Next-Step Handoff 加入落檔與 context 邊界；entry config、cascade-protocol、explore skill 加入對應敘述與探索例外 |
| cli | Medium | `prospec status` 對 `next` 不為 null 的路由印出 `context:` 行；`status --help` 說明此行 |
| docs | Medium | workflow 概念頁與 CLI reference（含 zh-TW）描述 context 邊界、cascade 規則與探索例外 |
| tests | Medium | contract／unit／e2e 釘住上述敘述，含 mutation 轉紅檢查；startup-loading baseline 與 counts 更新 |

## Requirements

| REQ ID | Status | Description |
|--------|--------|-------------|
| REQ-TEMPLATES-277 | ADDED | Station boundary as a context boundary in the Next-Step Handoff |
| REQ-CLI-066 | ADDED | status output marks the next station as a context boundary |
| REQ-TEMPLATES-278 | ADDED | Cascade context rule at station boundaries |
| REQ-DOCS-003 | ADDED | Public documentation describes the context boundary |
| REQ-TESTS-152 | ADDED | Tests for the context-boundary guidance |
| REQ-TEMPLATES-279 | ADDED | Exploration findings are handed off in the exploring context |
| REQ-TEMPLATES-098 | MODIFIED | Status-Aware Next-Step Handoff（下一步改由 `prospec status` 取得） |
| REQ-TEMPLATES-194 | MODIFIED | L0 Station Transition Protocol in entry config（加入 context 邊界與探索例外） |

US-19 的故事敘述與第一條 Acceptance Scenario 依 delta-spec 的 Manual Convergence 改為「`prospec status` 指名的下一步」。REQ-TEMPLATES-098 舊有的 `_status-lifecycle.md` 契約斷言依 delta-spec 宣告刻意移除。

## Completion

- **Tasks**: 14/14 (100%), 7/7 [M]/[V] (not counted)
- **Acceptance Criteria**: 13/13 凍結 scenarios 無語意偏離（verify 2/5）；US-2.4 依開發者決定由 plan 的跨站依賴盤點與 T6 逐行補讀承載，無 Spec 條目

## Review & Verify

- **Review**: 3 round(s), 0 critical / 1 major — F-1（major，docs-claims）：entry config、explore skill、workflow 概念頁與 cascade-protocol 以全稱寫「站別從 `prospec status` 與工件開始」，未排除探索（探索不寫工件，結果須在同一個 context 交給 `prospec-new-story`），第 1、2 輪分兩次修完，第 3 輪確認；F-2（minor）交接段落未指名 `--amend-scenarios`；F-3（minor）`public-docs.test.ts` 的 mutation 檢查恆真。三項皆 fixed，fix-induced 0%，reviewer 皆為 fresh-subagent。
- **Verify**: Grade S — task-completion、knowledge、tests（machine）PASS；delta-spec-compliance 8/8 REQ、constitution（judgment，fresh-subagent）PASS；design not-applicable；`pnpm test` exit 0。
- **Quality Log**: new-story WARN（三個 story 併一個 change；issue AC-2、AC-4 的實跑量測未列入 scenarios）；plan 第 1 輪 FLAWS（US-2.2／2.3 無對應、REQ-TEMPLATES-195 未列、基準值錯誤等），修訂後 WARN×4，最終 PASS 並經人工簽核；tasks 第 1 輪 FLAWS，修訂後 PASS；review 第 1、2 輪 WARN（F-1 未修完），第 3 輪 PASS。

## Known Limitations

- `prospec status` 的 `context:` 行與其說明不含探索例外：該行只在從另一站往前時成立（開發者決定）。
- 交接段落 820 字元上限沒有測試釘住；e2e 的 halt 斷言維持在 unit 層。
- issue #471 AC-2、AC-4 需以實際 transcript 量測用量，本 change 未執行。

## Knowledge Update

Module documentation to check:
- `prospec/ai-knowledge/modules/templates/README.md`
- `prospec/ai-knowledge/modules/cli/README.md`
- `prospec/ai-knowledge/modules/tests/README.md`

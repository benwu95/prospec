# continue-context-by-request-scope — Archive Summary

- **Archived**: 2026-12-11
- **Original Created**: 2026-12-11T03:44:44.922Z
- **Quality Grade**: S
- **Issue**: https://github.com/benwu95/prospec/issues/477
- **Plan Decision**: plan (graded_by: human)

## User Story

身為以自然語言啟動 prospec workflow 的開發者，
我希望當我的請求終點在本站之後（例如整個 issue、某個後續站別或 PR）時，agent 在站別邊界直接以同一個 context 進下一站，
以便我說明過的終點一路跑完，不必在每個站別邊界多一次往返。

另含 US-2（workflow 概念頁中英兩頁說明請求範圍條件）。

## Affected Modules

| Module | Impact | Description |
|--------|--------|-------------|
| templates | High | 共用 Next-Step Handoff 改為「請求延伸過本站就在這裡繼續，否則建議新 context」；entry config 的 context 邊界句加入請求範圍例外，點名 `prospec status` 的 `context:` 行，並寫明請求只決定 context、不越過站別人工關卡 |
| docs | Medium | workflow 概念頁（含 zh-TW）依請求範圍描述交接，並說明人工關卡仍會讓 agent 停下 |
| tests | Medium | contract 測試的 handoff、entry config、docs 斷言與 mutation 更新；startup-loading baseline 每個含 handoff 的 skill +6 tokens；standard-ui closure 上限 16,426 → 16,429（raised, not earned） |

## Requirements

| REQ ID | Status | Description |
|--------|--------|-------------|
| REQ-TEMPLATES-277 | MODIFIED | Station boundary as a context boundary in the Next-Step Handoff（依請求範圍決定繼續或建議新 context） |
| REQ-TEMPLATES-194 | MODIFIED | L0 Station Transition Protocol in entry config（請求範圍例外、`context:` 行、人工關卡） |
| REQ-DOCS-003 | MODIFIED | Public documentation describes the context boundary（請求範圍條件與人工關卡） |

三條 REQ 原本「continuing here stays allowed」與「outside a cascade」的 bullet 依 delta-spec 的 `**Dropped:**` 宣告由新敘述取代。

## Completion

- **Tasks**: 8/8 (100%), 5/5 [M]/[V] (not counted)
- **Acceptance Criteria**: 6/6 凍結 scenarios 無語意偏離（verify 2/5）；US-1.3 的 non-advance 與 terminal 文字逐字未變

## Review & Verify

- **Review**: 2 round(s), 0 critical / 2 major — R1-1（major，spec-architecture）：handoff 的「continue here」未排除站別人工關卡，verify S/A 後 `prospec status` 指名 archive 時會與「未經核准不 archive」衝突；R1-2（major，parallel-site）：`prospec status` 的 `context:` 行未像 cascade 一樣明文調和。開發者選擇兩項都修，修在 entry config 與兩頁 workflow 文件（handoff 因 closure 預算無餘量未改），四個來源 mutation 皆轉紅；第 2 輪無 finding，兩項 fixed，fix-induced 0%，reviewer 皆為 fresh-subagent。
- **Verify**: Grade S — task-completion、knowledge、tests（machine）PASS；delta-spec-compliance 3/3 REQ、constitution 8/8 條（judgment，fresh-subagent）PASS；design not-applicable；`pnpm test` exit 0。
- **Quality Log**: new-story PASS；plan 第 1 輪 FLAWS（壓縮 non-advance 文字違反凍結情境 US-1.3、基準值與增量錯誤），r2–r4 WARN（字元與 token 增量、note 位置、殘留錯誤子句，r4 收斂），開發者簽核「確認」；tasks WARN（build 順序、`test:coverage`、`knowledge:check` 在 commit 前 skip，實作時採納）；review 第 1 輪 WARN（R1-1、R1-2），第 2 輪 PASS。

## Known Limitations

- `prospec status` 的 `context:` 行（CLI 輸出）文字未改；請求範圍例外由 entry config 明文涵蓋該行，與 cascade 的調和方式一致。
- handoff partial 本身未寫人工關卡限定，依賴每個 session 都載入的 entry config 與各站自己的關卡規則。
- standard-ui closure 上限為 raised, not earned（+3 tokens），餘量為 0。

## Knowledge Update

Module documentation to check:
- `prospec/ai-knowledge/modules/templates/README.md`
- `prospec/ai-knowledge/modules/tests/README.md`

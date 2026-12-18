# accept-scoped-review-tests — Archive Summary

- **Archived**: 2026-12-18
- **Original Created**: 2026-12-18T03:47:39.122Z
- **Quality Grade**: A
- **Issue**: #513
- **Plan Decision**: plan (graded_by: human)

## User Story

As a 用 prospec 走完 review 與 verify 的開發者，
I want review 修正輪可以用專案自己指定的 scoped 測試紀錄，verify 可以重用同一個 change 在相同輸入下已通過的完整測試，
So that 每一輪修正與每次 verify 不必再各跑一次全套測試，而 implement 與 verify 仍以完整測試為依據。

US-1～US-3（scoped tier）來自 issue #513；US-4（full-run reuse）是實作途中依 maintainer 在 #513 的 comment 併入，驗收情境因此在 tasks 之後修訂（late-capture）。

## Affected Modules

| Module | Impact | Description |
|--------|--------|-------------|
| types | Modified | Scoped test command key and evidence tier |
| lib | Modified | Test evidence tiers in the shared test-evidence policy |
| services | Modified | Recording a scoped test run |
| cli | Modified | `prospec check --scoped` and tier output |
| templates | Modified | Scoped test guidance renders only when configured |
| tests | Modified | Scoped test evidence regression coverage |

## Requirements

| REQ ID | Status | Description |
|--------|--------|-------------|
| REQ-TYPES-120 | ADDED | Scoped test command key and evidence tier |
| REQ-LIB-118 | ADDED | Test evidence tiers in the shared test-evidence policy |
| REQ-SERVICES-133 | ADDED | Recording a scoped test run |
| REQ-CLI-067 | ADDED | `prospec check --scoped` and tier output |
| REQ-TEMPLATES-283 | ADDED | Scoped test guidance renders only when configured |
| REQ-TESTS-170 | ADDED | Scoped test evidence regression coverage |
| REQ-TYPES-121 | ADDED | Full-run reuse opt-in and its reuse policy |
| REQ-LIB-119 | ADDED | Certified reuse of the same change's full run |
| REQ-CLI-068 | ADDED | Reuse output names the full-run policy |
| REQ-TEMPLATES-284 | ADDED | Verify reuses a certified full run only when configured |
| REQ-TESTS-171 | ADDED | Full-run reuse regression coverage |
| REQ-LIB-080 | MODIFIED | Shared fresh-test gate for lifecycle entry points |

## Completion

- **Tasks**: 29/29 (100%), 3/3 [M]/[V] (not counted)
- **Acceptance Criteria**: 13/13（US-1～US-4 的驗收情境，verify 2/5 未回報偏差）

## Review & Verify

- **Review**: 5 round(s), 2 critical / 1 major — R1-1 major（review-format 仍無條件要求每次修正跑全套）；R2-1 critical（scoped key 移除後的 unavailable attempt 讓 review merge 取得 no-command 豁免）；R3-1 critical（修 R2-1 的 guard 漏掉 proven-backfill 放寬）。三者皆已修正、補上回歸測試並經後續輪次確認。第 3 輪觸發 `max_rounds_exceeded`，經人工 override 後第 4 輪 review-clean；第 5 輪是 verify 修訂 REQ-TYPES-121 措辭後的重新確認。未修的 minor：R4-1（proven-backfill 分級在兩處各寫一次）、R5-1（Knowledge-exclusion identity 不帶 `fullRunReuse` 沒有測試釘住）、R5-2（雙語設定文件未說明 `exclude_knowledge` 開啟時 `reuse_full_run` 不生效）。
- **Verify**: Grade A — task-completion PASS、knowledge PASS、tests PASS（`pnpm test` exit 0，380 個測試檔）；constitution PASS（fresh-subagent）；delta-spec-compliance 12/12 REQ 由 fresh-subagent 判定 PASS，因 late-capture 記為 not-adjudicated；design not-applicable。
- **Quality Log**: plan audit WARN（US-4 併入後的 10 則措辭建議）；review 第 1～3 輪 WARN（含 circuit breaker 與 `Manual override`）；verify WARN 1 則：acceptance baseline 在 tasks 之後修訂（late-capture）。另有一筆來源不明的 `prospec-tasks` PASS 紀錄，為第一次全套測試期間某個測試寫入本 change 的 metadata，未手動移除。

<!-- prospec:escalation-history -->
## Escalation History

Lifetime events: 1. Overrides: 1. Completeness: legacy-partial.

| Ordinal | Station | Trigger | Event | State |
|---|---|---|---|---|
| 1 | prospec-review | max_rounds_exceeded | review:3 | not pending |

| Event | Station | Reason | Usage |
|---|---|---|---|
| review:3 | prospec-review | R3-1 是小修正，繼續修完 | consumed by prospec-review:a0b6de336a0879fb5e7f73aa23dab801ec28db2dc1e2517b7e12742a86ffb678 |
<!-- prospec:escalation-history-end -->

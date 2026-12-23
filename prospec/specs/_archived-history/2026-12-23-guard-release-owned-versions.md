# guard-release-owned-versions — Archive Summary

- **Archived**: 2026-12-23
- **Original Created**: 2026-12-23T04:35:54.302Z
- **Quality Grade**: S
- **Plan Decision**: plan (graded_by: human)

## User Story

貢獻者（以及替貢獻者實作的 agent）依專案文件實作 feature 時，文件一致說明 CLI floor 與 package 版本只在 release commit 調整，因此不會改動版本。

維護者在 pull request 改動 package 版本或 CLI floor 時會看到 CI 失敗，版本更動不會隨 feature PR 進入 main，也不必靠人工審查發現。

## Affected Modules

| Module | Impact | Description |
|--------|--------|-------------|
| types | Low | `MINIMUM_CLI_VERSION` 的註解與模組 README 改為「只在 release commit 調整、不高於 package 版本」。 |
| tests | Medium | 新增 gate 的單元測試、floor 不高於 package 版本的斷言，CI 步驟順序基準加入 `versions:check`。 |
| templates | Low | REQ-TEMPLATES-160 的 floor 來源敘述改寫；沒有 template 檔案變更。 |

## Requirements

| REQ ID | Status | Description |
|--------|--------|-------------|
| REQ-TESTS-178 | ADDED | `pnpm versions:check` 在 package 版本或 CLI floor 與 merge-base 不同時讓 CI 失敗。 |
| REQ-TEMPLATES-160 | MODIFIED | floor 是 release 擁有的值：在 release commit 設定，且不高於 package 版本。 |

## Completion

- **Tasks**: 10/10 (100%)，另完成 6 項 [M]/[V]；T17 [M]（US-31 情境清單的 Manual Convergence）依設計在 archive 站的規格收斂階段執行，封存時為未勾選。
- **Acceptance Criteria**: 8/8

## Review & Verify

- **Review**: 1 輪完整審查，0 critical / 0 major，review-clean。保留 1 minor：`extractVersions` 的測試只用合成字串，沒有接到真實的 `package.json` 與 `src/types/version.ts`（gate 本身對認不得的宣告會以非零結束碼回報）。
- **Verify**: Grade S。Tasks、Knowledge、Tests、Delta Spec（2/2）、Constitution（8/8）皆通過，Design 不適用。`pnpm test` 共 11,218 項通過、4 項略過，行覆蓋率 98.29%。
- **Quality Log**: Plan 初審 WARN（一項必修：FR-002 的驗收歸屬寫錯），補正後確認 PASS。Tasks 初審 WARN（兩項必修：T1 的 RED 由突變驗證取得、五處 Feature Spec 情境不同步需明載），補正後確認 PASS。Review 與 Verify 皆 PASS。未同步的位置：`CONTRIBUTING.md` 與 `submit-pr` skill 的部分檢查清單、五處重述檢查清單的 Feature Spec 情境。

## Knowledge Update

- `prospec/ai-knowledge/modules/types/README.md`
- `prospec/ai-knowledge/_conventions.md`（Release-Owned Versions）

# decouple-template-test-order — Archive Summary

- **Archived**: 2026-12-24
- **Original Created**: 2026-12-23T08:49:35.121Z
- **Quality Grade**: S
- **Issue**: https://github.com/benwu95/prospec/issues/537

## User Story

**US-1**
As a 維護 prospec 測試的開發者,
I want 以 `-t` 單獨執行任何一個需要「以 prospec partials 編譯模板原始碼」的測試,
So that 我得到的紅燈一定來自受測程式，而不是來自測試的執行順序。

**US-2**
As a 審查 prospec PR 的維護者,
I want 一道自動檢查在測試重新引入「依賴 partials 已被別的測試註冊」的寫法時轉紅,
So that 同類問題不會在下一次新增模板測試時無聲地回來。

## Affected Modules

| Module | Impact | Description |
|--------|--------|-------------|
| lib | Modified | `lib/template.ts` 新增 `renderTemplateSource`：先註冊 helpers 與 builtin partials 再編譯模板原始碼字串；`renderTemplate` 改為委派給它 |
| tests | Modified | 3 個測試檔改用 `renderTemplateSource`；新增 `tests/unit/lib/template-source.test.ts` 與 contract 測試 `tests/contract/template-entry-single-source.test.ts` |

## Requirements

| REQ ID | Status | Description |
|--------|--------|-------------|
| REQ-LIB-125 | ADDED | Render template source through the shared entry |
| REQ-TESTS-180 | ADDED | Tests reach Handlebars only through the template entry |

## Completion

- **Tasks**: 12/12 (100%), 4/4 [M]/[V] (not counted)
- **Acceptance Criteria**: 6/6（凍結 scenario US-1.1–1.3、US-2.1–2.3）

## Review & Verify

- **Review**: 3 round(s), 1 critical / 1 major — 皆已修正並由 round 2 重審確認。R1-1（critical，獨立 verifier 確認）：例外檔以 object destructuring 取出 `compile` 可繞過 `create()`-only 檢查；R1-2（major）：detector 依 loader 拼法判斷，`createRequire(import.meta.url)('handlebars')` 不被偵測，改為以指名套件的字串常值為準。R1-3（minor，docs-claims）仍為 open：`namingLiterals` 上的 JSDoc 描述的是 `handlebarsUses` 的輸出格式，未修。
- **Verify**: 第 1 次 Grade C（constitution FAIL、delta-spec-compliance WARN，同一原因：contract 掃描測試未設 timeout，在 `--coverage` 完整執行下一次以 5394ms 超過 5000ms 預設值）；加上明確的 60 秒 timeout 並補一輪 review 後，第 2 次 Grade S —— task-completion／knowledge／tests PASS（機器），delta-spec-compliance／constitution PASS（fresh-subagent），design not-applicable；`pnpm test` 402 files、11,299 passed、4 skipped、exit 0。
- **Quality Log**: prospec-plan WARN ×2（完整稽核與第 1 次確認各有 1 項 mandatory correction：新 unit 測試須移到獨立檔以符合 US-1.3；Risk Assessment 的 memfs 列與新檔不符），第 2 次確認 PASS；prospec-tasks PASS（5 項 advice）；prospec-review round 1 WARN（R1-1、R1-2 待修），round 2、round 3 PASS；prospec-verify FAIL（Grade C）後 PASS（Grade S）。

## Known Limits

- contract 是靜態檢查：以相對路徑指到 `node_modules/handlebars/...`，或在執行期組出 specifier 的寫法不在偵測範圍內。
- `tests/unit/lib/process-tree.test.ts`（本 change 未修改）在一次 coverage 執行中出現時序性失敗，單獨重跑可通過。

## Knowledge Update

Module documentation to check:
- `prospec/ai-knowledge/modules/lib/README.md`
- `prospec/ai-knowledge/modules/tests/contract-guards.md`

## Renumbering

- delta-spec 與歸檔 bundle 內的編號為 `REQ-LIB-124`／`REQ-TESTS-179`；rebase 到含 PR #540 的 `main` 時與其新增的同號 requirement 衝突，trust zone 與測試內改用 `REQ-LIB-125`／`REQ-TESTS-180`。

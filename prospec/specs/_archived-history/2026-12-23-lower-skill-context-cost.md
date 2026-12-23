# lower-skill-context-cost — Archive Summary

- **Archived**: 2026-12-23
- **Original Created**: 2026-12-21T09:48:56.378Z
- **Quality Grade**: A
- **Issue**: https://github.com/benwu95/prospec/issues/536
- **Plan Decision**: option-a (graded_by: human)

## User Story

As a prospec 維護者，
I want 一個以 story → plan → tasks → implement → knowledge-update → review → verify → archive 路徑為單位的 mandatory context 總和量測與上限，並讓各站重複的固定文字與 scale 專屬段落只在需要時出現，
So that 我看得到使用者實際付出的成本、它不會在沒人注意時回升，而且每一站只為用得到的內容付費。

共三個 story：US-1（路徑量測與上限）、US-2（重複區塊只在需要時出現）、US-3（standard 不載入其他 scale 的專屬內容）。

實測結果：標準路徑 8 站 53,155 → 51,294 tokens；16 個 skill 累計 86,784 → 84,326（anchor 91,150 → 84,326）；reference 總和 52,292 → 52,376（28 份）。plan 原訂的路徑 ≤ 50,500、累計 ≤ 84,000 未達成，開發者於 2026-12-23 決定把目標改成實測值（`_next-step-handoff` 與 archive Phase 3.7 的句子都是 REQ 承載句，再刪會移除 gate 的約束力）。

## Affected Modules

| Module | Impact | Description |
|--------|--------|-------------|
| templates | High | `_escalation-guidance`、`_cli-probe` 縮短；新增 `_exit-gate` partial 取代 7 份複製；verify 的 quick 專屬區塊移到 `verify-quick` reference |
| tests | High | 路徑量測與 anchor、`cli_guidance` 量測列、斷言改指到新承載處、route ceiling 下修 |
| cli | Medium | escalation 區塊印出 decision 帶的處理規則；abandon 的成功／失敗輸出與 `--help` 多出規則文字 |
| types | Low | station reference registry 新增 `verify-quick`；escalation decision 新增 `handling_rules` 與固定規則文字 |
| lib | Low | 註冊 `exit-gate` partial；重新產生 bundled templates；decision 依待處理事件是否有可用 grant 決定規則內容 |

## Requirements

| REQ ID | Status | Description |
|--------|--------|-------------|
| REQ-TESTS-177 | ADDED | Standard change path ceiling |
| REQ-CLI-070 | ADDED | Escalation output carries its handling rules |
| REQ-CLI-061 | MODIFIED | Abandon command and local tracker summary |
| REQ-TEMPLATES-244 | MODIFIED | CLI-Owned Escalation Guidance |
| REQ-TEMPLATES-246 | MODIFIED | Abandon and retry workflow guidance |
| REQ-TESTS-132 | MODIFIED | Abandon and retry regression matrix |
| REQ-TEMPLATES-134 | MODIFIED | verify quick scale-aware reduction |

## Completion

- **Tasks**: 20/20 (100%), 5/5 [M]/[V] (not counted)
- **Acceptance Criteria**: 10/11（verify 2/5 回報 US-3.1 部分偏差：verify 本文的 checklist 與 Startup Loading 第 3、4、7 項仍保留 quick 專屬註記）

## Review & Verify

- **Review**: 1 round(s), 0 critical / 0 major — review-clean。未修的 minor 3 則：F-1（`--json` 輸出不帶 escalation 處理規則，而 plan／tasks 的 rubric 指示讀 `--json`，該路徑上那三條規則沒有承載處）；F-2（`_exit-gate` 各站的參數沒有內容斷言，只靠 token 尺寸 baseline 擋）；F-3（雙語 `docs/getting-started` 與 `docs/README` 的安裝版本與下限仍寫 2.14.1）。
- **Verify**: Grade A — task-completion PASS、knowledge PASS、tests PASS（`pnpm test` exit 0，399 個測試檔、11,213 個測試；`pnpm test:coverage` 另行執行通過，覆蓋率 97%）；delta-spec-compliance WARN（7/7 REQ 由 fresh-subagent 判定 PASS，scenario US-3.1 部分偏差）；constitution WARN（INVEST 的 Independent 局部不符；雙語文件版本字串落後，SHOULD）；design not-applicable。
- **Quality Log**: new-story WARN（INVEST：US-1.3 依賴 US-2／US-3）；plan audit 共 7 筆，含 FLAWS 後修正與實作後因目標改為實測值而重做的完整稽核（WARN，2 項必修已修正並確認 PASS）；tasks audit 4 筆（2 次 FLAWS 後修正、WARN 1 項必修已確認）；review 第 1 輪 PASS；verify WARN 2 則如上。

## PR Review 後的修正

PR #538 的 review（2026-12-23）提出 5 則意見，archive 之後在同一個 PR 內修正：
- 版本字串與 `MINIMUM_CLI_VERSION` 不在本 change 內調整，維持 2.14.1；下一次 release 需把 CLI 下限抬到該版，舊版 CLI 不會印出移到 CLI 的規則。上方 F-3 因此不再適用。
- 處理規則改由 escalation decision 的 `handling_rules` 承載，文字輸出與 `--json` 內容相同，上方 F-1 已解決；待處理事件仍有可用 grant 時，「停下」那一條換成「該 grant 授權一次新的嘗試」。
- REQ-TESTS-177 不再寫入數值上限，只描述由 fixture 之外的 anchor 限制。
- 三份 fixture 的 `note` 補上本次重新量測的條目；`tests/helpers/mandatory-loads.ts` 的 known bound 補上 `verify-quick`。

## Knowledge Update

已同步並蓋章的模組文件：
- `prospec/ai-knowledge/modules/templates/README.md`、`skill-authoring.md`
- `prospec/ai-knowledge/modules/tests/contract-guards.md`
- `prospec/ai-knowledge/modules/cli/README.md`
- `prospec/ai-knowledge/modules/types/README.md`

# Prospec

<div align="center">

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg?style=flat-square)](LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-blue?style=flat-square&logo=typescript)](https://www.typescriptlang.org/)
[![測試](https://img.shields.io/badge/測試-11016%20總計-success?style=flat-square)](./CONTRIBUTING.md#testing)
[![Node](https://img.shields.io/badge/node-%3E%3D22.13-brightgreen?style=flat-square&logo=node.js)](https://nodejs.org/)
[![pnpm](https://img.shields.io/badge/pnpm-%3E%3D11-orange?style=flat-square&logo=pnpm)](https://pnpm.io/)

**讓 AI coding agent 共用、可接續的專案開發流程**

*專案內的規格、規則與變更歷史 · Skills 指引判斷 · CLI 執行確定性步驟*

[English](./README.md) • [專案網站](https://benwu95.github.io/prospec/) • [快速上手](#快速上手) • [為什麼選擇 Prospec？](#為什麼選擇-prospec) • [文件](./docs/README.zh-TW.md) • [運作原理](./docs/concepts/how-it-works.zh-TW.md) • [CLI 參考](./docs/reference/cli-reference.zh-TW.md)

[最新版本](https://github.com/benwu95/prospec/releases/latest) • [升級既有專案](./docs/guides/upgrading.zh-TW.md)

</div>

---

## 什麼是 Prospec？

**Prospec** 的名稱結合 **Project + Specification**。它讓開發者與 AI coding agent **依據專案內的檔案，共用同一套開發流程**。Spec 記錄預期行為；Constitution、conventions 與模組知識留下開發規則及修改程式碼前需要注意的事。進行中的 change 檔案記錄需求、計畫與任務。工作暫停時，`prospec status` 會列出目前站點、下一個 Skill 與阻擋條件，讓使用同一專案的其他 agent 能依據已記錄的狀態接手。

日常工作由 agent 內的 host-aware **Skills** 驅動（Claude Code、Antigravity、Copilot、Codex）。每一站都有操作說明，指引訪談、文件撰寫、審查與裁決等判斷工作；必裝的獨立執行檔 **`prospec` CLI** 則負責確定性的 scaffold、狀態轉換、結構化紀錄、檢查、評分與 spec sync。標準流程是 `story → plan → tasks → implement → knowledge-update → review → verify → archive`；change scale 可能縮短流程。

三個元件協同運作：

```
  你 ⇄ AI agent
     │
     ├─ Skills .......... 執行工作流：story → plan → tasks → implement →
     │                    knowledge-update → review → verify → archive
     │                        ▲
     │                        │ 讀取並擴充
     ├─ AI Knowledge .... 結構化的專案記憶（模組、規格、教訓）
     │                        ▲
     │                        │ 由此生成／重新生成
     └─ CLI (prospec) ... 執行所有確定性步驟：scaffold、狀態轉換、quality-log 寫入、
                          drift 檢查、評分、spec sync
```

**[要接續既有變更嗎？](./docs/concepts/workflow.zh-TW.md#接續進行中的變更)** 在原本的 worktree 執行 `prospec status`，把 change 名稱交給下一位 agent，請它載入指示的 Skill 與變更檔案。只留在對話裡的決定不會跟著移轉。

**遇到阻擋條件時**，依照輸出的指示處理。必要的 plan 或 tasks 驗證須記錄 PASS 或 WARN，且沒有待確認的必修項目。缺少報告時請執行指定的 Skill。若達自動確認上限時仍有新必修項目，即使停用簽核，也須先決定整批項目的處理方式，才能繼續驗證。

**適合誰？** 使用 AI coding agent、希望工作在不同 session 或 agent 之間仍容易理解的團隊與個人開發者；新專案（Greenfield）和既有程式碼庫（Brownfield）都適用。

Review 共用八個 lens，每輪檢查 correctness、security 與 spec-architecture，其餘五個依 diff 決定。審查者視需要載入 security 細節，並依專案規則採用已安裝且適用的審查 Skill。若成本隨資料量增加，且缺少 production 資料量與可執行的量測方法，審查者會要求補上其中一項。`prospec learn yield` 會合併已知別名，並保留必跑的 lens。詳見 [CLI 參考](./docs/reference/cli-reference.zh-TW.md)。

## 為什麼選擇 Prospec？

| 挑戰 | Prospec 如何解決 |
|------|------------------|
| AI 不了解你的程式碼庫 | `prospec knowledge init` + `prospec-knowledge-generate` 自動掃描並生成 AI 可讀文件 |
| 新 agent 不知道工作停在哪裡 | 專案內的 change artifacts 保留進行中的工作；`prospec status` 指出下一站與阻擋條件 |
| Context window 限制 | 漸進式揭露：先載入摘要，細節按需取用 |
| AI 工作流不一致 | 結構化 Skills 強制執行 `story → plan → tasks → implement → knowledge-update → review → verify → archive`，條件分支也明確可見 |
| 切換 agent | Claude Code、Codex、GitHub Copilot 與 Antigravity 共用同一份專案檔案 |
| 設計到程式碼斷裂 | proposal 以 `## Design Source` 宣告 UI 的來源；tasks 排入視覺回歸測試，verify 評估實作與該來源的符合度 |
| Knowledge 容易過時 | 在最終 review/tests/verify 前同步 Knowledge；verify 採 repository-wide Knowledge health，S/A prompt 確認已驗證輸入，archive 複核同步 |
| 修正引入新缺陷 | `prospec-review` 每批修正後預設重審完整 diff。符合條件的局部修正可採 focused review。兩種模式都在首次通過且沒有未解決 critical 或 major 的那一輪停止 |
| 教訓無法跨 session 留存 | `prospec-learn` —— 反覆出現的修正經人工核可晉升為版控的團隊規則 |

> 每一列都對應某個 Skill 或命令 —— 見 [AI Skills 與工作流程](./docs/concepts/workflow.zh-TW.md) 與 [CLI 參考](./docs/reference/cli-reference.zh-TW.md)。

---

## 快速上手

**從安裝到交給 AI 第一個任務，大約只要五分鐘。** 安裝 CLI、執行 Quickstart，接著用自己的話告訴 agent 你想改什麼。

> 專案已經在用 Prospec？請先更新 CLI，再執行 `prospec upgrade`。驗證報告格式與 CLI 轉站條件的變更見[升級指南](./docs/guides/upgrading.zh-TW.md)。

### 前置需求

- **AI CLI**（至少一個）：[Claude Code](https://docs.anthropic.com/claude/docs/claude-code)（推薦）、[Codex CLI](https://developers.openai.com/codex/cli)、[GitHub Copilot CLI](https://docs.github.com/copilot/github-copilot-in-the-cli) 或 [Antigravity CLI (agy)](https://antigravity.google/)
- **Node.js** >= 22.13.0 —— 只有 npm/npx 或參與本專案開發時需要；下方的獨立執行檔不需要。
- **git**：需已安裝，且專案位於 git work tree 內（repository 的子目錄也可以）——`prospec` CLI 會拒絕在其他目錄執行；`--version`、`--help`、`help`、`print-template` 與 `config` 不受限制。

### 1. 安裝

**獨立執行檔**支援 macOS（Apple silicon 或 Intel）、Linux x64 與 Windows x64。
對於 macOS 和 Linux，可執行一鍵安裝腳本（自動安裝至 `~/.prospec/bin` 並設定 `PATH`）：
```bash
curl -fsSL https://raw.githubusercontent.com/benwu95/prospec/main/install.sh | bash
```

對於 Windows，可執行一鍵 PowerShell 安裝腳本：
```powershell
powershell -c "irm https://raw.githubusercontent.com/benwu95/prospec/main/install.ps1 | iex"
```

在 agent 使用的 shell 執行 `prospec --version` 確認版本。指定版本、手動下載與 Node.js 安裝方式見[入門指南](./docs/getting-started.zh-TW.md#1-安裝)。

### 2. 建立專案骨架

`prospec quickstart` 依序執行 `init` 與 `agent sync`。已有設定時會略過初始化，仍會重新同步 agent 檔案。產生 Knowledge 或記錄審查與測試證據前，用 `git add` 將要納入的新檔案加入暫存區。已追蹤檔案的修改直接從工作樹讀取，無須再次暫存。掃描會略過未追蹤檔案，並套用敏感檔案與專案的排除規則。

```bash
cd my-project                 # git repository；尚未初始化時先執行 `git init`

prospec quickstart            # → 選擇 AI Assistant、選擇文件語言；建立 .prospec.yaml + 各 agent config + Skills
```

`prospec quickstart` 會執行 `agent sync`，寫入 **Claude Code** → `CLAUDE.md` + `.claude/skills/`；**Antigravity / Codex / Copilot** → `AGENTS.md` + `.agents/skills/`。接著在你的 AI Agent 中完成收尾：

```text
🤖 Run inside your AI Agent chat:
prospec-quickstart           # 在地化觸發詞、同步 Skills 並準備 Knowledge 掃描
```

這個 Skill 會把掃描結果交給 `prospec-knowledge-generate`，由它建立專案索引與模組指南。

### Skill 呼叫方式

`prospec-<name>` 是 canonical Skill identity。手動呼叫時使用的語法屬於 host，而不是 Skill 名稱本身：

| Host | 明確呼叫方式 |
|------|--------------|
| Claude Code | `/prospec-<name>` |
| Codex | `$prospec-<name>` |
| GitHub Copilot | `/prospec-<name>` |
| Antigravity | 以 bare Skill name 提及，或在 Skills browser 選取：`prospec-<name>` |

這些形式只用於明確呼叫；Skill 的 description 與 triggers 仍支援 implicit discovery，因此沒有任何 workflow 變成只能手動執行。

### 3. 跑你的第一個變更（在 AI Agent 中）

需求明確時，請 agent 使用 `prospec-ff`。以下示範未啟用 plan 簽核暫停的 standard 變更。

```text
🤖 Run inside your AI Agent chat:
你 ▸ 請用 prospec-ff 加入深色模式切換，重新載入後要記得我的選擇。

Agent 接手需求並執行 prospec-ff：
  • 起草 story 並記錄假設（需要訪談時使用 --interactive）
  • 依序驗證 plan 與任務清單
  • machine gates 通過後自主繼續：

  實作 → 更新 Knowledge → 記錄測試 → review → verify → GRADE A
                           → Tastemaker sign-off（你檢視 diff + evidence）
                           → 你核准 commit 與 archive ✓
```

需要你決定時（含適用的 plan 驗證前方向選擇），agent 會暫停。若 gate 失敗或觸發 circuit breaker，流程也會停止。Commit、push 和 archive 都需要明確授權。詳見 [cascade 與暫停](./docs/concepts/workflow.zh-TW.md#cascade-與暫停)或[逐站操作指南](./docs/getting-started.zh-TW.md#3-跑你的第一個變更在-ai-agent-中)。

**直接使用 CLI 時**，請自行宣告 Skill 通常會判定的範圍。執行 `prospec change story <name> --related-module <module>`，每個受影響模組各指定一次旗標。確認沒有相關模組才使用 `prospec change story <name> --no-related-modules`。既有宣告可用 `prospec change related-modules` 更正。

Worktree 模式下，active changes 留在來源的 `.prospec/changes/`；完整 archive／abandoned bundles 保存於 main worktree 對應專案的 `.prospec/archive/`／`.prospec/abandoned/`。用 `prospec history paths --json` 查看實際位置；既有本地歷史先以 `prospec history import --from <project-root> --dry-run` 檢查。Summary 編輯使用回傳的 `archivePath`，並在移除來源 worktree 前以 `prospec archive finalize <name> --bundle <archiveIdentity>` 完成來源 spec history。此保存機制不等於 Git 備份，也不會還原工作。

---

## 文件

第一個變更之後的指南與參考資料都在 [`docs/`](./docs/README.zh-TW.md)，依你想做的事分類：

- **[入門指南](./docs/getting-started.zh-TW.md)** —— 所有安裝方式、Greenfield 與 Brownfield 的 bootstrap，以及自己逐站驅動。
- **[運作原理](./docs/concepts/how-it-works.zh-TW.md)** —— Skills、AI Knowledge 與 CLI 如何分工、誰在強制什麼，以及核心原則。
- **[AI Skills 與工作流程](./docs/concepts/workflow.zh-TW.md)** —— Skill 目錄、品質閘門、相稱流程、具來源的需求前提與 cascade 的暫停點。
- **指南** —— [升級 Prospec](./docs/guides/upgrading.zh-TW.md)、[Backfill](./docs/guides/backfill.zh-TW.md) 與[客製化 Module README](./docs/guides/customizing-module-readmes.zh-TW.md)。
- **[CLI 參考](./docs/reference/cli-reference.zh-TW.md)** —— 命令、產生的專案佈局與架構；設定欄位見[設定參考](./docs/reference/configuration.zh-TW.md)。

## 貢獻

歡迎貢獻 —— 開發環境、測試，以及本 repo 自己使用的 SDD 流程，見 [CONTRIBUTING.md](./CONTRIBUTING.md)。

## 授權

MIT License - 詳見 [LICENSE](./LICENSE)。

## 致謝

本專案最初 fork 自 Ci Yang 的 [ci-yang/prospec](https://github.com/ci-yang/prospec)，現已獨立開發與維護。以下專案也為這個版本提供了設計靈感。

- [OpenSpec](https://github.com/Fission-AI/OpenSpec) — Delta Specs、Fast-Forward、Archive
- [Spec-Kit](https://github.com/github/spec-kit) — Constitution 驗證
- [cc-sdd](https://github.com/gotalab/cc-sdd) — Steering 分析、範本自訂
- [BMAD](https://github.com/bmad-code-org/BMAD-METHOD) — Analyst 角色（prospec-explore）

Prospec 的獨特貢獻：**cli-first SDD、Skills 只留判斷** — CLI 執行所有確定性操作（scaffold、轉換、評分、spec sync），可重現且零 token；Skills 在 AI Agent 中執行判斷面工作。加上 **AI Knowledge 即 Context Engineering** — 為 AI Agent 設計的結構化、版控、漸進式專案記憶系統。

### See Also（延伸閱讀）

`prospec-verify` 與 `prospec-review` 的工程啟發式（failure-recovery triage，以及 security / performance / maintainability lens 判準）改編自 [addyosmani/agent-skills](https://github.com/addyosmani/agent-skills)（MIT）— 已 vendor 進 prospec 自包含的 reference 範本，因此 **prospec 運作不需安裝任何外掛**。若想要更完整的獨立版本，該外掛值得作為選用延伸閱讀：marketplace `addy-agent-skills`、plugin `agent-skills`（可用 `agent-skills:*` 觸發）。致謝詳見 [THIRD-PARTY-NOTICES](./THIRD-PARTY-NOTICES)。

## 連結

- [AI Knowledge 索引](./prospec/index.md)
- [Feature Specs](./prospec/specs/product.md)

---

<div align="center">

[回到頂端](#prospec)

</div>

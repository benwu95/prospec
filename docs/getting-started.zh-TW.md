# 入門指南
[English](./getting-started.md) • [文件](./README.zh-TW.md)

這一頁收錄 [README 快速上手](../README.zh-TW.md#快速上手)沒有涵蓋的內容：所有安裝方式、兩個 bootstrap 命令實際展開的步驟，以及自己逐站驅動。README 的[前置需求](../README.zh-TW.md#前置需求)在這裡同樣適用。

## 1. 安裝

`prospec` CLI 是日常 SDD 開發迴圈不可或缺的**核心確定性執行引擎**。AI Agent 內部的 Skills（例如 `prospec-new-story`、`prospec-plan`、`prospec-verify`、`prospec-archive` 等）在執行時，會在背景自動呼叫 `prospec` 指令來建立骨架、進行狀態轉換、記錄 quality_log、驗證 drift 與同步 Feature Spec。

因此，請確保系統 `PATH` 中可直接執行 `prospec`：

**選項 A：獨立執行檔 (Standalone Binary)（強烈推薦，免安裝 Node.js 執行期環境）**
macOS（Apple Silicon 或 Intel）和 Linux x64 可執行安裝指令碼（自動安裝至 `~/.prospec/bin` 並設定 `PATH`）：
```bash
curl -fsSL https://raw.githubusercontent.com/benwu95/prospec/main/install.sh | bash
```

Windows x64 可執行 PowerShell 安裝指令碼。
```powershell
powershell -c "irm https://raw.githubusercontent.com/benwu95/prospec/main/install.ps1 | iex"
```

兩個安裝指令碼預設安裝最新 release。若要指定版本，請在 macOS/Linux 以參數傳入 tag（不含 `v` 前綴）。透過 PowerShell 的 `iex` 執行時，請改用 `PROSPEC_INSTALL_VERSION` 環境變數。
```bash
curl -fsSL https://raw.githubusercontent.com/benwu95/prospec/main/install.sh | bash -s -- 2.13.0
```
```powershell
$env:PROSPEC_INSTALL_VERSION = "2.13.0"
irm https://raw.githubusercontent.com/benwu95/prospec/main/install.ps1 | iex
```

或者，您也可以手動自 [GitHub Releases](https://github.com/benwu95/prospec/releases) 頁面下載適用您平台的二進位檔，解壓後放置於系統 `PATH` 目錄下：

- **Linux (x64)**: `prospec-linux-x64.tar.gz`
- **macOS (Apple Silicon)**: `prospec-macos-arm64.tar.gz`
- **macOS (Intel)**: `prospec-macos-x64.tar.gz`
- **Windows (x64)**: `prospec-windows-x64.zip`

**選項 B：在專案內固定為開發期依賴 (devDependency)（Node.js 專案）**
從 Git tag 安裝。從原始碼建置會用到 pnpm。請確認 Agent 的 `PATH` 包含專案的 `node_modules/.bin`。
```bash
npm install -D github:benwu95/prospec#2.13.0     # 或：pnpm add -D github:benwu95/prospec#2.13.0
```

**選項 C：使用 npx 執行單次命令（Node.js 環境）**
只執行一次指令。後續 Skill 呼叫仍需在 Agent 的 `PATH` 中找到 `prospec`。
```bash
npx github:benwu95/prospec#2.13.0 --version
```

> [!WARNING]
> 我們**不推薦**使用 `npm install -g` 進行全域安裝，因為非發布版分支 (unpublished fork) 的全域編譯可能會因為您本機的 Node/編譯環境不同而失敗。推薦優先使用**選項 A 獨立執行檔**。

## 2. 建立專案骨架

更新 `PATH` 後，請另開終端機或重新啟動 IDE，在 Agent 的 shell 執行 `prospec --version`。2.13.0 同步的 Skills 需要 CLI 2.13.0 以上。若看到舊版，請用 `command -v prospec`（macOS/Linux）或 `Get-Command prospec`（PowerShell）查出執行檔位置。

在專案中執行 `prospec quickstart`，再到 AI Agent 內執行 `prospec-quickstart`，步驟見 [README 快速上手的第 2 步](../README.zh-TW.md#2-建立專案骨架)。這兩個命令在 Greenfield 與 Brownfield 專案上實際展開的步驟，見下方第 3 步的最後。

`prospec quickstart` 會依序執行 `prospec init` 與 `prospec agent sync`。若已有 `.prospec.yaml`，會略過初始化，仍會同步已設定的 Agent。若要分開執行，先用 `init` 建立專案骨架並選擇 AI Agent，再用 `agent sync` 產生對應的操作指引與 Skills：Claude Code 使用 `CLAUDE.md` 與 `.claude/skills/`；Codex、GitHub Copilot 與 Antigravity 使用 `AGENTS.md` 與 `.agents/skills/`。

## 3. 跑你的第一個變更（在 AI Agent 中）

需求明確時，`prospec-ff` 會整合規劃步驟，可接續執行實作、審查與驗證。遇到需要核准的步驟就會暫停，包括 commit 或封存前的最終簽核。詳見[第一個變更範例](../README.zh-TW.md#3-跑你的第一個變更在-ai-agent-中)與 [cascade 暫停規則](./concepts/workflow.zh-TW.md#cascade-與暫停)。

若要自己逐站執行，請依 [Agent 的呼叫方式](../README.zh-TW.md#skill-呼叫方式)使用下列 Skills。若要在新工作階段接續，先在專案中執行 `prospec status`，照指示呼叫下一個 Skill 或先排除阻礙。

```text
🤖 Run inside your AI Agent chat:
prospec-explore                   # （可選）先釐清需求
prospec-new-story add-my-feature  # 把需求記錄成結構化 story
prospec-plan                      # 設計實作（`quick` scale 的變更會跳過）
prospec-tasks                     # 把計劃拆成有序的任務清單
prospec-implement                 # 逐項實作（先不 commit）
prospec-knowledge-update          # 在 review 前同步受影響模組的 Knowledge（implement 收尾會執行）
prospec-review                    # 對抗式審查 → fix 迴圈
prospec-verify                    # 驗證；達 S/A 後開啟 commit 邊界
prospec-archive                   # 歸檔 + 讓 Feature Specs 正式畢業
prospec-learn                     # （定期）把反覆出現的教訓晉升為團隊規則
```

這就是完整的 SDD 迴圈。由於 `prospec-quickstart` 已經先生成了 AI Knowledge，Agent 一開始就理解你的模組。下方完整的 Greenfield 與 Brownfield 流程會逐步拆解 `prospec quickstart` 自動完成的每個步驟。

<details>
<summary>Greenfield 與 Brownfield 的 bootstrap 差異 —— 兩個指令展開後做了什麼</summary>

### Greenfield（新專案）
`prospec quickstart` → `prospec-quickstart` 就是完整的 bootstrap

```bash
mkdir my-project && cd my-project
git init                               # prospec 需在 git work tree 內執行
prospec quickstart --name my-project   # init + agent sync（互動式選擇 assistant 與語言）
# 接著在你的 AI Agent 中：
prospec-quickstart                     # 在地化 triggers · 重新同步 · 生成 AI Knowledge
```

這兩個指令展開後是：

```bash
# `prospec quickstart` 執行：
prospec init --name my-project   # → 選擇要啟用的 AI Assistant（互動式 checkbox）
                                 # → 選擇文件主要語言（預設英文，或用
                                 #   --language "Traditional Chinese (Taiwan)"）；若非英文，
                                 #   接著選擇 trust zone 語言（預設同值；--trust-zone-language
                                 #   可跳過提示）。[MUST] 路徑式 Language Policy 規則會依
                                 #   兩者寫入 CONSTITUTION.md；程式碼與 git commit message
                                 #   一律維持英文
                                 # → 建立 .prospec.yaml + 目錄結構，並在 .gitignore
                                 #   加入受管區塊（請檢視後一併 commit）
prospec agent sync               # → 各 agent config + Skills（Claude Code → CLAUDE.md +
                                 #   .claude/skills/；Antigravity / Codex / Copilot →
                                 #   AGENTS.md + .agents/skills/）

# `prospec-quickstart` 接著在你的 AI Agent 中：
#   • 使用非英文且缺少觸發詞時，提議 skill_triggers 與 skill_exclusions 的翻譯，
#     儲存核准的項目後重跑 agent sync
#   • prospec knowledge init → prospec-knowledge-generate（生成 AI Knowledge）
```

空專案上，`prospec-knowledge-generate` 會產出一份最小的 Knowledge base，隨著你持續出貨變更逐步補完。接著就照上面步驟 3 跑你的第一個變更。

### Brownfield（既有專案）
同樣兩個指令；`prospec-quickstart` 會把你既有的程式碼讀進 AI Knowledge。raw scan 列出 git index 成員，包含 staged 檔案，並套用敏感檔與設定的排除規則。Knowledge freshness 蓋章與 review／test evidence 記錄前，也要先 stage 要交付的新檔；既有 tracked 檔案的修改直接讀工作樹，無須 stage。尚未使用 git 的專案先執行 `git init`，再用 `git add` 將要掃描的原始碼檔案 stage，之後執行 AI 收尾步驟：

```bash
cd existing-project
prospec quickstart                      # 自動偵測 Tech Stack；執行 init + agent sync
# 接著在你的 AI Agent 中：
prospec-quickstart                     # 在地化 triggers · 重新同步 · knowledge init · prospec-knowledge-generate
```

這兩個指令展開後是：

```bash
# `prospec quickstart` 執行：
prospec init          # → 自動偵測 Tech Stack；選擇 AI Assistant；選擇文件主要語言
                      #   （預設英文；--language 可跳過互動提示）；若非英文，再選擇
                      #   trust zone 語言（--trust-zone-language）；在 .gitignore
                      #   加入受管區塊（請檢視後一併 commit）
prospec agent sync    # → 各 agent config + Skills

# `prospec-quickstart` 接著在你的 AI Agent 中：
prospec knowledge init       # → 更新 raw-scan.md，僅在檔案缺漏時建立模組對照表、索引與慣例文件
prospec-knowledge-generate  # → AI 讀取 raw-scan.md，決定模組切割，
                             #   建立 modules/*/README.md + 填充 prospec/index.md
```

`knowledge init` 會掃描專案結構與套件清單。接著由 `prospec-knowledge-generate` Skill 讀取程式碼並撰寫各模組文件。完成後依步驟 3 執行第一個變更。

`knowledge init` 捕捉的是程式碼*怎麼*組織，但 brownfield 模組通常仍缺少描述它*做什麼*的 Feature Spec。補上這個 WHAT 層缺口是一條獨立的一等流程 —— 見 **[Backfill：把既有程式碼納進信任區](./guides/backfill.zh-TW.md#backfill把既有程式碼納進信任區)**。它不屬於 bootstrap，可在任何時候執行。

</details>

> `prospec quickstart` 與 `prospec-quickstart` 產生的完整目錄樹，見
> [CLI 參考 — 產生的專案佈局](./reference/cli-reference.zh-TW.md#產生的專案佈局)。

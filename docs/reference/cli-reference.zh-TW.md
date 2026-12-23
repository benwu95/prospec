# Prospec CLI 參考
[English](./cli-reference.md) • [文件](../README.zh-TW.md)

> [prospec](../../README.zh-TW.md) 的命令、目錄佈局與架構細節。README 與[文件頁面](../README.zh-TW.md)保留上手與指南，
> 這份文件保留參考表格。

## 目錄

- [產生的專案佈局](#產生的專案佈局)
- [CLI 命令](#cli-命令)
- [設定 (Configuration)](#設定-configuration)
- [架構](#架構)

---

## 產生的專案佈局

```
your-project/
├── .prospec.yaml              # Prospec 配置
├── CLAUDE.md                  # Claude Code 配置（Layer 0，<100 行）
├── AGENTS.md                  # Antigravity / Codex / Copilot 配置（agents.md 標準）
├── {base_dir}/
│   ├── README.md              # 給本專案讀者的 Prospec 簡短說明
│   ├── CONSTITUTION.md        # 專案規則（使用者定義）
│   ├── index.md               # AI 進入點與模組索引（Markdown 表格）
│   ├── specs/
│   │   ├── product.md         # Product Spec（PRD 入口）
│   │   └── features/          # 活的 Feature Spec（累積）
│   └── ai-knowledge/
│       ├── _conventions.md    # 專案慣例
│       ├── _playbook.md       # prospec-learn 晉升的團隊教訓（人工核可）
│       ├── _lessons-ledger.md # 累積的教訓 ledger，Archive 時自動 feed（版控）
│       ├── raw-scan.md        # 自動生成的專案掃描資料
│       ├── module-map.yaml    # 模組依賴關係
│       ├── feature-map.yaml   # Feature→module 索引（選配；archive 時 bootstrap）
│       └── modules/
│           └── {module}/
│               └── README.md  # 模組專屬文件
├── .prospec/                  # 變更管理（不 commit）
│   ├── changes/
│   │   └── {change-name}/
│   │       ├── proposal.md        # User Story + 驗收標準
│   │       ├── plan.md            # 實作計劃
│   │       ├── tasks.md           # 任務拆解（checkbox 格式）
│   │       ├── delta-spec.md      # Patch Spec（ADDED/MODIFIED/REMOVED）
│   │       └── metadata.yaml      # 變更生命週期 metadata
│   └── archive/               # 已歸檔的完成變更
├── .claude/skills/            # Claude Code 的 Skills（每個 skill 一個目錄）
│   ├── prospec-explore/
│   ├── prospec-new-story/
│   ├── prospec-plan/
│   ├── prospec-tasks/
│   ├── prospec-ff/
│   ├── prospec-implement/
│   ├── prospec-review/
│   ├── prospec-verify/
│   ├── prospec-archive/
│   ├── prospec-learn/
│   ├── prospec-knowledge-generate/
│   ├── prospec-knowledge-update/
│   ├── prospec-backfill-spec/
│   ├── prospec-promote-backfill/
│   ├── prospec-quickstart/       # 一次性啟動收尾（部署於磁碟，排除於 entry config）
│   └── prospec-upgrade/          # 版本升級收尾（部署於磁碟，排除於 entry config）
└── .agents/skills/            # 同一組 skills，agents.md 格式（Antigravity / Codex / Copilot）
    └── prospec-*/
```

---

## CLI 命令

除了 `--version`、`--help`、`help`、`print-template` 與 `config`，每個指令都需要 git，且專案目錄（有指定 `--cwd` 時為該目錄）必須位於 git work tree 內；否則會在執行前以結束碼 1 結束並指出補救方式（見[升級指南](../guides/upgrading.zh-TW.md)）。

共用錯誤格式會在 stderr 顯示錯誤代碼、原因與建議處理方式，命令以非零結束碼結束。支援 `--json` 的命令維持原有的 JSON 格式與錯誤處理。設定中有未定義的欄位時，stderr 會顯示警告，使用 `--quiet` 時也一樣，但不會只因這項警告就中止命令；使用 `--json` 時則不另外輸出這些警告文字。哪些欄位會被檢查，以及未知欄位如何處理，見[設定參考](./configuration.zh-TW.md)。

### 基礎設施命令

| 命令 | 說明 |
|------|------|
| `prospec quickstart [options]` | 一鍵啟動：執行 `init` + `agent sync`，並交棒給 Agent 內的 `prospec-quickstart` |
| `prospec upgrade [--cwd <dir>]` | 版本升級後更新 `.prospec.yaml` 版本號、重跑 `agent sync` 並補建缺少的文件範本 |
| `prospec init [options]` | 初始化 Prospec 專案結構（可設定語言與支援的 Agent） |
| `prospec knowledge init [options]` | 靜態掃描專案原始碼，生成 `raw-scan.md` 與模組結構骨架 |
| `prospec knowledge update [options]` | 依 `delta-spec.md` 機械式同步模組邊界與 `index.md` auto 區塊 |
| `prospec knowledge verify <modules>` | 記錄模組的 `last_verified` 時間戳記與 `source_digest`，供判斷知識新鮮度 |
| `prospec agent sync [--cli <name>]` | 同步 Agent 配置與生成 Skills（支援多 Agent 規格） |
| `prospec agent triggers [--write <file>]` | 匯出待在地化的 `skill_triggers` 與 `skill_exclusions` 範本，支援回寫至 `.prospec.yaml` |
| `prospec config example` | 輸出完整且含逐欄註解的 `.prospec.yaml` 參考範例 |
| `prospec print-template <path>` | 輸出內建樣板原始內容（離線、免 Node.js 環境） |

#### 基礎設施命令詳解

- **`prospec quickstart [options]`**
  - **核心用途**：新專案快速引導，串接 `init` 與 `agent sync`。
  - **執行行為**：在 git repository 內執行。新專案先執行 `git init`，產生 Knowledge 前用 `git add` 暫存原始碼檔案。若已有 `.prospec.yaml`，Quickstart 會略過 `init` 並重新執行 `agent sync`。接著依提示在 AI agent 內執行 `prospec-quickstart`，將觸發詞在地化並產生 Knowledge。
  - **選項**：支援與 `init` 相同的 `--name`、`--agents`、`--language`、`--trust-zone-language` 選項。

- **`prospec upgrade [--cwd <dir>]`**
  - **核心用途**：升級 Prospec 版本後進行確定性環境更新與檔案補齊。
  - **執行行為**：
    - `knowledge.base_path` 指向 `{paths.base_dir}/ai-knowledge` 以外的目錄時，在寫入任何檔案前停止並印出遷移步驟：把 Knowledge 檔案移到 `{paths.base_dir}/ai-knowledge`（已存在時合併；兩者是同一目錄或舊路徑已不存在時略過），刪除此欄位，再重新執行 `prospec upgrade`。值恰為 `{paths.base_dir}/ai-knowledge` 時照常升級，並在報告中提示刪除。
    - 在 `.prospec.yaml` 中記錄新版本號（就地合併，保留既有註解與格式）。
    - 重新執行 `agent sync` 確保各 Agent 配置與 Skills 範本對齊最新版。
    - 自動補建缺少的初始文件（以範本渲染，採 skip-if-exists 策略，絕不覆寫或重排既有檔案）。
    - 輸出 migration report（含 docs inventory 清單），後續由 `prospec-upgrade` Skill 接手需人工同意的格式收斂。
    - inventory 中每一行會標示 `[canonical]`（整檔正典文件）或 `[canonical] [preserves-user-content]`（正典格式包覆使用者手寫區塊，例如 `_module-readme-conventions.md` 及其 Project Section Extensions registry）。標為 `[preserves-user-content]` 的文件絕不會被整檔取代：經同意的遷移只更新其生成格式，並逐字保留你註冊的 Section；若是缺少 marker 的舊格式文件，則走「不覆蓋（no-clobber）」的遷移 diff —— 當該 diff 無法保留你的區塊時，會回報遷移受阻並維持文件原狀。

- **`prospec init [options]`**
  - **核心用途**：初始化 Prospec 專案結構。
  - **執行行為**：建立專案骨架與初版 `AGENTS.md`。接著執行 `prospec agent sync`，依選擇的 AI Agent 產生操作指引與 Skills：Claude Code 使用 `CLAUDE.md` 與 `.claude/skills/`；Codex、GitHub Copilot 與 Antigravity 使用 `AGENTS.md` 與 `.agents/skills/`。`prospec quickstart` 會依序執行這兩個命令。`init` 也會維護 `.gitignore` 受管區塊（見 [`.gitignore` 受管區塊](#gitignore-受管區塊)）。
  - **輸出**：預設顯示結果摘要與下一步。`--verbose` 另外列出完成的步驟，以及每個檔案的處理結果：`created` 表示新建，`skipped` 表示保留既有檔案，`merged` 表示已執行內容合併；合併後的內容可能與原本相同。`--quiet` 不輸出 stdout，警告仍顯示在 stderr。這些輸出細節適用於 `init`，其他命令各有自己的詳細輸出內容。
  - **選項**：`--language <lang>`（設定變更文件語言，預設英文）、`--trust-zone-language <lang>`（設定 trust zone 語言並跳過其提問；互動式 init 只在變更文件語言非英文時追問，預設同值；CI 模式未給 flag 維持英文）、`--name <name>`、`--agents <list>`。

- **`prospec knowledge init [--depth <n>] [--dry-run] [--raw-scan-only]`**
  - **核心用途**：靜態掃描專案原始碼，生成專案結構快照與模組骨架。
  - **執行行為**：
    - 產生 `raw-scan.md` 及初版模組骨架（`module-map.yaml`、`prospec/index.md`、`_conventions.md`，僅在缺檔時建立）。
    - 列出 git index 成員：新檔先執行 `git add`。不掃描 index 外的 untracked 與 ignored 檔案；受追蹤的建置／相依套件檔案、點開頭目錄與深層檔案可被列出，仍受敏感檔案與設定的 `exclude` 規則限制。不跟隨 symlink，也不展開 submodule gitlink。
    - `--depth <n>`：Directory Tree depth（預設 `10`），不限制檔案清單或模組偵測。檔案來源 unavailable 時，raw-scan 產生失敗且不寫入輸出。
    - `--raw-scan-only`：僅重新產生 `raw-scan.md`（確定性掃描、不使用 LLM、不更動既有文件），用於程式碼變動後或 `prospec-knowledge-generate` 前刷新結構快照。

- **`prospec knowledge update [--change <name>] [--module <m>...]`**
  - **核心用途**：依變更的 `delta-spec.md` 或指定模組進行機械式知識庫增量同步。
  - **執行行為**：
    - 依據 `module-map.yaml` 重新生成 `prospec/index.md` 的 auto 區塊。
    - 只有 map 未設定的 curated 欄位才從舊 index 補入；明確的空陣列或空字串保持 authoritative，對應 cell 顯示 `—`。
    - 保留 index auto block 外的 authored 內容，缺少 Loading Strategy 時才補建；既有 authored strategy 保持不變。以未翻譯的 `Progressive Knowledge Loading Strategy` h2 標題辨識既有章節（ATX 或 setext，可帶行尾 HTML 註解）；fenced examples 或 HTML 註解內的標題不算既有章節，原始內容仍完整保留。沒有 markers 的既有 index 保留原文並新增受管 auto block；只有 fenced code 之外、獨佔一行的 marker 才界定該 block，行內或範例中引用的 marker 不會吞掉 authored 內容。
    - Module Map 變更保留存活 node 的註解、scalar style（含 folded scalar）、flow/block collection style 與 Prospec schema 已宣告且未修改的值。需寫入時遇到未宣告欄位或型別不符資料，會拒絕寫入並提示 map 路徑與第一個違規欄位路徑，原 map 不變；delta 模式的 `knowledge update` 在寫入任何 README 前就完成此判定；不支援任意 metadata 擴充或舊版寫回新版資料。curated migration 失敗時也會保留既有 index、略過重建並回報警告。no-op 保持原始 bytes。實際寫入允許空白與換行正規化；支援資料內的 anchor owner 變更或移除時，aliases 可物化以保留值。
    - 為全新模組建立 skeleton README；REMOVED 需求只把所屬模組列為 README-pending，不會棄用模組或從 module-map 移除。
    - 骨架 Key Files 使用 git index 成員，套用敏感檔案與設定的排除規則。沒有 index 成員時，先以 `git add` 加入新檔、刪除骨架，再重新執行。列檔失敗時保留空白 Key Files 並回報原因；修正後刪除骨架再重新執行。模組 paths 全被拒收時另發 warning，指向 `unsupported-module-path`。
    - 以 `--change` 執行時，若 `module-map.yaml` 存在卻無法讀取、解析或驗證，或解析到 knowledge root 之外，在分類與任何寫入之前拒收，指名該原因，而不是把每條 REQ 報成「不是模組」。
    - 絕不重寫既有 README 內容（保留手寫知識），並於終端回報待人工撰寫清單（`README content pending`）。

- **`prospec knowledge verify <module>...`**
  - **核心用途**：為指定模組在 `module-map.yaml` 戳上 `last_verified` 時間戳記與 `source_digest`。
  - **準備**：先用 `git add` stage 要交付的新 source 檔；成員依 index、內容讀工作樹，因此既有 tracked 修改與刪除不必 stage。本機 untracked 暫存檔不參與 freshness。
  - **執行行為**：記錄模組知識與原始碼確認一致的時間點，以及確認時原始碼的 digest；`prospec check` 以該 digest 比對目前原始碼判斷 staleness。戳記已晚於 `HEAD` 中的值、且原始碼 digest 未變的模組會略過，輸出為 `skipped`；指名的模組全部略過時不改寫 `module-map.yaml`。任一模組的 digest 無法計算時整體拒寫。

- **`prospec agent sync [--cli <name>]`**
  - **核心用途**：同步各 AI Agent 設定檔並生成對應的 Skills。
  - **執行行為**：
    - Claude Code 寫入 `CLAUDE.md` 與 `.claude/skills/`。
    - Antigravity / Codex / GitHub Copilot 寫入共用的 `AGENTS.md` 與 `.agents/skills/`。
    - 讀取 `.prospec.yaml` 的 `skill_triggers` 注入母語觸發詞。
    - 僅更新 entry config 中的 `prospec:auto` 區塊，完整保留使用者於 `prospec:user` 的自訂內容。
    - 為所有已設定的 agent 維護 `.gitignore` 受管區塊；`--cli` 不會更動 `.gitignore`。

- **`prospec agent triggers [--write <file>]`**
  - **核心用途**：輸出含兩個區塊的待翻譯在地化骨架——`skill_triggers`（觸發詞）與 `skill_exclusions`（說明該 skill「不負責什麼」的短語，會渲染為 description 之後的 `Not for:` 子句）——只列各自仍缺條目的 skill；`--write` 一次驗證後回寫兩張表的缺鍵。
  - **執行行為**：
    - 列出尚未設定母語觸發詞的 Skill 及其英文基準（來自 `SKILL_DEFINITIONS`）。
    - `--write <file>`：僅將缺少的鍵值安全寫回 `.prospec.yaml`（保留註解與順序，寫入前經結構校驗，絕不覆寫既有條目）。

- **`prospec config example`**
  - **核心用途**：輸出完整且含逐欄註解的 `.prospec.yaml` 參考範例（未初始化專案亦可執行）。

- **`prospec print-template <path>`**
  - **核心用途**：輸出內建樣板的原始內容（離線、免 Node.js 環境即可讀取）。

#### Agent 配置佈局與安全機制

`prospec agent sync` 會為每個啟用的 AI Agent 生成專屬的 entry 配置與 Skills：
- **Claude Code** → `CLAUDE.md` + `.claude/skills/`
- **Antigravity / Codex / GitHub Copilot** → `AGENTS.md` + `.agents/skills/`（共用 [agents.md](https://agents.md) 開放標準；多者同時啟用時只寫一次）

工作流程取決於 harness 的 Skills（如 `prospec-review`、`prospec-verify`、`prospec-plan`、`prospec-tasks` 與 `prospec-ff`）會直接載明該 harness 的能力（`can_spawn_subagent` / `can_worktree` / `can_background`），而不是要求 agent 在執行期自行臆測。由於一份 `.agents/skills/` 副本服務多個 agent，它載明的是各 agent 能力的**交集**，絕不承諾其中任一個做不到的事。它們共用的 `delegation-protocol.md` reference 是唯一不分支的例外：在每個 host 上內容相同，因為委派票據、快照與 checkpoint 來自 prospec CLI 與 git，而非 host 能力。

> [!NOTE]
> **編輯安全性**：Entry 配置文件皆包含 `prospec:auto` 與 `prospec:user` 區塊。`agent sync`（以及 `init` 對 `AGENTS.md`）只會更新 `auto` 區塊，並完整保留你在 `user` 區塊手寫的內容；既有的手寫 `CLAUDE.md` / `AGENTS.md` 會在首次 sync 時自動遷入 `user` 區塊，而非被覆蓋。

#### `.gitignore` 受管區塊

`init` 與完整的 `agent sync`（`quickstart`、`upgrade` 也會執行）會在專案 `.gitignore` 中維護一段由 `# prospec:auto-start` 與 `# prospec:auto-end` 界定的區塊，並在輸出中說明這次是新建或更新了該檔：

- ignore prospec 的本機工作檔：`.prospec/*` 與 `prospec-report.json`。
- 重新納入 `prospec-*` skill 目錄、sync 在其中寫入的子目錄，以及這些位置中副檔名與 sync 寫出檔相同的檔案。區塊內容只取決於已設定的 agent 與 sync 寫出的檔案，不讀取你的規則，所以每位成員 sync 寫出的區塊都相同。
- 請將 `prospec-*` 目錄視為由 prospec 管理：區塊的規則適用於其中每個檔案，你自行放入的檔案也可能因此被追蹤或被 ignore。
- 區塊以外的內容原樣保留。區塊第一次寫入時附加在檔尾，之後原地更新，因此你寫在區塊之後的規則優先生效——例如以 `!/.prospec/changes/` 將變更文件納入版控。
- 寫入後，若位於 git repository 內，指令會以 `git check-ignore` 檢查既有的 skill 檔，每條仍 ignore 其中任一檔的規則各印一則警告，指出規則所在檔案、行號與 pattern——例如區塊之前的 `.claude/`：git 不會進入已被排除的目錄，因此區塊無法重新納入其下的 skill。
- 該規則位於專案自己的 `.gitignore` 時，指令另會印出應加到 `.gitignore` **檔尾**的規則，但不會自行寫入。這些規則逐層重新納入被排除的目錄並排除其中其餘內容，再重新納入 skill 檔。它們以 `prospec-*` 指稱 skill 目錄，所以也涵蓋該規則未排除的 `prospec-*` 目錄，其中其他副檔名的檔案可能因此被 ignore。規則位於其他地方——個人排除設定（`.git/info/exclude`、全域排除檔）、上層目錄或巢狀的 `.gitignore`——時，警告只指出該規則，由你自行修改。
- `agent sync --cli <name>` 不會更動 `.gitignore`。

#### 專案掃描支援語言

`prospec knowledge init`（含 `--raw-scan-only`）會將下列語言偵測進 `raw-scan.md`。偵測為 deterministic（不使用 LLM、不連網）且 best-effort，各區塊涵蓋程度不同：

| 語言 | Tech Stack | Dependencies | Entry Points | Config Files |
|------|:---:|:---:|:---:|:---:|
| JavaScript / TypeScript | ✅（含 framework） | ✅ `package.json` | ✅ | ✅ |
| Python | ✅ | ✅ `pyproject.toml` / `requirements.txt` | ✅ | ✅ |
| Go | ✅ | ✅ `go.mod` | ✅ | ✅ |
| Rust | ✅ | ✅ `Cargo.toml` | ✅ | ✅ |
| Java / Kotlin | ✅ Maven / Gradle | ✅ `pom.xml` ¹ | ✅ | ✅ |
| C# | ✅ | ✅ `*.csproj` | ✅ | ✅ |
| Ruby | ✅ | — ² | ✅ | ✅ |
| PHP | ✅ | ✅ `composer.json` | — | ✅ |
| C | ✅ ³ | ✅ `vcpkg.json` / `conanfile.txt` ⁴ | ✅ | ✅ |
| C++ | ✅ ³ | ✅ `vcpkg.json` / `conanfile.txt` ⁴ | ✅ | ✅ |
| Swift | ✅ `Package.swift` | — ⁵ | ✅ | ✅ |

¹ Java 依賴僅讀取 Maven `pom.xml`——Gradle 的 Groovy/Kotlin DSL 不做靜態解析。² Ruby 依賴不解析（`Gemfile` 為 Ruby DSL）。³ C 與 C++ 由原始碼副檔名推斷；可於 `.prospec.yaml` 設 `tech_stack` 覆寫。⁴ C/C++ 依賴僅讀宣告式 manifest——`CMakeLists.txt` 與 `conanfile.py` 為命令式、不解析。⁵ Swift 依賴不解析（`Package.swift` 為命令式 Swift）。未辨識的語言仍會出現在 Directory Tree 與 File Stats 區塊——且因為未列出的副檔名一律算原始碼，其程式碼目錄**不會**出現在 Directories Without Source Files。

**掃描無法判定為程式碼的目錄。** `raw-scan.md` 另有一個 `Directories Without Source Files` 區塊：列出沒有任何檔案算得上原始碼的最上層目錄，含檔案數與副檔名組成——module 偵測器要求檔案**有**副檔名、**且**該副檔名不在非原始碼拒絕清單上，因此只含無副檔名檔案的目錄（一整包腳本的 `bin/`）也會落在這裡。根目錄層級的檔案不屬於任何目錄，永遠不會被列出。它是掃描事實而非偵測判決：curated 的 `module-map.yaml`（偵測一律優先採用）或零結果退回，仍可能讓這類目錄成為 module。該區塊是 `prospec-knowledge-generate` 判斷的依據——某個目錄（一整包 Kubernetes YAML 的 `manifests/`、一整本 LaTeX 的 `chapters/`）究竟是不是這個專案的本體、該不該寫進 `module-map.yaml`。

**表外的語言？** 仍會掃描——Directory Tree 與 File Stats 永遠有值，且 `prospec-knowledge-generate` 會直接讀原始碼。Tech Stack 會落為 `unknown`；可於 `.prospec.yaml` 的 `tech_stack` 權威宣告（free-form——覆蓋自動偵測，並以 `Source: config` 呈現）：

```yaml
tech_stack:
  language: zig
  package_manager: zig build
```

Entry Points、Dependencies、Config Files 沒有逐語言覆寫機制——未加偵測 pattern 前，對未辨識語言維持空白（掃描不會自行捏造）。

### 變更管理命令

#### 生命週期與骨架指令

| 命令 | 說明 |
|------|------|
| `prospec status [--json]` | 唯讀查詢進行中變更的當前階段、建議下一步、阻擋閘門與未解的 `quality_log` WARN；工作區乾淨時回報漂移報告的狀態。每當判斷 knowledge 新鮮度——工作區乾淨時，以及進行中變更等待 review 或 archive 時——計算模組 source digest 時會把 work tree 記錄到專案外的暫存 index 複本，過程中 git 會執行專案設定的 clean filter 與 `hook.<name>` hooks。每行 `reason:` 帶穩定的 `[CODE]`。`--json` 將完整報告輸出至 stdout |
| `prospec change story <name> [options]` | 以 `--related-module <m>...` 或 `--no-related-modules` 建立骨架，或凍結／修訂驗收場景基準（`--freeze-scenarios`、`--amend-scenarios`） |
| `prospec change plan [--change <name>] [--force]` | 建立技術實作計劃骨架（`plan.md` + `delta-spec.md`） |
| `prospec change tasks [--change <name>] [--force]` | 建立任務清單骨架（`tasks.md`） |
| `prospec change auto-draft [options]` | 從漂移 findings（或指定 `--target`）建立修復變更骨架，免去手動轉抄報告 |
| `prospec spec show <feature> [options]` | 唯讀且精確讀取 Feature Spec 的指定 REQ 或 Story 區段 |
| `prospec constitution show --station <s> \| --rule <name>` | 唯讀讀取單一站的 Constitution 切片（依規則的 `stations:` 宣告）或單條規則；無法切片時 fail-open 到全文 |
| `prospec archive --pending --dry-run` | 唯讀預檢所有 verified 變更，列出阻擋原因與已確認證據過期的件數。 |
| `prospec archive <name...> [--dry-run] [--merged <name>=<full-oid>...]` | 封存 verified 變更：搬移目錄、生成摘要並機械式同步 Feature Spec |
| `prospec archive finalize <name> [--bundle <identity>] [--dry-run]` | 歸檔後置完成步驟：複製 final summary 至歷史目錄、對帳 spec 計數，並刷新 product Feature Map |
| `prospec history paths [--json]` | 唯讀回報來源與 canonical history roots |
| `prospec history import --from <project-root> [--dry-run] [--json]` | 複製匯入同專案 legacy 歷史並保留來源 |

#### 狀態、追蹤與驗證輔助指令

| 命令 | 說明 |
|------|------|
| `prospec change scale <scale> [--change <name>]` | 設定複雜度規模（`quick` / `standard` / `full` / `backfill`） |
| `prospec change related-modules [module...] [--no-related-modules] [--change <name>]` | 以已知模組完整取代 `related_modules`，或用 `--no-related-modules` 宣告無關聯模組 |
| `prospec change status <to> [--change <name>]` | 單向推進變更生命週期狀態（拒絕逆向或非法跳躍） |
| `prospec change progress [options]` | 計算任務進度（排除 `[M]` / `[V]`）並支援勾選指定任務 |
| `prospec change direction [options]` | 在驗證前請求方向或記錄明確選擇 |
| `prospec change log [options]` | 在 `metadata.yaml` 追加結構化 `quality_log` 記錄；`--verifier-report <file>` 記錄經 schema 驗證的 plan/tasks verifier 報告（`FLAWS` → `FAIL`） |
| `prospec change delegate [options]` | 在 review／verify 委派代理 spawn 前發票、返回時以 `--receive` 收件，或以 `--spawn-failed` 結束並記 WARN；只偵測與保存，絕不寫入工作樹、index、HEAD 或 refs |
| `prospec review merge --findings <file> [options]` | 將審查 JSON 發現合併進累積 `review.md` 表格（review 委派未結清時拒絕） |
| `prospec verify context --change <name>` | 投影確定性驗證上下文（`verify-context.json`），固定基準、規格、提案、程式碼快照與測試事實 |
| `prospec verify record [options]` | 彙整機器與判斷維度計算評級（S/A/B/C/D），依據上下文與基準核對，達 S 或 A 時推進至 `verified`（verify 委派未結清時拒絕） |
| `prospec learn upsert --lesson <file> [options]` | 冪等寫入經驗帳本，依規則判定是否晉升 Playbook |
| `prospec learn playbook --station <s> [--modules <m,…>] \| --modules <m,…> \| --id <PB-NNN>` | 唯讀的 Playbook 目錄與本站正文；亦支援舊的模組選取及按 id 讀取 |
| `prospec learn yield [options]` | 從已封存審查計算鏡角產出率統計與淘汰建議 |
| `prospec validate <kind> [target] [options]` | 機械式驗證工件結構完整性（不符時 exit 1） |

#### 變更管理命令詳解

##### Escalation 與有界重試

`status --json`、`change log --json`、`review merge --json` 與 `verify record --json` 提供結構化結果。命令處理函式拒絕請求時將錯誤寫至 stderr 並回傳 exit 1。Escalation 錯誤區分已保存與僅觀察到的事件，並回報部分寫入狀態。解析輸出前先檢查 exit code。即使指定 `--json`，參數錯誤、命令執行前的專案設定與 Git work tree 檢查仍可能回傳純文字。

`quality_log` 是 lifetime ledger；所有 reader 都使用同一份 `workflow.max_station_retries`。ordinal ≥ 2 的 pending event 只提供 re-scope、abandon、break-glass，推薦 re-scope。只有明確 composed WARN 中非空的 `Manual override: <reason>` 能授權目前事件與 station 的一次新 attempt；report warning 與 legacy 未綁定 marker 都不構成授權。Accepted replay 不耗用 grant；事件解決時未用 grant 到期，新事件不能沿用。測試 gate 仍然獨立。

Re-scope 是由開發者調整 proposal 或建立新 Story；scenario amendment 仍須通過 reason／digest／lifecycle gate，不倒退 status，也不解鎖 escalation。Abandon 是停止並保留工件與理由；rollback 另由人類決定。

Review 維持 artifact→metadata，verify 維持 metadata→evidence 的寫入順序；receipt 綁定的補件不新增第二筆 accepted verdict，也不再次耗用 grant。Persistent-test refusal 先保存事件、重新檢查，再更新 metrics；事件寫入失敗就保留 metrics。Status 不寫入任何 workflow 狀態，verify／archive 在 PASS 後仍保留 override 理由、事件綁定與使用狀態。

- **`prospec status`**
  - 純草稿另列於選填的 `backfillDrafts`，含 `name` 及 `action: review-backfill-draft`。待審期間不顯示 clean 或 drift，請先人工釐清並確認 slug。
  - **核心用途**：唯讀查詢所有進行中變更的生命週期狀態與自動化路由建議（計算模組 source digest 時會把 work tree 記錄到專案外的暫存 index 複本，過程中 git 會執行專案設定的 clean filter 與 `hook.<name>` hooks）。
  - **重點條列**：
    - 回報各變更的目前階段（node）、建議的下一個站點、阻擋的閘門（blocking gates）與具體理由。
    - 支援不同的 scale 路由（如 `quick` 跳過 plan 直接進入 tasks、`backfill` 路由至 promote 站）。
    - 呈現登記的 `issue` 參照；中繼資料格式錯誤會逐變更回報，絕不中斷整體執行。
    - 於 `warn:` 列出各變更未解的 `quality_log` WARN（每個 skill 最後一筆仍為 WARN 者；plan 簽核記錄不算作最後一筆）——讓各站的 Entry Gate 不必自行翻閱 log 即可浮現先前的警告。
    - 以 `action:` 指出下一站的 canonical Skill 身分——`invoke skill prospec-<name>`，依執行中 host 載入 skill 的方式載入。身分不依賴部署根目錄，因此即使專案未設定 agent，只要路由指出下一站就會印出。
    - 以 `fallback:` 印出解析後的 skill 檔案路徑——host 沒有 skill 機制、或該機制當下不可用時改讀此檔。`next` 為 null 或未設定 agent 時不輸出，且絕不寫死 skills 目錄。`status` 本身不宣稱任何 host 能力：該走哪一條由各 host 在生成的 entry config「Station Transition Protocol」中宣告。
    - 以 `context:` 印出一行固定文字，`next` 不為 null 的路由都有，位置在 `action:` 與 `fallback:` 之後：下一步從 status 輸出與變更的 artifacts 開始，從另一站過來時建議在新的 context 進行。`next` 為 null（human halt 或已到終點的變更）時不輸出；`--json` 沒有對應欄位。
    - 以 `read:` 列出下一站的 reference 地圖——該站會抵達的每個載入點、要讀的部署路徑、用途，以及 `status` 無法判斷的條件提示。依變更已知的 scale 過濾，並以 `fallback:` 同一個已設定 host 解析路徑；`next` 為 null 或未設定 agent 時不輸出，未帶 reference 的站則為空集合。站點指令抵達不代表其 references 已抵達。
    - `--json` 將整份 status 報告（含各變更的 `nextSkill`、`unresolvedWarnings` 與 `nextReferenceMap`）輸出至 stdout，供機器讀取。
    - 無任何進行中變更時，讀取 `prospec-report.json` 並回報其**狀態**：`--auto-draft` 會起草的 finding 數量，或該報告無法解析、或是對著不同的程式碼產生的（以 `change_digest` 比對）。無法信任的報告會如實回報，絕不當成「沒有漂移」。
    - 當站點恢復迴圈（verify below-bar、plan verifier flaws、tasks verifier flaws）達到 `workflow.max_station_retries`（預設 3）時，`status` 會路由至 `next: null` 並帶穩定代碼 `ESCALATE_TO_HUMAN`，印出 HALT 指引與失敗摘要，不再無限循環回原站。
    - 每個 escalation 決策區塊（出現在 `status`、`change log`、`verify record`、`review merge` 與拒絕訊息）在 exits 之後都附上同一組固定的處理規則：把區塊呈現給開發者並停下；observed escalation 與 report warning 不授權任何嘗試；replay 已記錄的事件不消耗 grant；resolve 事件會讓尚未使用的 grant 失效。待處理事件仍有可用的 grant 時，「停下」那一條會換成「該 grant 授權一次新的嘗試」。`--json` 的 decision 以 `handling_rules` 欄位帶出同一組規則。
    - 在尚未 review 的 `implemented` 與 `verified`，`prospec-knowledge-update` 修不了的 knowledge-sync gap——缺少 scope 宣告、非 canonical REQ id、無法解析的 `module-map.yaml`、module-map 未註冊、且沒有 ADDED REQ 以新模組引入的 `related_modules` 名稱——會路由至 `next: null` 並帶穩定代碼 `KNOWLEDGE_INPUT_INVALID`，印出 HALT 與每個 gap 的原因及修復方式，每個代碼一條 reason（各自保留自己的代碼）；stale 模組仍路由至 `prospec-knowledge-update`（`KNOWLEDGE_UNSYNCED`）。
    - **升級後的規劃站**。處理必要的方向決策後，缺少 verifier 結果時，`status` 和 `status --json` 會留在 plan（`PLAN_VERIFIER_PENDING`）或 tasks（`TASKS_VERIFIER_PENDING`）。執行該站的 verifier，再用 `prospec change log --skill prospec-plan --verifier-report <file>` 或 `prospec change log --skill prospec-tasks --verifier-report <file>` 記錄 PASS 或 WARN。quick 略過 plan，backfill 略過兩站。已通過的站別免補報告。Break-Glass 僅授權一次重試，沒有 pending escalation 時仍沿用舊版非結構化 Manual override WARN 的判讀方式。
    - **必修項目**。優先處理 `ESCALATE_TO_HUMAN` 或 `AWAITING_HUMAN_PLAN_SIGNOFF` 等前置關卡。當必修項目決定路由時，`status --json` 會顯示目前站別的 `confirmation`。該站 verifier 的 `change log --json` 也會列出待修狀態，內含 `attemptId`、`mandatory`、`count`、`limit` 和 `halted`。未達上限時依提示回到原站。重新授權方向後須做完整稽核。達上限時，`AWAITING_HUMAN_VERIFIER_DECISION` 會以 `next: null` 暫停驗證，等你決定整批項目的處理方式。實作期間調整範圍時，維持原狀態，依 verifier 的 `change log` 輸出處理。
    - **Plan 方向授權**。standard 與 full 變更優先採用 `PROSPEC_PAUSE_AT`，空值或 `none` 停用例行暫停。若未設定，已驗證的 `ai-proposed` Premise 或 `workflow.pause_at: [plan]` 會觸發暫停。`AWAITING_HUMAN_PLAN_SIGNOFF` 要求在驗證前選定方向。`PLAN_VERIFIER_PENDING` 要求針對目前所選的計畫提交有效報告，並確認必修項目。`change tasks` 與 `change status tasks` 都會檢查相同條件。沒有 plan 的規模略過方向授權。停頓值無效時，`status`（含 `--json`）以 exit 1 結束，錯誤訊息指出來源、無效值與合法站名，且不輸出報告；即使沒有進行中的變更也一樣。非 archived 變更的 `next: null` 必帶 `ESCALATE_TO_HUMAN`、`AWAITING_HUMAN_PLAN_SIGNOFF`、`AWAITING_HUMAN_VERIFIER_DECISION` 或 `KNOWLEDGE_INPUT_INVALID`——請比對 `code`。

- **`prospec change story <name> [options]`**
  - **核心用途**：建立新變更的目錄結構、`proposal.md` 骨架與 `metadata.yaml`（`status: story`），或凍結／受控修訂驗收場景基準。
  - **骨架選項**：
    - `--description <d>`：變更的一行簡短描述。
    - `--related-module <m>...`：宣告完整關聯模組清單（可重複）；只在建立時寫入，之後以 `prospec change related-modules` 修正。
    - `--no-related-modules`：宣告無關聯模組；與 `--related-module` 互斥。建立時必須二擇一，省略 scope 會在寫入前拒收。
    - `--from-backfill-draft` 僅供人工審閱後啟動晉升。原目錄只能有合法且無待釐清標記的 `backfill-draft.md`。至少指定一個 `--related-module`，不可搭配空範圍或 freeze/amend。CLI 依序建立 `story/backfill` metadata 與 proposal，保留原稿。中斷後依 `prospec status` 接續。
    - `--issue <ref>`：登記此變更對應的 Issue / Ticket 追蹤編號。
  - **基準管理模式**（與骨架建立選項互斥）：
    - `--freeze-scenarios`：將 `proposal.md` 中已撰寫的實質驗收場景快照凍結進 `metadata.yaml` 的 `acceptance` 基準（revision 1，origin: `story`）。若含有未修改的 placeholder、缺少 `**Acceptance Scenarios:**` 區段、場景 ID 重複／非法，或與建立專用旗標混用時將拒絕執行。相同標準化內容具備冪等性；內容不同且未走修訂程序時拒絕。
    - `--amend-scenarios`：針對已凍結的變更受控追加新的基準版本。必須同時提供 `--reason "<text>"` 與 `--expected-digest <sha256>`。CLI 會同時稽核前版 digest 與新版身分，但不會主動改寫 `proposal.md`。`origin` 只記錄是否在 `story` 擷取（之後的擷取都記為 `origin: late-capture`）。Verify 依目前修訂的 `captured_status` 判斷，從 `tasks` 起算晚補。在 `plan` 修訂仍可獲得 S。
    - `--reason <text>`：說明場景修訂理由的說明文字（`--amend-scenarios` 時必填）。
    - `--expected-digest <sha256>`：當前基準版本的預期 sha256 digest，防止並行或基於過期狀態的改寫（`--amend-scenarios` 時必填）。
  - **基準閘門與生命週期規則**：
    - 進入 `plan` 階段（或 `scale: quick` 進入 `tasks`）前必須先凍結驗收基準（`--freeze-scenarios`）。未凍結的變更會被拒絕並提示補救方式。
    - **Legacy 相容限制**：歷史既有變更（`metadata.yaml` 中無 `acceptance` 欄位）允許繼續推進，並明確揭露限制（`baseline unavailable`），但不會隱式捕捉基準。缺少原始基準將使驗證評級 S 不可達（S 資格受阻；符合 WARN 預算時仍可獲評 A）。
    - **終端拒絕（Terminal Refusal）**：處於 `status: verified` 或 `status: archived` 的變更一律拒絕任何基準凍結或修訂操作，且不倒退生命週期狀態（新的需求變更必須另開新 change）。
    - **可追溯性與權限隔離（Traceability vs. Permission Isolation）**：基準版本與摘要比對旨在為 SDD 各站點提供確定性的證據可追溯性與稽核軌跡，並不提供沙盒或作業系統檔案權限隔離。

- **`prospec change plan [--change <name>] [--force]`**
  - **核心用途**：建立 `plan.md` 與 `delta-spec.md` 骨架，並將狀態推進至 `plan`。
  - **防護規則**：若檔案已存在則拒絕覆寫（除非加上 `--force`）；禁止不允許 plan 的 scale（例如 `quick` 需改跑 `change tasks`，`backfill` 需使用 `prospec-promote-backfill`）；未凍結驗收場景基準（`prospec change story <name> --freeze-scenarios`）時拒絕推進，除非變更為 legacy（無 `acceptance` 鍵）。

- **`prospec change tasks [--change <name>] [--force]`**
  - **核心用途**：建立 `tasks.md` 骨架，並將狀態推進至 `tasks`。
  - **重點條列**：`quick` 規模可直接從 `proposal.md` 拆解（`story → tasks`）；已存在檔案時拒絕覆寫（除非加上 `--force`）；`backfill` 禁止執行。

- **`prospec spec show <feature> [--req <ids>] [--story <ids>]`**
  - **核心用途**：唯讀且精確地讀取 Feature Spec 的指定需求區段（支援 Token 窄讀）。
  - **重點條列**：
    - `--req <ids>`：僅輸出指定的需求區段（支援逗號分隔或重複指定）。
    - `--story <ids>`：輸出指定 User Story 的完整區塊。
    - 未指定選擇器時輸出整份 Feature Spec；查詢不存在的 REQ 時會報錯退出（exit 1），避免誤判為未定義。
    - 供 Agent 於 verify 與 archive 階段針對性載入，避免一次載入數萬 Token 的無關規格。

- **`prospec constitution show --station <s> | --rule <name>`**
  - **核心用途**：唯讀讀取單一站 Startup Loading 所需的 Constitution 切片（new-story、plan、tasks、review 執行此指令），或依名稱讀取單條規則。
  - **重點條列**：
    - 切片保留 `## Principles` 以外所有段落的逐字內容；段落內則保留 `**Verify**:` 行宣告 `stations: all`、列出本站、或未宣告的規則，只濾掉明確宣告其他站的規則。站名採 `SDD_STATIONS` 詞彙；`--station` 與規則 `stations:` 子句的 token 走同一套解析（`new-story` 解析為 `story`），宣告中的未知 token 原樣保留，交由 `constitution-severity` 報 WARN。
    - **Fail-open**：找不到 `## Principles`、沒有任何 `stations:` 宣告、或本站零命中時，stdout 逐位元組等於全文，stderr 印一行說明原因的 `WARN`，exit 0——輸出永不為空。與每個 formatter 相同，CR 與其他控制字元會被剝除，因此 CRLF 檔不會位元組相等。
    - stdout 不額外附加任何內容（不補結尾換行）；stderr 說明切片保留了幾條未宣告規則，最後一行為 `tokens: slice <n> / full <m> (estimateTokens)`（fail-open 時為 `tokens: full <m>`）。未知站名或規則名 exit 1 並列出可用名稱。
    - 以該 `tokens:` 行量測本 repository（2026-09-27）：Constitution 全文 3,949 tokens；story／plan／tasks／review 切片分別為 1,797／1,627／1,649／1,627。

- **`prospec archive --pending --dry-run`**
  - `verify record` 評級達 S 或 A 時會提醒預檢。`status --json` 提供 `verifiedCount`，各 verified 變更的 `archiveWaitDays` 從最近一次 S/A 起按 UTC 日曆日計算。缺少紀錄、日期無效或在未來時為 `null`。
  - 此組合只讀取本機 verified 候選，不接受名稱、`--merged`、`--allow-incomplete` 或 `finalize`。沒有候選時回報 0。受阻時以 1 結束。每件只計一次確定的 review、test 或 delta 基準差異。缺漏、無法判定或測試失敗本身不計為過期。
  - 歸檔時，`metadata.yaml`、`proposal.md`、`delta-spec.md` 和 `tasks.md` 只要存在，就必須是可讀的一般檔案。各 scale 仍可省略原本允許缺少的檔案。這四個路徑的 symlink 一律要換成一般檔案才能重試。若無法從 metadata 確認 `verified` 狀態，pending 清單會排除該 change，可指定名稱執行 dry-run 查看原因。附件的 symlink 仍原樣複製。
  - quick 的 proposal 請在 `## Spec Impact` 下每行寫一筆宣告，例如 `- MODIFIED REQ-CLI-001` 或 `- REQ-CLI-002 + ADDED`。CLI 從行首辨識兩種順序。自由敘述與語意重疊須另行審閱。
  - 先處理 delta 或 quick Spec Impact 重複宣告的 REQ。初篩沿用一般判定。合併後若顯示證據過期，仍可按下方說明具名預覽。CLI 預檢具名集合，寫入前逐件重查。前件寫入可能使後件的證據失效。保留輸出，依 change、Feature 和 REQ 審閱。
  - 重試前先檢查 history 與共用同步結果。只重試確認安全且尚未發布的項目。已發布者從原 bundle 接續，完成摘要與語意審查後逐件執行 `prospec archive finalize <name> --bundle <identity>`。進度不明時先停下核對。

- **`prospec archive <name...> [--dry-run] [--merged <name>=<full-oid>...]`**
  - **核心用途**：封存 `verified` 的變更。舊版記錄可以用 `--allow-incomplete` 略過 `metadata-completeness` 這一項檢查。若有待處理的 escalation，或最新評級為 B、C、D，仍無法封存。
  - Git merge 後立即或延後歸檔時，可為每件指定一次 `--merged <name>=<full-oid>`。請填入該變更實際 merge commit 的完整物件 ID。格式錯誤、名稱重複、名稱未列入本次歸檔或與 `--pending`、`finalize` 混用時，CLI 會在寫入前拒絕。
  - 例如，先執行 `prospec archive a b --dry-run --merged a=<oid-a> --merged b=<oid-b>`，檢查每件的目標、範圍、review 和測試的判定、原因與下一步。確認後沿用相同對應執行 `prospec archive a b --merged a=<oid-a> --merged b=<oid-b>`。未指定對應的變更沿用一般判定。Knowledge、delta-spec、最新評級與衝突檢查仍須通過。
  - **執行行為**：
    - 將完整 bundle 複製、驗證並發布至 main worktree 對應專案的 `.prospec/archive/{date}-{name}/`，再清理來源；產生 `summary.md` 骨架並設定 `status: archived`。使用回傳的 `archivePath` 與 `archiveIdentity`，勿自行推導日期或 cwd 路徑。Spec／Knowledge 寫入仍位於執行的來源專案。
    - 執行 Feature Spec 機械式同步：將 delta-spec 中的 `**Spec:**` 區塊合併進正式規格，並在 stderr 輸出兩份工作清單（保留原規格 body 的 REQ 清單，以及被取代且漏掉既有 `WHEN/THEN` 條點的清單）。
    - 若 REQ 被拒收，或替換漏掉未宣告移除的行為，preflight 會在 bundle transfer 前拒絕整個 change。底層 sync helper 會保留整個受影響 feature，包含具有合法 sibling routes 的新 feature；helper 層的其他 features 仍各自獨立。Dry-run 採相同拒收邊界。
    - 缺少 `feature-map.yaml` 時，從母檔及其 registered readable slices 的已知 module prefixes 建立索引。缺失或不安全的 slices 維持 reader fallback。既有 map 的 curated modules、prefixes 與 comments 均保持位元組不變。
    - 同步 `product.md` 的 `## Feature Map` 區段（若遇近似標題、未閉合 code fence 或缺目錄則安全拒絕並提供修復指南；缺檔時自動 bootstrap）。
    - `--dry-run`：完整列出預定進行的所有 mutation 而不寫入磁碟；目標未達 verified 狀態時回報 refused（exit 1）。

- **`prospec archive finalize <name> [--bundle <identity>] [--dry-run]`**
  - **核心用途**：歸檔後置完成步驟（在人工收斂 `summary.md` 與規格文案後執行）。
  - **重點條列**：
    - 將最終版 `summary.md` 複製至 `specs/_archived-history/` 作為入版控的稽核軌跡。
    - 依完整的最終 spec body（包含 registered slices）重算 frontmatter `story_count` 與 `req_count`。只有明確標示 `status: deprecated` 的 feature 可將原本的正數計數重算為零；active、缺少或未知 status 的正數變零仍拒收，原檔保持不變。
    - semantic graduation 後刷新 product `## Feature Map`，只列 active features；保留該區塊外的 authored content，僅更新 `last_updated`。缺少 product 時依既有格式建立骨架。
    - reconciliation refusal 與 product-sync decline 會在 stderr 呈現，`--quiet` 下仍可見，不改變 exit status。decline 讓 product 保持原狀；依原因修正後重跑 finalize，再確認最終 map。`--dry-run` 以相同判斷預覽，且不寫入。
    - 在原來源專案執行，將回傳的 `archiveIdentity` 傳入 `--bundle`；已知 foreign origin、ambiguous 裸名稱或 incomplete publication 都會拒絕。應在移除來源 worktree 前完成 finalize。若 `summary.md` 仍為未編輯的 scaffold 樣板則拒絕執行。

- **`prospec history paths [--json]`**
  - **核心用途**：唯讀回報來源與 canonical history roots。JSON 為 `{paths, diagnostics}`，包含 `paths.archiveRoot`、`paths.abandonedRoot`、`paths.operationsRoot` 與 `projectPrefix`。Linked worktree 使用 main worktree 的相同專案相對位置；active changes、設定、specs 與 Knowledge 留在來源。Main 專案不存在、bare repo 或不安全 topology 均拒絕，不會退回本地儲存。

- **`prospec history import --from <project-root> [--dry-run] [--json]`**
  - **核心用途**：匯入同一 Git common-dir、相同 `projectPrefix`、已註冊 worktree 的 legacy 本地歷史。先用 `--dry-run` 檢查；正式執行只複製、保留來源與原始 identity／metadata／retry digest。相同完整副本去重，衝突或 incomplete 資料拒絕；新版 marked bundle 不支援 noncanonical relocation。JSON 提供各 entry outcome，部分失敗以非零退出。
  - **保存邊界**：不還原工作、不自動搶占 writer claim。失敗時檢查回報的 source、staging、final 與 operation 路徑；儲存於 main worktree 不等於 main repository 或 Git objects 的備份。

- **`prospec change scale <quick|standard|full|backfill> [--change <name>]`**
  - **核心用途**：寫入已選定的複雜度 scale，就地更新 `metadata.yaml` 並保留原有註解。Draft-First 自主選擇，interactive 模式由人類決定，`prospec change auto-draft` 依觸發的 check 指派；此命令寫入明確提供的 scale。
  - 離開 `story` 後，變更 scale 必須保留必要的規劃站。`standard` 與 `full` 的規劃站相同，可以互換。若要切換到 `quick` 或 `backfill`，或從這兩種 scale 改成其他規模，請另開 story。如果變更目錄已有新 scale 禁止的檔案，CLI 也會拒絕切換。

- **`prospec change related-modules [module...] [--no-related-modules] [--change <name>]`**
  - **核心用途**：以給定清單取代既有變更 `metadata.yaml` 的 `related_modules`——`prospec change story` 建立變更之後，這是它唯一的寫入者。
  - **執行行為**：每個名稱都必須是已註冊模組（`module-map.yaml` 的條目；沒有 map 時為 `modules/<name>/` 目錄），不分大小寫比對，並以模組自己的拼法寫入；module-map 無法讀取、解析或驗證，或解析到 knowledge root 之外時，以該原因拒收。這是完整取代：可移除已註冊項目，以 `--no-related-modules` 明確寫入 `[]`。省略清單與 empty flag，或同時提供兩者，都會拒收。Legacy 缺席 scope 即使改為 `[]` 也會實際寫入；已宣告的相同清單重跑則保持位元組不變。拒收不改動檔案；保留 lifecycle 與無關欄位，不新增 reason、history 或 `quality_log`。依實際 committed range 與 uncommitted diff 對帳 proposal；承諾不變的歸屬更正屬於 bookkeeping，需求縮減仍須遵循人類 re-scope 與 scenario amendment 規則。宣告不證明完整性，也不覆蓋獨立 REQ 分類與 affected-module unions。

- **`prospec change status <to> [--change <name>]`**
  - 每次只能前進到適用的下一站。若有待處理的 escalation，須先解決才能前進。離開 `plan` 或 `tasks` 須取得該站 verifier 的 PASS 或 WARN，且沒有待確認的必修項目。進入 `implemented` 須有 `tasks.md`，backfill 則須通過晉升 scaffold 檢查，且須確認 trust zone 沒有未提交的變更。
  - 重複指定目前可設定的狀態不會改動檔案。逆向請求會提示下一個合法目標，或告知已無可用目標。若向前跳過必要站別，CLI 會提示執行 `prospec status`。`verified`、`archived`、`abandoned` 分別只能透過 `prospec verify record`、`prospec archive`、`prospec change abandon` 設定。
  - **`implemented` 的測試閘門**：除了所有 code task 已勾選，變更還需要一筆 fresh green `test_attempt`——最新 attempt 以 exit 0 通過、與其 `test_provenance` 連結、且對應目前 snapshot。缺失、過期（stale）、執行中或失敗的證據會被拒絕（exit 1）並印出補救指令 `prospec check --record-tests --change <name>`，metadata 不變。兩種明確豁免會以 `tests: not-adjudicated` WARN 放行（producer `prospec-test-gate`，依入口與原因去重，與 status 同一次 metadata 寫入）：無可解析的測試命令，或已證明的 backfill（存在 `backfill-draft.md`）。已知的非零失敗絕不豁免；單靠 `scale: backfill` 不會帶來任何放寬。

- **`prospec change abandon <name> --reason <text> [--overturned <field>]`**
  - **核心用途**：先保存 Prospec 專案根目錄內的 staged／unstaged binary patches 與改動工作檔 bytes，再結束這次嘗試；不包含 monorepo 其他專案。原 artifacts、preservation 與理由發布至 main worktree 對應專案首個可用的 `.prospec/abandoned/YYYY-MM-DD-name/`，使用 CLI 回傳的 `archiveDir`；同日重複依序使用 `-2`、`-3` 等後綴；incomplete attempt 仍阻擋重試，配置競態會拒絕且不覆寫。完整發布並驗證後才清理來源；部分失敗列出 source／staging／final／operation 路徑，供人工核對，不自動 unlock 或 restore。
  - **成功輸出**：一般輸出呈現保存數；JSON 新增 `preservedFileCount`，計算 captured manifest entries（含刪除／symlink，排除 gitlink pins），不是目前 dirty files 數量，零也不代表工作樹乾淨。Quiet 維持無輸出。工作樹未還原：檢查 preservation 資料，由人類決定保留工作或使用版本控制還原。輸出本身會說明還原需要開發者明確授權，已給過的決定沿用；單獨反套 unstaged patch 不等於完整 rollback。
  - **失敗輸出與 help**：放棄未完成時先印出階段與路徑，再說明不會自動 unlock，重試前要先檢視回報的路徑。`prospec change abandon --help` 說明指令的執行順序：保存工作、stage metadata、驗證並發布、清理來源。
  - **極限**：不支援的 Git 輸入會拒絕；不還原工作樹、不寫入 tracker。同 issue 新 Story 會列出前次理由，所有 scale 都須填寫 Premise `retry_difference`。
  - **Submodule**：專案內乾淨的 submodule 會記錄在 `preservation/gitlinks.json`——路徑，以及 HEAD 記錄、index 記錄與 submodule 實際 checkout 的 commit（不存在或未初始化時為 null）——不會當成保存的檔案；submodule 內有未 commit、未追蹤、skip-worktree、assume-unchanged 或 unmerged 的工作，或 submodule 目錄非空卻沒有 `.git` 時會拒絕。還原記錄的 pin 需要該 commit 仍然存在：`git submodule deinit` 會保留 module 的 repository，但只存在於 detached HEAD 上的 commit，在 HEAD 移走、garbage collection 清掉之後就會遺失。

- **`prospec change direction [--change <name>]`**
  - 用 `--request "<scope>"` 在驗證前記錄承諾、假設與問題。有兩種以上具體作法時，先列出比較表、排除理由與決策摘要，再請開發者明確選擇。只有一種作法時提供簡短摘要。接續時沿用待答的請求，並再次呈現相同內容。
  - 用 `--select <option> --request-id <id> --note "<reply>"` 回覆目前請求。可選有效候選方案、已定義的 hybrid，沒有正式候選方案的 `standard` 則選 `plan`。若比較過多種作法，請在請求或回覆中指明實際選擇。資料追加至 `metadata.yaml` 的 `plan_directions`，`quality_log` 與 `decision.json` 保持原樣。
  - 遇到重大變更時，在 `--request` 加上 `--new-decision`。說明影響，只詢問新增問題。每次重新授權都須完整稽核，即使選回原方案也一樣。

- **`prospec change log --skill <station> (--result <PASS|WARN|FAIL> | --verifier-report <file> | --signoff <option>) [options]`**
  - **核心用途**：在 `metadata.yaml` 追加一筆結構化的 `quality_log` 記錄。`--skill prospec-verify` 不能搭配 `--grade`。只有 `prospec verify record` 能記錄正式驗證評級。
  - **選項**：支援 `--warning <w>`、`--grade <g>`、`--dimension n=r`、`--criticals-found <n>` 等參數，欄位順序固定；自由文字由 yaml 函式庫以 YAML 資料序列化（僅在 YAML 語法需要時加引號），metacharacter 不會破壞檔案；此命令寫的是 YAML 而非 Markdown 表格，不做表格跳脫。針對 `prospec-review`，`--criticals-found`、`--criticals-fixed` 與 `--majors` 旗標僅作為期望值稽核輸入而非直寫：與 `review merge` 所記錄的 CLI 真值不符時會追加 `log_mismatch` 警告並將結果至少提升為 `WARN`（不覆寫已記錄之真值），且追加的關輪記錄本身不帶計數欄位。
  - **`--verifier-report <file>`** 接受 JSON 報告，包含 `PASS`、`WARN` 或 `FLAWS` 的 verdict、evidence 和選填的 warnings。CLI 在寫入前拒絕無效報告。此選項是單一判定來源，與 `--result` 及組合式欄位互斥。`FLAWS` 記為 `result: FAIL`，後續依既有重試與 escalation 規則處理。附理由的 Break-Glass 授權只允許針對待處理事件重試一次，原判定仍然有效。
    - plan 與 tasks 完整稽核時省略 `kind`，提供該站的全部 dimensions，每一維包含 result 與 rationale。每則 rationale 與 warning 皆須為單行且符合長度上限。
    - 在 `mandatory` 中用非空白且不重複的字串列出必修項目。無待修項目時可省略或填 `[]`。`PASS` 不得帶有待修項目。若 plan 已取得方向授權，兩類報告皆須提供 `direction`，內含 `request_id`、`selected_option`、`plan_sha256`、`delta_sha256` 與 `mandatory`（無待修項目時填 `[]`）。此時只在 `direction` 內列出必修項目。
    - 確認修正時，將 `dimensions` 換成 `kind: "confirmation"`、`base_attempt_id`、`diff_check` 和至少一筆 `{item, fixed}` 的 `fixes` 陣列。基準採同站上一份已受理報告的 `attempt_id`，完整稽核和確認報告皆適用。上一份報告的每個必修項目須對應一筆修正結果，不得多列。任一筆為 `fixed: false` 就須判為 `FLAWS`。遇到 `FLAWS` 或遺失前一版內容時，須重新完整稽核。
    - 確認 tasks 時另填 `tasks_sha256`。確認 plan 時另填 `plan_sha256`、`delta_sha256` 與 `spec_check`，並保持原有授權方向與候選方案（若適用）。請計算目前 UTF-8 檔案的 SHA-256，以小寫十六進位表示。
    - 遇到 verifier 裁決停點，須等開發者明確決定整批項目的處理方式後才能再次送驗。下一次使用 `--verifier-report` 時，須加上 `--resolve-attempt <id> --resolution "<reason>"`，改做完整稽核也適用。請提供 `confirmation.attemptId` 和非空白的理由。CLI 拒絕過期、不成對或未達停點的裁決參數，將受理的 `verifier_resolution` 和新判定寫入同一筆 `quality_log`。若再次確認時仍有新必修項目，須重新裁決。
    - `quality_log` 記錄 `verifier_verdict` 與 `verifier_kind`（`full` 或 `confirmation`）。未標種類的舊 plan 報告只在統計時計入完整稽核，保留既有簽核規則。plan 報告以 `audited_plan_digest` 綁定 `plan.md` 與 `delta-spec.md`，有受驗候選方案時另記為 `audited_option`。重送已受理的報告會回傳原收據與目前確認狀態，不增加輪次或授權。
  - **`--signoff <option>`** 僅在明確指示下以 `--skill prospec-plan` 簽核受驗版本，不能替代必要的 `change direction` 選擇。在 story 階段提交 plan 報告或版本簽核都會被拒絕。簽核 `plan` 時不讀取候選檔。尚無方向紀錄時，現行版本的有效舊簽核仍可沿用。實作期間若有範圍變更，請簽核重新驗證的實選方案。CLI 會檢查最近的成功報告、目前的 plan 與 delta，以及適用的候選集與受驗選項。候選簽核會先更新 decision.json 中的 `graded_by`，再將 `signoff_option`、`signoff_plan_digest` 與選填的 `--warning` 備註追加至 `quality_log`。若發生衝突，可能已發布 decision 但尚未記錄簽核。
  - **發布失敗**：`METADATA_WRITE_FAILED` 與 `SIGNOFF_WRITE_FAILED` 以非零碼結束。Text 與 JSON 揭露相同的實際進度：`error.publication.metadata: { metadataPath, claimPath, metadata_published }` 與 `error.publication.signoff: { metadataPath, decisionPath?, decision_published, metadata_recorded }`（適用時才出現各項）。Metadata rename 成功後若 claim cleanup 失敗，仍回報 `metadata_published: true`，簽核亦為 `metadata_recorded: true`。已發布的 decision 保留，不執行 rollback 或自動重試；先檢查 `prospec status` 與目前輸入再重試。Abandon error 的 private-staging metadata 已發布不代表 terminal bundle 已發布；須保留外層 operation 的 paths 與 phase 判讀。
  - **共用 metadata 發布**：參與協定的 metadata Document writers 使用 target-adjacent exclusive claim。Claim 忙碌時立即拒絕並列出路徑，只有持有者才釋放自己的 claim。當機後須先確認 writer 已結束，再人工處理遺留 claim；不自動 unlock。方向寫入、plan 和 tasks 報告與版本簽核另在 metadata claim 內重查輸入；共用 claim 不替其他 writers 增加 revision checks，也不構成跨檔 transaction。
  - **Metadata 保留**：可擴充 metadata objects 保留 unknown values，涵蓋 escalation variants、accepted receipts 與 abandonment 子記錄。Modeled object 層的 own `__proto__` 會拒收；opaque unknown values 與 raw `test_policy` 不做遞迴檢查並保留原值。Retry links 維持封閉，fresh-evidence policy 驗證保持 strict。Append 不動其他 entries；same-round counts 保留 unknown nodes／comments 並清除省略的 modeled fields；若保留的 alias 指向將被取代的 node，則拒收 metadata update，所有取代 owned subtree 的 writer 皆適用。freeze／amend 保留 baseline／history extras。新的 provenance、完整 test-attempt snapshot 或 terminal abandonment 會取代其 owned subtree，包含舊 extras。Document writer 保留未觸及註解；object writer 保留值，不保留 YAML 排版或註解。
  - **閘門範圍**：此閘門是 **per-change**——sibling change 的過期證據不會擋住這一個。（以 `[CODE]` 標示 CLI 自有判定的是 `prospec status` 的路由理由行。）

- **`prospec change progress [--complete <task>] [--change <name>]`**
  - **核心用途**：計算與更新 `tasks.md` 的任務進度。
  - **重點條列**：
    - 回報任務進度比例（X/Y，自動排除 `[M]` 手動與 `[V]` 驗證任務）及下一項待辦任務。
    - `--complete <task>`：精確勾選指定的一項任務 checkbox。

- **`prospec change delegate (--station <review|verify> --role <role> --round <n> | --receive <stem> | --spawn-failed <stem> --reason <text> [--accept-current-tree]) [--change <name>]`**
  - **核心用途**：記錄每一次 review／verify 委派，在收件時偵測受保護的 repository 差異，並保留 checkpoint 副本供人類復原。在每個 host 上行為一致，絕不寫入工作樹、index、HEAD 或 refs；每種模式的 git 讀取都停用 optional locks，所以唯讀的 `.git` 就足夠。
  - **發票**：正規化 `--role`（轉小寫；其他字元變成 `-`），記錄 spawn 前的 repository 狀態——內容 digest、HEAD（含進行中的操作）、index（不含 stat 資料）、remote-tracking 與 prefetch 以外的本地 refs、以及每一筆 stash——在 `.prospec/changes/<name>/.delegated/<stem>.checkpoint/` 寫下 checkpoint（每個未 commit 與未追蹤、非 ignored 檔案的位元組副本、刪除路徑清單與 index 原始位元組，每份副本的 sha256 記在票據裡），建立快照（暫存目錄下的 shared clone，停用 hooks 與 push），並印出 stem（`<station>-<role>-<round>-<attempt>`）、絕對 payload 路徑與絕對快照路徑。當本 change 任一最新的 open 或 refused attempt 不再符合其 baseline policy、repository 為 shallow、index 正連結到 split index、有 tracked 檔被標記 assume-unchanged、尚無 index、有已刪除路徑位於被替換的目錄之下（請先 commit 或撤銷該替換）、或快照無法重現工作樹或無法讀回時拒絕——每一種都指名原因。
  - **收件**：只收最新的 open attempt；已證明的受保護差異即判為 mutated 拒收——即使沒有 payload——逐一列出面向在 spawn 前與目前的值及 checkpoint 路徑，並且流程停下：orchestrator 只在人同意後以 git 與 checkpoint 檔案復原。必要 facts 讀不到且沒有已證明的受保護差異、或 payload 尚未寫入或尚非完整 JSON 時，票據維持 open；schema 失敗或 payload 早於票據則拒收（exit 1）。被拒收的票據保留其快照與 checkpoint。
  - **`--spawn-failed`**：結束 open 或 refused 的票據——先追加一筆 `prospec-delegation` WARN——且受保護狀態不同或必要 facts 不可讀時拒絕；`--accept-current-tree` 只在人類明確指示時使用，會連同每個 refused 的 sibling 與每個帶著讀不到面向返回的 sibling 一併結束，保留各自的 checkpoint 並印出路徑；另有委派代理可能仍在執行時拒絕。
  - **版本化 policy**：新票據為 V2，擷取 worktree topology 並保留有界的 issue／receive／failure observations，包含允許的 ref OID 差異與 stash prefix；pending／refused evidence 也必須成功寫入。保護 before／after HEAD 與 topology 所指目前 branches 的聯集；content、HEAD、index 與非 branch refs（包含 tags）持續受保護。其他 local branches 不受保護，與 sibling 活動及 baseline 是否存在無關：新增、移動、rename 與刪除使用 `non-current-branch`，記錄確切 ref 名稱及 old/new OIDs；before／after HEAD 與 topology 必須可讀。未使用的 backup branches 也不在 V2 保護範圍內。Stash 追加必須有有效 sibling，且完整 baseline 序列仍是 suffix，保留順序與重複 OID；single-worktree stash 差異仍受保護。已證明的受保護差異優先於 topology 不可讀；缺少必要 topology 時拒絕發票或維持收件 pending，即使 raw diff 為零。普通 failure 拒絕只寫 evidence，不寫 WARN、不 cleanup。V1 保留五 facets 精確比較與原格式；直接修訂 V2，不新增票據版本。切換 CLI 版本前，先依既有授權生命週期結束所有未完成 attempts，再統一 CLI 版本並重新發票。歷史 `baseline-sibling` 與 `new-sibling` reasons 保持可讀；舊 CLI 可能拒絕 `non-current-branch`。不自動 acceptance、解鎖、遷移票據或重寫／重判歷史 receipt。CLI 無法辨識兩種 V2 發行版本；未結束 attempts 的下次 assessment 會使用修訂後 policy。Endpoint facts 不識別操作者；topology 前後擷取最多重試一次，並非 atomic snapshot。
  - **Sink**：`review merge` 與 `verify record` 在任何其他拒收之前結清本站票據——任一最新 attempt 為 open 或 refused 時不寫入任何東西——之後把每個 live attempt 標記為 consumed；一般輸出必定帶一行 delegation 揭露。
  - **極限**：它偵測並保存，不防止任何事，也不還原任何事；它防範的是意外或行為出錯的委派代理，而非惡意代理。它看不到 ignored 檔案（被 ignore 的 `prospec-report.json` 也在內）；`.prospec/` 內的工件，包括票據與 checkpoint（委派代理若竄改自己的票據或其他 CLI 紀錄，可使收件通過）；repository 的 `.git/config`、hooks 與 `info/exclude`（委派代理在那裡設定的 hook 或命令，如 `core.fsmonitor` 或 reference-transaction hook，會在 CLI 自己收件時的 git 呼叫與之後每一次 git 呼叫中執行）；沒有任何面向讀取的 `.git` metadata（`.git/shallow`、`info/grafts`、`info/attributes`）；比委派代理存活更久的程序（`--spawn-failed` 或被新 attempt 取代後仍在跑的代理，或它啟動的背景程序），可能在收件後改動工作樹；委派代理在返回前自行復原的改動；專案以外的內容；以及推送到任何遠端（remote-tracking refs 不是面向）——但 `git fetch` 自動跟隨的 tags 會改變 refs 面向。同一 repository 中同時進行的多個 change 的委派彼此不隔離。
  - **Submodule**：含 git submodule 的 repository 不會發票，因為 snapshot 不會 checkout submodule 的檔案：review 與 verify 改在 session 內評定，verify 最高只能拿到 A。

- **`prospec review merge --findings <file> [--focus <file>] [--round <n>] [--max-fix-induced-ratio <r>] [--max-rounds <n>] [--max-flips <n>] [--lenses <list>] [--json] [--change <name>]`**
  - **核心用途**：將單輪審查的 JSON 發現合併至累積的 `review.md` 表格中。
  - **跳脫規則**：表格 cell 內的 `|` 寫成 `\|`、換行摺成一個空白；同一性以 finding `id` 判定，不比對 location 文字；至少一個 cell 被跳脫時，成功輸出多印一行提示。
  - **命令儲存**：findings JSON 提供原始 `repro` command。工件的 `Repro (JSON)` 欄先以 JSON string 儲存，再做表格 pipe escaping；空 cell 代表 absent。Carry-forward 保留邊界空白、tab、反斜線與 pipe，Structured CLI digest 回傳解碼後的原 command，terminal output 仍採既有 sanitization。legacy `Repro` 欄維持原有解析，包括看似 JSON 的 command。格式錯誤、非字串、空字串或解碼後含換行的 JSON，以及重複／混用的 repro 欄，在 merge 前拒收且 artifact／metadata 不變。Reader 與 writer 必須使用支援此欄名的 CLI builds；舊 build 不識別新欄名，歷史已被 trim 的 command 無法復原。
  - **重點條列**：依識別碼去重、蓋印各發現的來源輪次（`Origin`）、嚴重度取最大值、跨輪次保留記錄、記錄執行的鏡角清單，並評估 Circuit Breaker（修復引發缺陷比率、震盪翻轉、critical 輪數門檻、持續測試失敗）於跳閘時輸出升級報告（EscalationReport）。每次合併時，CLI 自動在 `metadata.yaml` 的 `quality_log` 寫入或更新該輪的計數記錄（`criticals_found`、`criticals_fixed`、`majors`、`round`，依輪次冪等）。當累積 findings 表格為 0 列時，CLI 亦會自動在 `review.md` 注入符合工件語言（artifact language）的 clean review 總結句。
  - **委派結清**：在任何其他拒收之前先結清 review 委派（`prospec change delegate`）：最新 attempt 尚未收件或已被拒收即拒絕合併且不寫入任何檔案；否則輸出帶一行 delegation 揭露——received、failed 與人類接受的計數及被判 mutated 的 attempt 數，或說明本輪未經委派代理 mutation 偵測。
  - **測試閘門**：在輸入與輪次順序的拒絕（不寫任何檔案）之後，每次合併都要求該變更的 fresh green `test_attempt`，或兩種明確豁免之一（無可解析的測試命令、已證明的 backfill），豁免時以 `tests: not-adjudicated` WARN 合併。初始測試拒絕以 exit 1 結束並印出 `prospec check --record-tests --change <name>`；可寫入 `review.md` metrics 註解內有界的測試失敗 metrics（`test_failures`、`test_failure_ids`）——絕不合併 findings 或推進輪次。計數的是 review merge 自身觀測到的不同失敗 attempt（同一 attempt id 重放不重複計數、fresh green 會重設、豁免或迴圈換代不會）；達預設門檻 3 時拒絕同時回報 `persistent_test_failure` 與 `ESCALATE_TO_HUMAN`。沒有門檻旗標。metrics 註解格式錯誤或重複時在任何寫入前拒絕。 豁免 WARN 已寫入後，若後續操作拒收，該 WARN 仍會留存並回報 warning-only 結果。依拒收原因確認已完成的寫入；已寫入的 artifact 會留在磁碟上。
  - **Lens 宣告**：成功 merge 且提供 `--lenses` 時，累積的已知別名改用 canonical ID，未知名稱保留字串與順序；省略時不改既有宣告，拒絕的要求不進行正規化。Finding labels、identity、evidence 與 receipt digest 保留原始語意。

  - **審查範圍** — 省略 `--focus` 表示對累積 diff 執行 full review。要開啟新的 focused 輪次，這個迴圈的前 N 輪都必須有已接受的 full review 紀錄（`workflow.max_full_lens_rounds`，預設 2），且 `review.md` 必須符合上次接受的收據。須有未解決的 critical 或 major，並在 findings 陣列中逐一回報所有未解決的 ID，包含 minor。
  - **`--focus <file>`** — 修正範圍明確且契約不變時，另用一份 JSON 物件申報。須檢查完整的受影響函式、掃描同類缺陷並確認下游影響，包含未改動的呼叫端。必查 lens 和回歸測試仍適用。可將下例存成 `focus.json`，執行 `prospec review merge --findings findings.json --focus focus.json`。

    ```json
    {
      "changes": [{"path": "src/lib/parse.ts", "functions": ["parse"]}],
      "companions": [{"path": "prospec/ai-knowledge/module-map.yaml", "kind": "stamp", "evidence": "Only last_verified changed"}],
      "bounded": true,
      "contract_changed": false,
      "predicate": "Find fields parsed before trimming whitespace",
      "ripple": "Checked the unchanged importer and its empty-field handling"
    }
    ```

    使用不重複、已正規化的專案相對路徑。CLI 要求至少一個行為變更檔案，並檢查所有這類檔案是否歸屬同一個已知模組。若相同優先順序的路徑對應不同模組，或命中模組的名稱空白或重複，須執行 full review。若有純機械同步的附帶檔，另列為 `stamp` 或自動產生的 `count`，逐檔提供依據。Reviewer 負責確認申報完整性與實際影響。若跨模組、契約改變、範圍不明或申報遭拒，須先執行 full review 再提交完整結果。
  - **範圍歷史** — `review merge --json` 的 `reviewScope` 包含 `mode`、`in_loop`、`prefix`、`limit` 和 `major_stop`。focused 輪次另有 `files`、`companions` 與 `focus_digest`。`status --json` 中各變更的 `review.fullLensRounds` 表示目前要求的 full 輪數，`review.rounds` 在各筆可用摘要加上累積輪號 `round`。文字輸出顯示門檻與各輪模式的依據，例如 `prefix=2` 與 `#3 focused (in_loop=3, local, files=1, companions=1)`。Verify 引用可用摘要，評分不變。缺少範圍紀錄的舊輪次維持未知。
  - **審查交接** — 摘要只詳列本輪送入的 critical，計數包含重列的 fixed 項目。空陣列會保留先前的發現。若觸發熔斷，或合併表仍有未解決的 critical 或 major（含 deferred major），結果為 WARN。先處理熔斷。若有 critical 或 major 需要修正，須同批修完所有未解決的 minor。兩種模式都在首次審查通過且沒有未解決 critical 或 major 時，列出剩餘 minor、記錄 baseline 並停止。`check --record-review` 須符合最新一次 PASS merge 的輸入且沒有待處理的升級事件。它會記錄已接受的 attempt ID，即使內容相同，新迴圈也從第 1 輪開始。CLI 接受新的 merge 後，會移除舊的 review 和 delta-spec baseline，直到重新認證。
  - **輪數限制** — `--round` 指定迴圈內的當輪或下一輪。省略時，CLI 重跑當輪，直到 `change log` 關閉該輪。首次執行或舊資料缺少輪號時可從第 1–5 輪開始。跳過的輪次不列入必要的 full 輪數。無論明示或由 CLI 推算，即使已取得授權，CLI 仍拒絕開啟第 6 輪。若第 5 輪後需要再開一輪，請重新界定範圍或放棄變更。
  - **停止與更正** — 以 `in_loop` 對照 `critical_threshold`（JSON 的 `circuitBreaker.reviewRounds` 與 `circuitBreaker.maxReviewRounds`）。達到 `--max-rounds`（預設 3，範圍 1–5）時，未解決的 critical 會觸發熔斷。若達上限時只有 major 阻擋交接，停止並交由人決定。要繼續，須明示提高 `--max-rounds` 至可涵蓋下一輪的值。同輪更正時用 `--round` 指定當輪，維持原審查輸入、模式與 focus 申報。若輸入已變更或無法驗證，須在上限內另開一輪 full review。若仍有 major 阻擋交接，即使更正時省略或提高上限，原停點及上限仍然有效。
  - **其他熔斷條件與授權** — 依預設，`--max-flips` 達 2 次觸發，`--max-fix-induced-ratio` 嚴格大於 0.5 觸發。觸發時停止並交由人處理。自累計第二個事件起，若仍有待處理的升級事件，每次新嘗試須有該事件及站別尚未使用的授權。重播不消耗授權。
  - **收斂**：歷史 ratio（所有非 dismissed findings，包含已 resolved）與 oscillation trials 均保留。完整合併 snapshot 為 all resolved（含空表），或 unresolved rows 全為已知 `minor`／`major` 且明確 `round_activity=false` 時，僅抑制這兩類觸發。未知 unresolved severity 或缺少 activity 不足以判定為 inactive；缺省／未知 status 仍視為 unresolved。新增、重新開啟或 severity 提升會使整輪保持 active。這不豁免 `persistent_test_failure`、fresh-test gate 或 current-event admission：需要 review grant 時，必須先取得授權，接受且未觸發 breaker 的 attempt 才解除 pending review event；review grant 不授權 verify，verify 仍執行自身 gates。
  - **當輪活動**：CLI 擁有的 `round_activity="true|false"` 必須搭配有效正安全整數 `round`；不合法的顯式值在寫入前拒收。新輪依 merge activity 初始化；同輪 true 不可清除，false 遇到活動變 true，legacy 缺值保持 unknown，除非活動使其變 true；duplicate-id 後續更新不能抹除中間活動。未改變的 advisory 重報與純文字／位置更新不算活動。相符的 artifact-only repair 與 current accepted replay 沿用保存值；metrics splice 與 receipt digest 保留活動，較舊的 accepted replay 不覆蓋較新 artifact 或 metadata。

- **`prospec verify context --change <name>`**
  - **核心用途**：在變更目錄內投影確定性的驗證上下文快照（`verify-context.json`），不執行測試套件、不修改 `metadata.yaml` 亦不變更生命週期狀態。
  - **捕捉的事實**：
    - 變更名稱、scale、規格來源／內文／digest，以及適用的 REQ ID 清單（`quick` 時為提案內文）。
    - 凍結的基準版本、digest 與場景清單（或顯式的 unavailable 狀態），以及 proposal mismatch 揭露。
    - Step 0 的 `test_attempt` ID、結果、exit code 與證據有效性。在 change 模式下會包含目標範圍，並省略未觀測到的 exit code。
    - 儲存庫程式碼快照身分（`snapshot-v2`）。
    - 標準化 `context_id`（上下文正規化內容的 sha256 摘要；排除變動時間戳記）。
  - **穩定性與拒絕規則**：在準備階段會再次核對輸入；任何進行中的檔案異動或不穩定的輸入觀測均會中止並零寫入。

- **`prospec verify record --dimension <name>=<result>... | --dimensions <file> [options]`**
  - **版本變更說明（#517）**　`prospec check` 仍檢查整個儲存庫。Verify 現在合併 `related_modules` 與 archive 從 `delta-spec.md` 判定的模組。受影響或範圍不明的過期、缺少 README 等警告仍計分，確定無關的缺口列為 advisory。
  - 在 standard/full 變更中，若目前基準從 `tasks` 起才擷取或修訂、具備有效的 context，且非空的需求集合已逐項判定，晚補只列為 advisory，最高為 A，且不占 WARN 額度。缺少基準或判定不完整仍扣額度，實際的 WARN 和 FAIL 仍計分。
  - CLI、`verify.md` 與 `quality_log` 的 `advisories` 分列這兩類資訊。手動傳入的 `--warning` 仍計分，請勿重送 advisory。
  - **核心用途**：計算驗證評級（S/A/B/C/D）、核對裁決上下文與證據一致性，並記錄結構化驗證紀錄。
  - **重點條列**：
    - 在 `implemented` 或 `verified` 執行。除已證明的 backfill 外，這個變更須通過 `review-provenance`。
    - 判斷維度須剛好包含 `delta-spec-compliance`、`constitution` 與 `design`。設計不適用時填 `design=not-applicable`。逐項傳入 `--dimension` 時須加上 `--graded-by fresh-subagent` 或 `--graded-by in-session`。使用 `--dimensions <file>` 時，改在 JSON 陣列的每一筆記錄填寫 `graded_by`。
    - 不論輸入形式（`--dimensions` 檔案或 `--dimension` 旗標），都在任何其他拒收之前結清 verify 委派：grader 票據尚未收件或已被拒收即拒絕並不寫入任何檔案；一般輸出必定帶一行 delegation 揭露。
    - **Constitution 規則下限**：`constitution_rules[]` 中每條 `WARN`／`FAIL` 都會成為 constitution 彙總判定的下限；inventory severity 為 `MAY` 的規則除外，MAY 違規只是 informational note，不影響評級。
    - **Proven backfill debt**：具備 `scale: backfill` 與 `backfill-draft.md` 時，`constitution_rules[]` 只有 raw `FAIL`／`WARN` 規則可加上 `applicability: pre-existing-code`，並須以非空 `statement` 說明既有程式碼、非本次引入的理由與本次 artifacts 的合規證據。主張 debt 時須完整列出目前每條已知規則且各一次；unknown、duplicate 或 missing rules 一律拒絕。Current-artifact 或 mixed-scope 規則仍適用。只有合法 debt-rule floor 視為 informational；aggregate Constitution FAIL（含 legacy flags）、獨立 severity floors 與實際 tests FAIL 仍參與評級。test-provenance 僅豁免（缺少或過時）的測試紀錄記為 `tests: not-adjudicated`，不會是 PASS。Raw rules、machine ledger 與 statements 保留在 `verify.md`；CLI 驗證 payload 結構，不證明判斷的歷史真實性。Baseline gaps 保持 `not-adjudicated`，既有 grade caps 仍適用。
    - **上下文與逐 REQ 驗證**：當傳入 `--dimensions <file>` 且 `delta-spec-compliance` 包含 `context_id`、`items[]` 與 `scenario_findings[]` 時：
      - `verify record` 會透過共用的 `assessVerificationContext` 比對已保存的 `verify-context.json` 與當前重組事實，確認程式碼快照、規格內文、基準版本、提案與測試 attempt 身分在寫入前完全一致。任一項不符即拒絕記錄。
      - 逐一評定 delta-spec 中的每一項正式需求。缺交的 REQ 會由機器自動補為 `not-adjudicated`。
      - **結果 Floor 與 Reducer**：任一 item 或 deviation finding 判定為 `FAIL` 時，綜合結果最低為 `FAIL`；任一項為 `WARN` 時最低為 `WARN`；未裁決或缺交項補為 `not-adjudicated`（且評級 S 不可達）；不論缺交項多寡，皆整合成單一維度級的 gap warning 扣除 Grade A 容許額度。
      - **Legacy 輸入**：未帶 `context_id` 的舊版輸入不會推導出任何逐 REQ PASS；如實揭露未裁決狀態並保留顯式 FAIL。
    - 評級 S 或 A 會讓 `implemented` 前進至 `verified`。若後續重評為 B、C 或 D，狀態仍為 `verified`，但須重新取得 S 或 A 才能封存。

- **`prospec learn upsert --lesson <file> [--today <date>]`**
  - **核心用途**：向經驗帳本（`_lessons-ledger.md`）冪等寫入教訓記錄。
  - **跳脫規則**：表格 cell 內的 `|` 寫成 `\|`、換行摺成一個空白；同一性以 ledger `key` 判定，不比對 description 文字；至少一個 cell 被跳脫時，成功輸出多印一行提示。
  - **重點條列**：依 `頻率 ≥ 3 且影響模組 ≥ 2` 規則自動評分是否晉升至 Playbook，並自動掃描 Playbook 條目的 TTL 狀態。

- **`prospec learn playbook --station <s> [--modules <m,…>] | --modules <m,…> | --id <PB-NNN>`**
  - **核心用途**：plan 與 implement 在 Startup Loading 讀取本站的 Playbook 正文；`prospec-learn` 仍讀全文。
  - **重點條列**：station 模式對每條 active 條目印一行目錄——id、標題、kind、modules（或 `modules: undeclared`）、TTL；僅 `Stations` 宣告本站或 `all` 的條目印正文。站名接受 SDD 名稱與 Skill 別名。`--modules` 在此模式只將模組命中的目錄列排前，不改變正文選取。所有 active 條目均未宣告 `Stations` 時，以 `WARN` 提示並退回舊模組選取。單獨使用 `--modules` 維持舊的 `relevance: module-match` 選取；`--id` 讀單條，不存在時 exit 1。retired 條目不顯示；未知的宣告站名在 stderr 警示。條目超過 300-token 建議上限時也在 stderr 警示，stdout 不截斷。`_playbook.md` 不存在時印一行並 exit 0；檔案不可讀或路徑逸出 knowledge 目錄時 exit 1 並指出原因。
  - **實測範圍**：本 repository 的實際 CLI stdout，全部 10 站為 1,107–6,368 `estimateTokens`，全文為 8,965，減少 28%–88%（revision `3ade165b` 加上本次工作樹）。change 的 `playbook-measurements.md` 記載指令、逐站 tokens 與正文 ids。

- **`prospec learn yield [--consecutive-zero <n>] [--min-invocations <n>] [--min-yield <ratio>] [--corpus <dir>] [--json]`**
  - **核心用途**：從歷史封存的審查記錄中計算各審查鏡角（lens）的確認產出率統計與淘汰建議。
  - **重點條列**：已知 canonical IDs 與明確 aliases 共用統計；未知或混合標籤保留 custom 分組。每個 change 對每個執行過的 lens 只算一次 invocation，confirmed findings 逐筆計數。Rows-only proxy 或 declared runs 不足時維持 `keep`。Declared runs 足夠後，必跑的 correctness、security、spec-architecture 達零產出或低 yield 條件時，建議 `review` 準則、執行與歸因；退休需明確變更必跑政策。Conditional/custom 保留零產出 `retire` 優先於低 yield `review` 的順序。Archive bytes 與 finding identities 不變。手動改壞的 repro 欄位視為缺少，不會中止掃描。

- **`prospec validate <kind> [target] [--change <name>]`**
  - **核心用途**：機械式校驗工件結構完整性（支援 `proposal`、`slug`、`promote-scaffold`、`backfill-draft`、`module-readme`、`candidates` 等）。`module-readme` 會依 canonical Markdown convention 校驗指定模組的 README。`candidates` 以 schema 校驗變更的 `candidates/option-*.json` 與 `decision.json`，並印出指標表（依 module map `depends_on` 計算的 `direction_violations`、`touched_modules`、`estimated_lines`、`unknown_references`）。校驗失敗時 exit 1。

> [!IMPORTANT]
> **確定性執行層**：上述變更管理命令即為工作流的確定性執行層（issue #107）。Skills（`prospec-new-story`、`prospec-ff` 等）的所有 scaffold、狀態轉換與記錄均透過呼叫 CLI 完成，不再由 LLM 自行產出格式易錯的產物；若 CLI 缺失或版本低於探針門檻時，各 Skill 會自動停止（STOP）。這些命令亦完全支援手動與 CI/CD 腳本呼叫。

### MCP Server

以 stdio 啟動的**唯讀** MCP server，把專案真相 —— 架構、規格、依賴方向、已晉升 playbook 與知識新鮮度 —— 暴露給任何支援 MCP 的 agent，即使沒裝 Prospec Skills。

| 命令 | 說明 |
|------|------|
| `prospec mcp serve [--cwd <path>]` | 以 stdio 啟動**唯讀** MCP server —— 任何支援 MCP 的 agent（即使沒裝 Prospec Skills）都能查詢專案的架構真相、規格真相、依賴方向、已晉升 playbook 與知識新鮮度。`--cwd` 釘住專案根目錄，讓單一 agent 不論從何處啟動都能同時跑多個專案 server |

**Resources**（每次請求都重新讀檔 —— client 永遠看到當前檔案狀態）：

| URI | 內容 |
|-----|------|
| `knowledge://index` | AI Knowledge 模組索引（`prospec/index.md`） |
| `knowledge://module/{name}` | 單一模組的 Recipe-First README，加上其 `## Sub-Modules` 區塊連結的每個 sub-module 檔（完整的 L2 模組知識） |
| `knowledge://module-map` | 模組邊界 + `depends_on`（`module-map.yaml`） |
| `knowledge://feature-map` | feature → module 索引 + REQ prefixes（`feature-map.yaml`） |
| `knowledge://playbook` | 人工核可的團隊 lessons（`_playbook.md`） |
| `knowledge://health` | 各模組 staleness + coverage —— 與 `prospec check` 同一份純函式 |
| `spec://product` | Product spec —— PRD 入口 + feature map（`product.md`） |
| `spec://feature/{name}` | Feature specs（REQ source of truth）；archived specs 以與 `prospec check` 同一條規則排除 |

**Tools**：`search_modules`（這個概念歸哪個模組 —— 對策展索引欄位做正規化 term-OR 比對，
查 `drift checker` 找得到 `drift-checker`）、`get_dependency_direction`（`from` 可否 import `to`？
—— 依 module-map `depends_on` 回答，無 map 時用 Constitution 鏈，回應標明判定來源），
以及 `get_spec_requirements`（只引出變更觸及的需求，依 REQ id 或 story，而非讀整份 Feature Spec ——
與 `prospec spec show` 同一個窄讀；帶參數的查詢做成 tool 是因為 resource template 無法承載選擇性
query，且無選擇器時它拒絕而非回空集合）。

**註冊方式** —— 把 agent 的 MCP 設定指向 `prospec mcp serve --cwd <專案根目錄>`。`--cwd` 釘住專案，
讓 server 不論 agent 從何處啟動都能解析到該專案的 `.prospec.yaml` —— 也因此單一 agent 能一次註冊多個
專案。假設採用推薦的全域安裝（`prospec` 已在 PATH 上）。

Claude Code：

```bash
claude mcp add project-name -- prospec mcp serve --cwd /path/to/project
```

其他 agent（包括 Copilot 與 Codex）在各自的 MCP 設定檔填入同一個命令；以 JSON MCP 設定為例：

```json
{
  "mcpServers": {
    "project-name": {
      "command": "prospec",
      "args": ["mcp", "serve", "--cwd", "/path/to/project"]
    }
  }
}
```

要從任意目錄服務多個專案，就每個專案註冊一個 entry —— 各自取唯一名稱、帶自己的 `--cwd`
（Claude Code 加 `-s user` 讓它到處可用）：

```bash
claude mcp add -s user prospec-a -- prospec mcp serve --cwd /path/to/A
claude mcp add -s user prospec-b -- prospec mcp serve --cwd /path/to/B
```

若把 prospec 釘成 devDependency 而非全域安裝，則改經 `npx`：Claude Code 命令前綴 `npx`
（`… -- npx prospec mcp serve --cwd /path/to/project`），或在 JSON 把 `"command"` 設為 `"npx"`、
`"prospec"` 當第一個 arg（`["prospec", "mcp", "serve", "--cwd", "/path/to/project"]`）。

誠實邊界：server 為唯讀（沒有任何 tool/resource 能改檔案；knowledge 新鮮度會把 work tree 記錄到專案外的暫存 index 複本，過程中 git 會執行專案設定的 clean filter 與 `hook.<name>` hooks）、以單一程序服務單一專案（`--cwd` 指定的根目錄）、
且為純加值面 —— 沒有任何 Skill 或 CLI 命令依賴它，server 不在時一切照常。Transport 僅 stdio；HTTP/SSE
刻意不納入本版。

### Drift 檢查（CI 閘門）

| 命令 | 說明 |
|------|------|
| `prospec check [--json] [--strict]` | 零 LLM 確定性檢查：驗證規格、程式碼、依賴方向與知識庫完整性 |
| `prospec check --record-tests [options]` | 執行專案測試並將結果與退出碼記錄至變更的 `metadata.yaml`；`--scoped` 改跑 `test_evidence.scoped_command`（只有 review merge 接受） |
| `prospec check --record-review [options]` | 記錄程式碼 digest 與 `delta-spec.md` 指紋作為審查比對基準 |
| `prospec exclusive -- <command> [args…]` | 在 repository 測試佇列的執行權下執行一個命令（與 `--record-tests` 共用同一個佇列）；以該命令的 exit code 結束 |
| `prospec check --init-ci` | 生成 GitHub Actions CI 閘門（`.github/workflows/prospec-check.yml` ＋ `.github/workflows/prospec-check-comment.yml`） |
| `prospec check --auto-draft [--auto-draft-dry-run]` | 報告產出後，依 finding 分組建立修復變更（絕不覆寫既有變更；起草失敗不改變 check 自身的退出碼，但與非檢查模式併用會在執行前被拒絕） |

#### Drift 檢查命令詳解

- **`prospec check [--json] [--strict]`**
  - **核心用途**：以零 Token 機器驗證 spec ↔ code ↔ knowledge 的指涉完整性與架構邊界。
  - **檢驗維度清單**：
    - **規格與連結**：懸空 REQ 引用、Feature Specs 間 REQ id 唯一性（`req-id-uniqueness`，FAIL）、失效 Markdown 連結、Feature Spec frontmatter 計數對帳（`story_count`/`req_count`）。
    - **架構與依賴**：依 `module-map.yaml` 驗證 import 依賴方向、REQ-prefix 合法性（WARN）、feature→module 邊界（FAIL）。
    - **知識庫健康**：模組新鮮度（記錄的 `source_digest` vs 目前原始碼，WARN）、檔案 Token 與行數預算（`knowledge-size`，WARN；設定 `knowledge.size_ratchet` 時，持續成長的超標 L1/L2 檔為 FAIL）、README 宣告計數真實性（WARN），以及被拒收的模組路徑、`knowledge.generated_artifacts` patterns 與頂層 `exclude` entries（`unsupported-module-path`，WARN）。Module map 缺席或無法讀取時仍檢查 config entries。
    - **審查與測試出處**：
      - `review-provenance`：已實作或已驗證的變更必須具備對應現行程式碼的 review 記錄。
      - `test-provenance`：變更必須具備最新且通過（綠燈）的測試記錄。
      - `delta-spec-provenance`：變更的 `delta-spec.md` 指紋必須與 review 基線一致（防止審查後私自修改規格）。
      - `delta-spec-landing-fidelity`：MODIFIED 的 delta-spec `**Spec:**` 落地區塊不得在未以 `**Dropped:**` 宣告的情況下丟棄信任區既有的 `WHEN/THEN` bullet（FAIL）——與 archive 寫入路徑共用同一份比對，在每次 check 就浮現遺失，而非等到 commit 之後的 archive。MODIFIED 的 `**Spec:**` 標籤下沒有內容（例如貼上了 REQ 標題）時同樣 FAIL，archive 也會拒收該 REQ。
    - **治理規範**：憲法原則 RFC-2119 標籤（WARN）、工件語言一致性（`artifact-language`，WARN）、Token 預算調高理由註解與寫了也不綁定的 shipped 預算鍵（`unjustified-budget-override`，WARN）、初始文件漂移（`canonical-doc-drift`，WARN）、憲法 Language Policy 與 resolved 語言範圍一致性（`language-policy-drift`，WARN）。
    - **Skill 部署**：`skill-reference-map`（FAIL）比對各已設定 host 的實際部署與 station reference registry——載入點不再引用其 reference、已登記的 reference 未部署、已部署的 reference 無任何載入點認領。已設定 host 的部署目錄不存在也會 FAIL。修復方式是以與部署相符的 prospec 版本執行 `prospec agent sync`。未設定 agent，或 host 根目錄無法讀取且沒有其他已確認失敗時，明示 skipped 與原因；可讀 host 不能代替不可讀 host 通過檢查，已確認失敗仍保留 FAIL。
  - **執行選項與退出碼**：
    - `--json`：輸出機器可讀的 `prospec-report.json`。
    - `--strict`：任一檢項出現 FAIL 時以 exit 1 退出（WARN 與 SKIPPED 永不影響退出碼）。`--auto-draft` 無法改變這件事：起草在報告寫出之後才執行，起草失敗只會被回報、不會被拋出。
    - `--auto-draft` 與 `--init-ci` / `--record-review` / `--record-tests` 併用會被**拒絕**（exit 1、不寫入任何檔案），因為那三種模式都在漂移檢查執行前就返回；`--auto-draft-dry-run` 缺少 `--auto-draft` 時同樣被拒——無法被履行的旗標會被拒絕，而不是靜默忽略。
    - 料源不可用時自動降級為 `skipped` 並說明具體原因，絕不偽裝 PASS。

- **`prospec change auto-draft [--from-report [file]] [--target <name>] [--reason <text>] [--check <id>] [--scale <scale>] [--issue <ref>] [--dry-run]`**
  - **用途**：把漂移 findings 轉成變更骨架，讓 agent 不必轉抄報告即可著手修復。亦可透過 `prospec check --auto-draft` 直接就當次報告起草。
  - **分組**：每個 `<target>:<check>` 組合產生一個變更，命名為 `fix-<target>-<check>`——當 target 無法原樣通過 slug 化時附加一段穩定字尾，使兩個不同的 target 絕不會落到同一個目錄。target 來自 `module-map.yaml` 歸屬與專案設定的 `paths.base_dir`，絕不猜測路徑形狀；位於 feature spec 底下的 finding 歸入該 feature 名稱，兩者都歸不到的才落入 `general`。只有 `module-map.yaml` 宣告過的名稱會寫進 `related_modules`——feature 名稱與 `general` 是主體，不是模組。
  - **範圍**：自動起草與 `status` 的計數都排除 `headroom`、位於 `.prospec/` 下的 findings，以及 `ratchet_unresolvable.cause` 為 `history` 或 `environment` 的 findings。Ratchet FAIL 仍保留在漂移報告，也仍會讓 `check --strict` 失敗。`config`、`ref` 或缺少結構化 cause 的 findings 沿用其他起草規則。
  - **無歸屬群組**：沒有 module attribution 的群組回報 `failed`、不產生骨架，並提供判斷 scope 後明確建立的修復方式。已知群組繼續以明確模組清單建立；原始 report 與 check verdict 保留。
  - **安全性**：建立骨架走的是與 `prospec change story` 相同的服務，因此既有變更目錄只會被跳過、絕不覆寫，重複執行具冪等性。`--dry-run` 只回報將建立什麼、完全不寫入任何檔案（在 `check` 上旗標名為 `--auto-draft-dry-run`，因為 `check` 的其他寫入不受它影響）。
  - **前提**：必須有且僅有一個漂移來源。`--from-report` / `--target` / `--reason` / `--check` 全缺時，指令以非零碼結束，而不是回報一個乾淨的判定；報告來源與顯式 target 併用會被拒絕，而不是靜默丟棄其一。

- **`prospec check --record-tests [--change <name>]`**
  - **核心用途**：執行專案測試指令並將結果（指令、退出碼、digest、日期）寫入變更的 `metadata.yaml`。
  - **重點條列**：
    - 測試結果作為 `prospec-verify` 測試維度的客觀裁決依據，防止 Agent 自陳虛報。
    - 指令直接經由 argv 執行（不經 shell）；無法執行時標記為 `skipped` 並說明原因。
    - 先取得 repository [測試佇列](#測試佇列)的執行權：逾時仍未取得時以 exit code 75 結束，不執行測試，也不寫入任何內容。
    - 若先前已記錄非零退出碼（紅燈），即使事後指令變得無法解析仍判定為 FAIL（事實不被隱藏）。
    - git submodule 以自己 git index 成員的工作樹內容計入 fingerprint，而非 commit pin。一般 untracked 測試／build 產物在該 submodule 執行 `git add` 後才納入；indexed 產物的變動仍改變 fingerprint。Submodule 內的 sparse 或 unmerged entry 會使輸入無法證明。
    - Metadata 發布失敗（`METADATA_WRITE_FAILED`）以非零碼結束；使用 `--json` 時，此類新 typed error 走 structured stderr，`error.publication.metadata` 揭露實際 `metadata_published` 與 target／claim paths。已發布的 attempt／provenance 事實保留，cleanup 失敗亦同。測試行程退出碼與記錄失敗分開判讀。一般 report JSON 與原有 superseded／validation `recorded: false` 結果維持既有行為。

- **`prospec check --record-review [--change <name>]`**
  - 限 `implemented` 或 `verified`，且不可有待處理的 escalation。最新接受的 `prospec review merge` 結果須為 PASS，且收據須與 `review.md`、程式碼及 `delta-spec.md` 相符。舊收據缺乏證明時，重新審查並執行 merge 後再記錄。用 `--graded-by fresh-subagent` 或 `--graded-by in-session` 記錄審查者實際使用的 context。
  - **核心用途**：記錄該變更的審查基線（程式碼 digest）與 `delta-spec.md` 指紋，供後續驗證 `review-provenance` 與 `delta-spec-provenance`。
  - **發布失敗**：`METADATA_WRITE_FAILED` 以非零碼結束；使用 `--json` 時，此類新 typed error 走 structured stderr，揭露實際 `metadata_published` 與 target／claim paths。已發布的 baseline 在 cleanup 失敗後仍保留。一般 report JSON、原有 `recorded: false` 或其他 error 行為維持不變。

- **明確 `related_modules`（breaking）**：建立時不再依關鍵字推斷模組；使用 `prospec change story <name> --related-module <module>`（可重複），或判斷無關聯後用 `prospec change story <name> --no-related-modules`。省略 creation scope 會拒收且不產生工件。Legacy 缺席 scope 仍可讀取，但 knowledge-sync 會以 `KNOWLEDGE_INPUT_INVALID` 停下；以 `prospec change related-modules <modules...> --change <name>` 或 `prospec change related-modules --change <name> --no-related-modules` 遷移。`[]` 代表已宣告無關聯，而非 unknown。無法歸屬的 `auto-draft` 群組改為失敗且不產生骨架；先判斷 scope 再明確建立。Freeze／amend 輸入與獨立 REQ 分類仍各自保留。

- **已移除的旗標（breaking）**：`prospec check --escaped-defects`、`prospec review merge --spend` / `--budget`、`prospec verify record --spend` 與 `prospec change story --introduced-by` 已不存在——每一個都會被當成未知選項拒絕（exit 1、不寫入任何檔案），請從包裝腳本中移除。既有紀錄仍可讀取：帶有 `introduced_by` 或 `dimensions[].spend` 的 `metadata.yaml` 照常通過驗證；`review.md` metrics 註解中的 `spend_before` / `round_spend` / `cumulative_spend` 可正常解析、這些屬性被忽略，下次合併時不再寫回。工作樹中若仍留有 `escaped-defect-report.json`，它在 git index 內時才是 review／test digest 的一般輸入；indexed 內容變動需真正重新驗證，僅有 untracked 檔案則不必刪除或 ignore。

- **`prospec check --init-ci`**
  - **核心用途**：生成供應鏈強化的 GitHub Actions CI 閘門（`.github/workflows/prospec-check.yml`），以及把報告張貼成 PR sticky comment 的 workflow，兩者都採用完整 SHA 固定與最小權限原則。
  - **PR 留言**：`prospec-check.yml` 以唯讀權限執行，把報告連同 PR 編號上傳；`.github/workflows/prospec-check-comment.yml` 在 `workflow_run` 時張貼 sticky comment，因此從 fork 開的 PR 也收得到。它不 checkout PR 的程式碼，且只在 PR 的 head 正是 check 執行的那個 commit 時才留言。
  - **既有檔案**：兩個檔都不會被覆寫。`prospec-check.yml` 已存在時，也不會新增留言 workflow；要改用留言 workflow，請刪除 `prospec-check.yml` 後重跑。

#### 審查與測試證據

「證據」把已記錄的審查或測試結果，與當時檢查的儲存庫內容連結起來，讓 Prospec 判斷先前的 PASS 現在是否仍有效。

- 先完成 Knowledge、事實計數與生成檔同步，再依序進行最後 review → tests → verify。
- 若能確認範圍與有效輸入均未改變，staging、commit 或 amend 會保留證據。範圍或其涵蓋的輸入改變後，請重新驗證。
- 測試必須實際 exit 0，且執行前後的輸入快照皆可證明且相等，才能建立通過紀錄。最新 attempt 若仍 running 或未經認證，不能沿用舊 PASS；已知失敗會保留到穩定成功為止。
- 舊版紀錄仍可讀。若缺少或無法辨識證據身分，請依類型實際重新審查或測試一次。
- verify/archive 會評估目前輸入與工作流程事實，並在寫入前重新確認；archive dry-run 使用相同拒絕條件。僅有一份儲存的報告不足以允許操作。

Review 證據，以及輸入包含 Knowledge 的測試證據，使用 `snapshot-v2`／`repository-inputs-v2` 格式；精確的輸入範圍與支援檔案類型見[輸入快照規格](../../prospec/specs/features/drift-detection/us-5.md)。成員來自 git index，內容讀工作樹；不支援或不可讀的輸入維持 unprovable。Indexed 檔案被一般目錄取代時，經 Git 確認刪除後視為刪除，包含 submodule 內的成員；目錄內的 untracked 子檔不會因此成為成員。取代該檔的 nested checkout 維持 unprovable，symlink 目標仍須涵蓋其內容。執行前後的檢查無法偵測所有短暫修改後還原（change-and-restore），也不涵蓋儲存庫輸入之外的依賴、外部服務與工具鏈變更。

Knowledge freshness 蓋章或記錄 review／test evidence 前，先用 `git add` stage 要交付的新檔，包含最後同步產生的新檔。Indexed 檔案的工作樹修改與刪除不必 stage。記錄證據時，CLI 不會修改 index 或 ignore 檔案。一般 untracked 檔案無須加入忽略規則，在加入 index 前也不列入證據。`knowledge.generated_artifacts` 不會豁免證據檢查。Submodule 內要交付的檔案應加入它自己的 index。Digest 皆可證明但不相同時，拒收訊息會先提示此成員規則與檢查變更的 `git status --porcelain --untracked-files=all`（submodule 的檔案在該 submodule 內執行），再提供重新驗證方式。測試仍在工作樹執行：尚未 stage 的新檔可能影響結果，若最後沒有加入 index，evidence 仍可能維持有效。Pre-merge CI 驗證最後的 committed tree；evidence 不取代 CI。


在 repository 模式下，除非 `test_evidence.exclude_knowledge` 設為 `false`，測試證據使用 `test-inputs-v1`／`repository-inputs-without-knowledge-v1`，attempt 與 provenance 均記錄 `test_policy: {version: 1, excluded_path: <專案相對路徑>}`；review 仍涵蓋 Knowledge。路徑限制與何時應設為 `false` 見[設定參考](./configuration.zh-TW.md#測試證據)。

另一個選項是 `test_evidence.scope: change`。請使用完整 Git 歷史、直接指向 commit 的完整分支 ref 作為 `base`，並明確宣告 `related_modules` 與全套測試命令。若有共用相依檔案，請列在 `dependencies`。同一工作樹的所有 change 共用從 `HEAD` 與 `base` 唯一的 merge base 到工作樹的 diff。Prospec 再加入目標模組與相依檔案。若同步主線只改變選取範圍外的輸入，即可保留相容的 review 與已認證的全套測試結果。未宣告的範圍外輸入可能影響結果，請獨立執行完整的 pre-merge CI。

Review 使用 `change-review-v1`，測試使用 `change-test-v1`。兩者均採用 `change-inputs-v1`，並以 `scope_digest` 識別範圍，測試的 policy 版本為 2。啟用後，`status`、`verify` 和 `archive`（含預覽）會分別顯示設定範圍及 review 與測試的實際紀錄範圍，並標示缺少或不支援的紀錄。狀態標籤無法證明證據仍有效。範圍、設定內容或選取的輸入改變時，請重新驗證。解析出的測試命令改變也需要重跑。驗證上下文始終涵蓋整個儲存庫，快照變更後即使可重用測試，仍須重新執行 `prospec verify context --change <name>`。

在 change 模式下，除非記錄證據前已設定 `test_evidence.reuse_after_merge: false`，具名歸檔可用 `--merged <name>=<full-oid>` 比對合併前的非空 diff。目標必須有兩個 parent，並同時位於 `base` 與 `HEAD` 的 first-parent 歷史。分支與實際合併的差異路徑都須符合原紀錄。CLI 會在第二個 parent、合併結果與目前工作樹重算選取範圍及輸入，並納入目前新增的 diff。範圍外已提交的變更可保留證據。若缺少證明、無法確認 squash 或 rebase 歷史、歷史專案含任何 gitlink、選取了 symlink、啟用自動 CRLF 轉換、檔案含 checkout 轉換屬性（含外部規則）、檔名有歧義、無法讀取屬性檔或輸入不同，受影響的項目回到一般判定。仍受阻時，依提示重新審查或執行全套測試。

無論採用哪一種 scope，`prospec check --record-tests --scoped` 改跑 `test_evidence.scoped_command`，同樣排進佇列，並在 attempt 與寫入的 provenance 記錄 `tier: scoped`。沒設定這個 key 時不寫入任何紀錄，`--scoped` 沒搭配 `--record-tests` 會被拒絕。只有 `review merge` 接受 scoped 證據，並印出一行提醒仍需全套。設定了 key 而 review merge 拒收時，補救指令會同時列出 scoped 與全套。`implemented`、`test-provenance` 與 verify 拒絕 scoped 證據。變更最新的證據是 scoped 時，`prospec status` 會顯示 `tests:` 行。

在 repository 模式且 `exclude_knowledge: false` 時，除非 `test_evidence.reuse_full_run` 設為 `false`，閘門只認證同一個 change、輸入（包含 Knowledge）與命令都沒變的全套執行，並回報 `reuse: "full-run"`。排除 Knowledge 時會改回報 `excluded_path`。不論 `reuse_full_run` 的設定為何，change 範圍都使用版本 2 的政策。

Review、`implemented`、`test-provenance` 與 verify 共用測試閘門。通過認證的重用保留原 attempt ID、日期、命令與 exit code，並回報 policy／reason。上述政策可認證重用時，verify 的 Step 0 讀取新產生的 `prospec check --json` 報告，要求目標列於 `test-provenance` 的 `subjects` 且存在 `test_evidence[<name>]`；skipped／exempt 或缺失證據不符合條件。明確指定 `--record-tests` 不會重用已認證的證據；[測試佇列](#測試佇列)忙碌時不執行任何測試。較新的失敗或未完成 attempt 不會恢復舊 PASS。Knowledge 檢查、文件 review 與專案定義的 pre-merge CI 照常執行。

#### 測試佇列

同一個 repository 的完整測試一次只執行一個，涵蓋它的所有 worktree，並依取號順序進行。`prospec check --record-tests` 在寫入任何內容之前先取得執行權。`prospec exclusive -- <command> [args…]` 讓工作流程之外的完整測試（例如 commit 前對齊 CI 的執行）取得同一個執行權：不經 shell 執行該命令，並以該命令的 exit code 結束。與[測試命令](./configuration.zh-TW.md)相同，Windows 的 `.cmd`、`.bat` shim（例如 `pnpm`）會被拒絕，請改用不經 shell 的呼叫方式。只執行指定的測試檔不需要執行權。

- **等待與 busy。** 命令最多等待 `tech_stack.test_queue_wait_ms`，並在 stderr 印一行指出目前持有執行權的號碼。逾時仍未取得執行權時以 exit code **75** 結束，不執行任何命令；`--record-tests` 不會寫入 `metadata.yaml`，所以 busy 不是一次失敗的 attempt。輸出會列出號碼與前方的號碼數。在 `tech_stack.test_queue_lease_ms` 內重新執行同一個命令可保留該號碼；保留期限過後的號碼會重新排到隊尾。不要改為直接執行測試命令。`prospec exclusive` 與被包住的命令共用 exit code，被包住的命令自己以 75 結束時，要靠輸出與 busy 區分。沒有可解析測試命令的專案也會先排隊，取得執行權後才回報該結果。
- **佇列的位置。** `<git-common-dir>/prospec/test-queue/`；同一個 repository 的每個 worktree 都解析到同一個目錄。該目錄無法讀寫時（例如 sandbox 保護 git 目錄），命令會拒絕執行並指出路徑，不會改為不排隊。手動移除該目錄可重設佇列，但只能在該 repository 沒有任何測試執行中時進行。執行不同 prospec 版本的 worktree 共用這份狀態：不認得它的版本會拒絕執行，早於佇列的版本則完全不排隊。
- **被中斷的執行。** 命令在自己的 process group 內執行。逾時，或 prospec 收到 SIGINT、SIGTERM、SIGHUP 時，整個 group 會被終止並歸還執行權，`--record-tests` 記錄一次未通過的 attempt。收到訊號時命令以 128 加訊號編號結束；逾時則 `prospec exclusive` 以 1 結束，`--record-tests` 與其他已記錄的執行相同，以 0 結束。prospec 來不及反應就被終止時（包含 host 只終止 prospec 自己的 process group），命令會繼續執行並持有執行權，之後的命令回報 busy 並說明持有者已不在執行。命令結束時執行權即歸還；超過期限（該次執行的逾時加一分鐘）後，由下一個命令終止殘留的部分。因此被放棄的執行權保留多久，會隨 `tech_stack.test_timeout_ms` 增加。
- **限制。** 程序的身分是 pid 加上 `ps` 回報的啟動時間，其他命令只會終止身分相符的命令。Windows 與無法執行 `ps` 的環境沒有啟動時間：超過期限的殘留命令不會被終止，它的號碼被移除後可能與下一次執行重疊。Windows 上，比該命令活得久的衍生程序也不會被追蹤。在所有平台上，自行建立 session 或 process group 的程序，以及比命令本身活得久的同組成員，都不會被其他命令終止。號碼以 hostname 判定所屬主機：以另一個 hostname 寫入的號碼不會被自動移除；hostname 相同但 process namespace 不同的呼叫者（例如共用 repository 的 container）可能誤判對方的持有者。命令不在終端機的 foreground process group 內，Ctrl-C 只會經由 prospec 傳給它。

#### 檢查結果與驗證裁決

`prospec check` 回報結構性問題。規格與程式碼的語意一致性仍由審查者判定，報告標為 `not-checked`。驗證時，`prospec verify record` 會根據目前輸入重新檢查漂移，先前儲存的 `prospec-report.json` 僅供參考。

CLI 判定任務完成度、Knowledge 與測試結果。機器維度的檢查若略過或無法證明，記為 `not-adjudicated`，會計入警告額度，無法取得 S。若 CLI 本身無法執行，驗證就會停止。審查者依據證據判定 delta-spec 合規性、是否違反 Constitution 及設計符合度。任一判斷維度採 `in-session`，評級上限即為 A。

#### 調整 `knowledge-size` 預算

`knowledge-size` 回報超標檔案為 WARN，不影響 `--strict` 的 exit code。設定 `knowledge.size_ratchet` 後，已超標且比 merge-base 時更大、或在 merge-base 不存在的 L1/L2 檔為 FAIL，`--strict` 會以非零結束；行尾差異不算成長。各載入面的預設值、`knowledge.token_budget` 欄位、ratchet 對 git 歷史的要求、固定的 skill／reference 預算，以及各類超標檔案的處理方式，見[設定參考](./configuration.zh-TW.md#knowledge-預算)。

<details>
<summary>隨選變異測試（Mutation Testing）</summary>

| 指令 | 說明 |
|------|------|
| `pnpm mutate <path>` | 隨選深度稽核：以 Stryker 對指定路徑執行變異測試並回報得分與存活 mutant |

#### 變異測試說明

- **`pnpm mutate <path>`**
  - **核心用途**：隨選深度稽核，評估測試套件對程式碼變異的捕捉能力（刻意不做 CI 閘門）。
  - **特性與成本**：
    - 成本取決於模組層級常數（static mutants）與依賴該模組的測試套件大小之乘積。
    - `--ignoreStatic` 可大幅加快執行速度（適用於快速迭代），但會略過模組層級的靜態變異測試。
    - 存活的 mutant 代表測試可能存在的盲點，需由工程師進行人工判斷。

</details>

---

## 設定 (Configuration)

`.prospec.yaml` 的完整欄位、型別、預設值與限制已移至[設定參考](./configuration.zh-TW.md)。

## 架構

Prospec 採用 **Pragmatic Layered Architecture**（務實分層架構）遵循 CLI 開發最佳實踐，依賴方向單向——`cli → services → lib → types`——Handlebars 模板並列：

```
src/
├── cli/          — Commander.js 命令 + 格式化輸出
├── services/     — 業務邏輯（38 個 service）
├── lib/          — 純工具函式（config、fs、logger 等）
├── types/        — Zod schema + TypeScript 型別
└── templates/    — Handlebars 範本（80 個 .hbs 檔案）
    └── skills/   — 16 個 Skill 範本 + 28 個 reference 範本
```

### Tech Stack

- **CLI 框架**：Commander.js 14 + @inquirer/prompts 8
- **驗證**：Zod 4
- **範本引擎**：Handlebars 4.7
- **檔案掃描**：fast-glob 3.3
- **YAML**：eemeli/yaml 2.x（保留 comment）
- **測試**：Vitest 4.0 + memfs
- **TypeScript**：5.9

---

## Proposal 前提檢查

`prospec validate proposal <change> [--json]` 依 change 的 metadata 判定 proposal，而非接受任意檔案路徑。結果含 ready／blocked／legacy／exempt、findings、remedy 與結構驗證限制；blocked 回傳 exit 1。新的 standard/full 必須填妥問題、原始來源與參照、證據結果、撤回條件與驗證；reproduction 另需 steps／expected／actual。AI 原始來源在驗證後仍為 ai-proposed。Quick/backfill 豁免；缺版本欄位為 legacy，缺 metadata／未知版本拒絕。CLI 不查 tracker、不認證證據、不執行重現步驟。

Status 以 PREMISE_INCOMPLETE 導回 explore；explore 不寫 artifacts，new-story 更新同一 proposal 並保留 status／scenarios。Plan/tasks、向前 status、verify record、archive（含 dry-run）共用判定；已過 story 升 standard/full 亦先檢查。拒絕發生於第一筆寫入前，既有 baseline、測試、sign-off 與 escalation gates 持續適用。

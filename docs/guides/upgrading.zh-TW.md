# 升級 Prospec
[English](./upgrading.md) • [文件](../README.zh-TW.md)

升級專案前先更新 CLI。Windows、手動下載或使用專案釘選依賴的使用者，請參閱[安裝說明](../getting-started.zh-TW.md#1-安裝)。macOS 或 Linux x64 可用以下指令安裝最新版本。

```bash
curl -fsSL https://raw.githubusercontent.com/benwu95/prospec/main/install.sh | bash
```

在 Agent 的 shell 執行 `prospec --version` 確認版本，接著在 `.prospec.yaml` 所在目錄執行下列兩個步驟。

```bash
prospec upgrade                  # 步驟 1：CLI（zero-LLM）自動同步基礎設施與盤點檔案
```

```text
🤖 Run inside your AI Agent chat:
prospec-upgrade                 # 步驟 2：AI Agent 依盤點報告遷移格式、補齊內容與在地化觸發詞（逐項徵詢確認）
```

## 步驟 1：`prospec upgrade`（CLI 確定性處理）
- **版本記錄**：就地合併更新 `.prospec.yaml` 中的 `version` 欄位，完整保留使用者註解與排版。
- **Agent 與範本同步**：自動重跑 `agent sync`，將各 Agent 設定與 Skills 刷新至最新版範本。
- **重新掃描**：嘗試重新產生 `ai-knowledge/raw-scan.md`。若掃描失敗，已更新的版本與 Agent 同步結果仍會保留。
- **補建缺漏檔案**：以 `prospec init` 初始範本補建新版本新增的 init 檔案（採 skip-if-exists 策略，絕不覆寫或變更任何既有檔案內容）。
- **產出遷移報告**：輸出版本差異、文件庫存清單（docs inventory）以及新 Skill 觸發詞缺口。

## 步驟 2：`prospec-upgrade`（AI Agent 判斷與遷移）
- **格式遷移**：依據 docs inventory 逐檔比對最新範本，若既有檔案格式漂移則提議更新，**逐檔徵詢使用者同意**（絕不擅自覆寫自訂內容）。
- **內容補齊**：為 CLI 剛補建的基礎檔案填入專案真實內容（例如 `index.md` 的模組表格）。
- **觸發詞在地化** — 非英文專案缺少觸發詞時，Skill 會提議缺漏的 `skill_triggers` 與 `skill_exclusions` 翻譯，經核准才寫入。變更後會重跑 `prospec agent sync`。

> [!TIP]
> - **舊版檔案清理**：若從早於 1.0 的舊版 Prospec 升級，完成升級同步後可手動清理不再使用的舊版檔案與目錄：`GEMINI.md`、`.gemini/skills/`、`.codex/skills/`、`.github/copilot-instructions.md` 與 `.github/instructions/`。
> - **設定檔版本與觸發詞**：`.prospec.yaml` 的 `version` 會記錄專案上次升級的版本。若要自行補齊翻譯，請將 `prospec agent triggers` 的輸出存成檔案，翻譯各欄位值後執行 `prospec agent triggers --write <file>`，再執行 `prospec agent sync`。

## 升級至 2.15.0

先更新執行檔，再執行 `prospec upgrade`。`test_evidence` 有三個預設值改變，新版執行檔會套用到所有未設定這些 key 的專案。

**行為變更**　在 repository 模式下，除非 `exclude_knowledge` 設為 `false`，測試證據不再包含 Knowledge，只改 Knowledge 時不需要重新跑全套測試。若測試會讀取 Knowledge，請在記錄證據前於 `.prospec.yaml` 加入：

```yaml
test_evidence:
  exclude_knowledge: false
```

採用此設定時，只要輸入與命令不變，verify 會引用本 change 已認證的全套結果；設定 `reuse_full_run: false` 則每次都重跑。在 change 模式下，除非 `reuse_after_merge` 設為 `false`，新紀錄會帶有具名封存使用 `--merged` 所需的資料。

升級前記錄的測試證據需要重跑一次。只要 `.prospec.yaml` 有變動，既有證據就會過期，包括 `prospec upgrade` 寫入的版本號。在 repository 模式下未設定 `exclude_knowledge` 時，舊證據也會因不相容而被拒絕。請為每個進行中的 change 執行一次 `prospec check --record-tests --change <name>`。這些設定不改變實際執行的測試，也不取代 pre-merge CI。詳見[測試證據](../reference/configuration.zh-TW.md#測試證據)。

升級後執行 `prospec status` 與 `prospec check --strict`。

## 升級至 2.14.1

先將 CLI 升級至 2.14.1 以上，再執行 `prospec upgrade`。同步後的 Skills 會使用 `--from-backfill-draft` 在原目錄晉升已審閱的草稿。無須修改設定。

執行 `prospec status` 找出待審草稿。晉升前請審閱現有草稿並確認 feature slug。若晉升中斷，請依指示補齊缺少的內容。詳見 [Backfill 指南](./backfill.zh-TW.md)。

## 升級至 2.14.0

先更新執行檔，再執行 `prospec upgrade`。同步後的 Skills 需要 CLI 2.14.0 以上，才能記錄規劃方向並預覽批次封存。無須修改設定。

**相容性變更**　適用 plan 暫停時，`change tasks` 與 `change status tasks` 也會檢查方向授權和驗證狀態。既有有效版本簽核仍可沿用，其他情況請依 `prospec status` 的指引，先透過 `change direction` 確認方向，再驗證實選方案。原先先送稽核或直接前進的自動化腳本需配合調整。

執行 `prospec status` 接續進行中的 change。預設每次 plan 或 tasks 完整稽核後可自動確認一次。若達上限仍有必要修正項目，請先與開發者逐項確認，再提交下一份報告。只有 review merge 接受範圍限定的測試結果。完成實作與驗證仍需完整測試。

封存前，若 `metadata.yaml`、`proposal.md`、`delta-spec.md` 或 `tasks.md` 為符號連結，請改用一般檔案。執行 `prospec archive --pending --dry-run` 預覽已驗證的 change。升級後執行 `prospec check --strict`。

## 升級至 2.13.0

先更新 binary，再執行 `prospec upgrade`。同步後的 Skills 需要 CLI 2.13.0 以上，才能記錄限定範圍的 plan 確認報告。無須修改設定。

若有進行中的 change，請執行 `prospec status` 並依照指示進行下一步。若缺少必要的 plan 或 tasks verifier 報告，請執行對應的 Skill，取得並記錄 PASS 或 WARN 後再前進。即使 `workflow.pause_at` 未要求人工簽核 plan，也適用這項規則。

檢查記錄審查或驗證證據的自動化指令碼。`prospec check --record-review` 現在要求最近一次 `prospec review merge` 通過，且符合目前的輸入與 `review.md`。若有變動，請重新審查。用 `prospec verify record` 記錄評級並進入 `verified`。即使使用 `--allow-incomplete`，封存前仍須處理待決的 escalation，若上次評級低於 A，請重新驗證並取得 S 或 A。升級後執行 `prospec check --strict`。

## 升級至 2.12.0

先更新 binary，再執行 `prospec upgrade`：同步後的 Skills 要求 CLI 2.12.0 以上，支援 repository 測試佇列與 `prospec exclusive`。

同一個 repository 的完整測試現在跨所有 worktree 輪流執行。`prospec check --record-tests` 會等候執行權；更新後的測試執行指引要求 agent 以 `prospec exclusive -- <command>` 執行其他完整測試。佇列持續忙碌時，入口以 exit code 75 結束，不執行任何東西，也不寫入 `metadata.yaml`；請重新執行同一個指令。兩個選用設定鍵可調整等待：`tech_stack.test_queue_wait_ms`（預設 60 秒）與 `tech_stack.test_queue_lease_ms`（預設 5 分鐘）。仍使用舊版 CLI 的 worktree 不會排隊。中斷執行與平台限制見[測試佇列](../reference/cli-reference.zh-TW.md#測試佇列)。

新增選用設定 `knowledge.size_ratchet`。設定 `size_ratchet.base`（例如 `origin/main`）後，超出預算且比 merge-base 時更大的 L1/L2 Knowledge 檔會讓 `knowledge-size` FAIL，`prospec check --strict` 因此以非零值結束。未設定的專案行為不變。ratchet 需要完整的 git 歷史，CI 請以 `fetch-depth: 0` checkout。詳見[設定參考](../reference/configuration.zh-TW.md#knowledge-預算)。

`prospec check --init-ci` 現在產生兩個 workflow：`prospec-check.yml` 以唯讀權限執行並上傳報告，`prospec-check-comment.yml` 在 `workflow_run` 時張貼 sticky PR 留言，因此從 fork 開的 pull request 也能收到。既有檔案一律不覆寫；已產生過的專案若要改用新流程，請刪除 `prospec-check.yml` 後重新執行 `prospec check --init-ci`。

升級後執行 `prospec status` 與 `prospec check --strict`。

## 升級至 2.11.0

先更新 binary，再執行 `prospec upgrade`：同步後的 Skills 要求 CLI 2.11.0 以上，支援以 git index 決定 evidence 成員，以及移除 design station 後的流程。

**Breaking：** design station 已退休。`prospec-design` skill、其 Generate／Extract 模式與 platform adapter、`prospec validate design-spec`、`DESIGN_REQUIRED` route code，以及 `prospec status` 路由中的 `design` station 皆已移除；`prospec agent sync` 會刪除已部署的 `prospec-design` skill 目錄。UI 變更改在 proposal 宣告可選的 `## Design Source`（設計工具連結、元件庫、AI 設計工具產物、prototype 路徑或截圖，或 `none`）；tasks 會排入由專案 `test_command` 執行的視覺回歸測試，verify 的 design 維度則以該來源評估實作。請移除 `skill_triggers`／`skill_exclusions` 中的 `prospec-design` 鍵、`.prospec.yaml` 中不再使用的 `design:` 區塊，以及 Constitution `stations:`、playbook `**Stations**` 或 `--station` 參數中的 `design`。進行中的變更保留原有檔案，但不再有任何 station 讀取 `design-spec.md`、`interaction-spec.md` 或 `## UI Scope`；請把設計來源移到 `## Design Source`；已有 `plan.md` 的變更，也要寫進該 plan 的 Technical Summary——standard 與 full scale 的 tasks 與 implement 從 `plan.md` 讀取 Design Source。

**Breaking：** `prospec measure`、其本機 session report、offline report、context projection 模式，以及 repo 的 `measure:tokens` script 已退休。請移除 scripts 與文件中對這些入口的呼叫。既有 reports 與 session logs 保持原狀。共用 token estimation、workflow-evaluation 成本計算，以及 startup dependency guard（`scripts/measure-startup-modules.ts`）維持既有行為。

完整 feature 退休時，deprecated Feature Specs 與退休 REQ 身分保留於原路徑。semantic graduation 將 feature 標為 `status: deprecated` 後，`prospec archive finalize` 可依完整 body 推導零計數，並刷新 product Feature Map；其他 status 維持正數變零拒收。若 product sync 被 declined，依回報原因修正後重跑 finalize；既有 curated feature-map entries 仍由 bootstrap no-clobber 保護。

**Breaking：** Knowledge freshness digest 與 review／test evidence 現在依 git index 決定成員，與 raw scan、README 骨架及 import 掃描一致。內容仍讀工作樹：indexed 檔案的修改與刪除不必 stage 就會影響 freshness／evidence；一般 untracked 檔案則在 `git add` 後才參與。Repository 子目錄專案同樣適用；submodule evidence 使用該 submodule 自己的 index 與工作樹內容。Delegation 與 work preservation 繼續保護未被 ignore 的 untracked 檔案。

執行 `prospec knowledge verify`、`prospec check --record-review` 或 `prospec check --record-tests` 前，先 stage 要交付的新檔，包含最後同步產生的新檔。不要為了記錄 evidence 而 stage 本機暫存檔。Index 成員與有效內容不變時，staging、commit 與 amend 保留 evidence；stage 新成員會改變 identity。

`source-v1` 與 `snapshot-v2` 版號維持不變。升級前曾計入未 ignore 的 untracked 檔案的模組 stamp 或 evidence，升級後可能過期一次；確認 Knowledge 後重新蓋章，或完成對應的實際 review／test 驗證並重新記錄即可恢復。記錄時沒有這類檔案、其餘條件相同的紀錄仍有效。

測試仍在工作樹執行。尚未 stage 的新檔可能影響測試結果，卻不在 evidence identity 內；若最後未加入 index，evidence 仍可能維持有效。Pre-merge CI 負責最終 committed-tree 驗證。Implement、knowledge-update、review 與 verify 的 stage 提示可減少此缺口，但不取代 CI。

Raw scan 與新模組 README 骨架現在列出 git index 成員。掃描或建立骨架前，先對新檔執行 `git add`；不在 index 內的 untracked 與 ignored 檔案不會被掃描。受追蹤的 `build/`、`dist/`、相依套件目錄、點開頭目錄及深度超過 10 層的檔案現在可被列出，仍受敏感檔案與設定的排除規則限制。不跟隨 symlink，也不展開 submodule gitlink。`knowledge init --depth` 只限制 Directory Tree 顯示，不限制檔案清單或模組偵測。骨架回報沒有 index 成員時，先加入檔案、刪除骨架，再重新執行；列檔失敗時，骨架保留空白 Key Files 並發出 warning，raw-scan 產生則失敗且不寫入輸出。

**Breaking：** 頂層 `exclude` 現在依 module path 規則讀取，不再使用 fast-glob 規則。不含 `*` 的 entry 是字面路徑，包括 brace、開頭 `!`、extglob 寫法、`?` 與 `[]`；結尾 `/` 排除子樹，`.` 排除全部。含 `*` 的 entry 原樣交給 git `:(glob)` 比對，開頭 `!` 與 extglob 寫法沒有 fast-glob 特殊意義。含 brace、`..` segment 或絕對路徑根的 glob 會被拒收，不排除任何檔案。要排除任意深度同名目錄的內容，把 `**/name` 改為 `**/name/**`；brace alternatives 則展開為多筆 entry。模組與排除 glob 分別正向列出，再扣除排除集合。`unsupported-module-path` 現在也回報被拒收的 `exclude` entry，module map 缺席或無法讀取時仍檢查 config entries。

`import-direction` 現在從 drift inventory 以相同列檔規則選取來源。不再掃描 index 外的 untracked 或 ignored 檔案，會掃描受追蹤的點開頭目錄與深度超過 10 層的檔案，並首次套用頂層 `exclude`。Module glob 也依 git `:(glob)` 判讀：把 `**/seg` 改為 `**/seg/**`，絕對路徑 glob 會被拒收。模組歸屬與 import specifier 解析保留既有規則；來源集合改變仍可能改變回報的 edges。Inventory 的既有限制仍適用：skip-worktree／sparse checkout、unmerged entries，或無法以 UTF-8 無損解碼的檔名，都會使 import 來源 unavailable，check 回報 skipped。Raw scan 與骨架的直接 index 列檔則略過無法解碼的檔名、對 unmerged 路徑去重，仍只接受工作樹中的一般檔案。

**Breaking：** `prospec` CLI 現在需要 git。除了 `--version`、`--help`、`help`、`print-template` 與 `config`，每個指令執行前都會確認專案目錄（有指定 `--cwd` 時為該目錄）位於 git work tree 內，repository 的子目錄也可以。不符合時以結束碼 1 結束、不寫任何檔案，訊息會指出原因：

- *git was not found on PATH*：安裝 git。
- *… is not inside a git work tree*：在專案根目錄執行 `git init`，或修正 git 回報的錯誤（例如 `safe.directory` 拒絕）。
- *git cannot run*：修復 git 安裝，直到 `git --version` 可以成功執行。

沒有 `.prospec.yaml` 的目錄仍會先回報缺少設定檔。

**Breaking：** `paths.base_dir` 現在限定在專案本地的 artifact 目錄內，`knowledge.base_path` 也不再能設定：Knowledge 目錄固定為 `{paths.base_dir}/ai-knowledge`。符合下列任一情況時，讀取 `.prospec.yaml` 的指令會以 `Config validation failed` 錯誤停止，並指出欄位：

- `paths.base_dir` 不是 `.prospec.yaml` 旁的單層目錄名稱，例如 `.`、`..`、`../shared`、`docs/prospec`、`prospec/` 或絕對路徑；
- `knowledge.base_path` 設為 `{paths.base_dir}/ai-knowledge` 以外的值，例如 `prospec/kb` 或 `docs/kb`；
- `paths.base_dir`、`{paths.base_dir}/specs` 或 `{paths.base_dir}/ai-knowledge` 是 symlink 或一般檔案。

`prospec status` 是例外：它仍會列出各個 change 與下一步，但不使用設定的路徑。`prospec upgrade` 會自行處理 `knowledge.base_path`，見步驟 3。`prospec upgrade` 會在寫入任何檔案前拒絕，因此請先修正設定：

1. 把 artifact 目錄移到 `.prospec.yaml` 旁的單層資料夾（例如 `git mv docs/prospec prospec`），並把 `paths.base_dir` 設為該名稱。
2. 把 symlink 目錄換成它指向的實際目錄。
3. 執行 `prospec upgrade`。`knowledge.base_path` 指向其他目錄時，它會在寫入任何檔案前停止並印出步驟：把 Knowledge 檔案移到 `{paths.base_dir}/ai-knowledge`（已存在時合併；兩者是同一目錄或舊路徑已不存在時略過），並刪除 `knowledge.base_path`。值恰為 `{paths.base_dir}/ai-knowledge` 時仍接受，因此先前 `prospec init` 寫出的設定可以照常使用，upgrade 報告會提示刪除。
4. 完成上述步驟後再次執行 `prospec upgrade`；其中的 agent sync 會以新路徑重寫產生的 entry 檔案。

`prospec init` 會持續詢問 artifacts 目錄，直到輸入的是單層目錄名稱，且不再寫出 `knowledge.base_path`。

`module-map.yaml` 的模組路徑現在以同一套規則交給 git。不含 `*` 的 path 是字面路徑；解析為專案根（`.`、`./`、`src/..`）時涵蓋整個專案，因此涵蓋整個專案的模組可以用 `prospec knowledge verify` 蓋章。含 `*` 的 path 是 git 以 `:(glob)` 比對的 glob：`*` 只匹配單一目錄層，`**/` 也匹配頂層。

**Breaking：** 涵蓋範圍改變的 glob 會判為 stale 一次。包括下方有更深層檔案的單獨 `*`——`dir/*.ts`，以及專案根的 `*` 或 `*.ts`，現在只涵蓋頂層檔案（要涵蓋整個專案請寫 `.` 或 `**`）——和以 `**/` 開頭且頂層有同名目錄的 glob（`**/name/**`）。確認 README 後，以 `prospec knowledge verify` 重新蓋章。在 glob 中 `[` 開始一個字元類別：字面的方括號請寫 `[[]`。不含 `*` 的 path 是字面路徑，所以 `app/[id]` 指的就是該目錄，`src/?.ts` 也不是萬用字元。

`prospec check` 會對無法照寫法讀取的 path 回報 `unsupported-module-path`（WARN）——位於專案外、以 `:` 開頭，或含 brace、`..` segment、絕對路徑的 glob——並建議改寫方式。這類模組 path 不影響新鮮度，因此在改寫前，蓋章不涵蓋它底下的任何檔案。`knowledge.generated_artifacts` 以同一套規則讀取，被拒收的 pattern 不排除任何檔案。generated pattern 中的單獨 `*` 也不再涵蓋更深層的檔案：`src/gen/*.ts` 不再排除 `src/gen/sub/*.ts`，因此在 pattern 改寫為 `src/gen/**` 前，每次重新產生都會讓模組判為 stale。解析到專案外的 `.prospec.yaml`（例如指向共用檔案的 symlink）不受支援：這個 check 會回報 skipped，不讀取它。

commit 時間欄位改由每個 path group 各自的 `git log -1` 回答。專案根模組的 `last_src_commit` 也會隨重新蓋章的 commit 前進；這些欄位只供報告，新鮮度仍以 digest 判定。

專案命令現在會在 stderr 警告 `.prospec.yaml` 中的未知欄位名稱（見[設定參考](../reference/configuration.zh-TW.md)）。舊版 `prospec init` 寫入的設定可能含有 `tech_stack.source`；`prospec upgrade` 會連同其他巢狀位置的未知欄位一起移除，升級後即不再警告。最外層的額外欄位會保留，警告會持續到你更名或移除為止。

## 升級至 2.10.0

先更新 binary，再執行 `prospec upgrade`：同步後的 Skills 要求 CLI 2.10.0 以上，支援以 source digest 判定 Knowledge 新鮮度，以及在 review 前同步 Knowledge。

**Breaking：** Knowledge 新鮮度改以各模組原始碼內容的 digest 判定，不再比較 commit 日期，因此同一天的後續 commit 或以 merge 併入的舊分支不會再被判為新鮮。升級後，`module-map.yaml` 中沒有 `source_digest` 的模組都會判為 stale：`knowledge-health` 發出 WARN，涉及該模組的 change 會停在 Knowledge 同步 gate，直到重新蓋章。

請逐一確認每個模組的 README 仍符合原始碼，再執行 `prospec knowledge verify <module>`；它會在 `last_verified` 旁記錄 `source_digest`。務必在確認後才重新蓋章——蓋章代表知識已經檢查過。shallow clone 現在改以 digest 判定，不再 skipped，報告中的 commit 時間欄位為 null。

在最後一次測試紀錄與 review baseline 前完成 Knowledge 更新。standard 路徑現在為 implement → knowledge-update → review → verify → archive；proven backfill 則在 promote 後、verify 前準備 Knowledge。

升級後執行 `prospec status` 與 `prospec check --strict`。

## 升級至 2.9.0

先更新 binary，再執行 `prospec upgrade`：同步後的 Skills 要求 CLI 2.9.0 以上，包含可設定的測試 timeout 與 repository 內的 directory-symlink evidence 支援。維持既有行為不需要修改設定。

若測試需要超過預設的 900,000 ms（15 分鐘），可選擇在 `.prospec.yaml` 設定 `tech_stack.test_timeout_ms`，值須為不超過 2,147,483,647 ms 的正整數。當 test command 可解析時，無效值會記錄為 unprovable attempt，且不執行測試。修改 timeout 會使先前的測試證據過期；須重新執行 `prospec check --record-tests`。詳見[設定參考](../reference/configuration.zh-TW.md)。

`init` 與完整的 `agent sync` 現在會維護帶標記的 `.gitignore` 區塊，涵蓋本機 artifacts 與產生的 Skills。區塊外的內容會保留；若警告其他 ignore 規則仍隱藏 Skill，請檢查該規則。`agent sync --cli <name>` 不會更新此區塊。

升級後執行 `prospec status` 與 `prospec check --strict`。

## 升級至 2.8.0

先更新 binary，再執行 `prospec upgrade`：同步後的 Skills 要求 CLI 2.8.0 以上，以支援明確的 related-module scope。不需要修改設定。

建立 Story 不再依 keyword 推測模組。呼叫端腳本須傳入 `--related-module <module>`（可重複），或在判定沒有相關模組時傳入 `--no-related-modules`。兩者皆未提供時，CLI 會在寫入 artifacts 前拒絕建立。

既有 change 若缺少 `related_modules` 宣告，仍可讀取，但會阻擋 knowledge-sync 與 archive。使用 `prospec change related-modules <modules...> --change <name>` 宣告完整 scope，或在判定沒有相關模組後使用 `prospec change related-modules --no-related-modules --change <name>`。此指令會取代整份清單；明確空清單代表 none，缺少宣告代表 unknown。獨立的 requirement-based gates 仍然適用。

無法歸屬模組的 auto-draft groups 現在會失敗，且不建立 scaffold。判定 scope 後明確建立；已歸屬的 groups 照常處理。指令契約見[變更管理](../reference/cli-reference.zh-TW.md#變更管理命令)。

升級後執行 `prospec status` 與 `prospec check --strict`。

## 升級至 2.7.0

先更新 binary，再執行 `prospec upgrade`：同步後的 Skills 現在要求 CLI 2.7.0 以上，以支援測試證據認證契約。維持既有行為不需要修改設定。

若測試不讀取 AI Knowledge，可選擇在 `.prospec.yaml` 加入：

```yaml
test_evidence:
  exclude_knowledge: true
```

先依新 policy 記錄一次成功測試，之後僅修改 Knowledge 時才能重用相容證據；policy、設定、命令或其他測試輸入改變時，必須重新執行。明確執行 `prospec check --record-tests --change <name>` 不會重用已認證的證據。Review 與 pre-merge CI 照常執行。設定條件與路徑限制詳見[設定參考](../reference/configuration.zh-TW.md)；證據流程見 [CLI 參考](../reference/cli-reference.zh-TW.md)。

升級後執行 `prospec status` 與 `prospec check --strict`。

## 升級至 2.6.0

先更新 binary，再執行 `prospec upgrade` 同步 delegation guidance。不需要遷移設定。

新的 delegation tickets 使用 V2，允許限定範圍的 sibling worktree branch 與 stash 活動。既有 V1 tickets 仍可讀取，並維持精確比較。舊 CLI 不保證能讀取 V2 tickets；共用新的 delegation state 前，先協調 CLI 版本。Protected 或 unreadable differences 仍需檢查，復原仍由人類明確決定。Policy 與 endpoint detection 限制見 [Delegation commands](../reference/cli-reference.zh-TW.md)。

升級後執行 `prospec status` 與 `prospec check --strict`。

## 升級至 2.5.0

先更新 binary，再執行 `prospec upgrade`，讓同步後的 Skills 可使用新的 `history` commands。不需要遷移設定。

Linked worktree 產生的 archive 與 abandoned bundles 現在存於 main worktree 的對應專案。Active changes、設定、Feature Specs 與 Knowledge 仍留在來源專案。移除含有舊版本機歷史的 worktree 前，先檢查並匯入：

```bash
prospec history paths --json
prospec history import --from /path/to/source-project --dry-run
prospec history import --from /path/to/source-project
```

Import 保留來源 bundles；移除來源 worktree 前，先處理回報的衝突或失敗。在移除原始來源專案前，於該專案完成 `prospec archive finalize <name> --bundle <archiveIdentity>`。自訂 scripts 必須使用 CLI 回傳的路徑與 identity，不要自行重建目前 worktree 下的路徑。Main worktree 儲存不等於 repository 或 Git objects 的備份。支援的拓撲與失敗回報見 [History commands](../reference/cli-reference.zh-TW.md)。

升級後執行 `prospec status` 與 `prospec check --strict`。

## 2.0 新功能

Prospec 2.0 把 SDD 從一串引導步驟，提升為**受 gate 管理、可恢復的 pipeline**：Skills 保留判斷面，CLI 則負責狀態轉換、evidence 與 spec landing。

| 能力 | 2.0 的改變 |
|------|------------|
| **更強的規劃** | 獨立的 architecture verifier 與 task verifier 會在 implementation 前檢查 layering、blast radius、reuse、REQ traceability、task ordering 與 TDD closure。數字驗收目標須有量測 baseline；未達標的 gap 須說明達標機制與預估改善量。Full-scale plan 可比較多個 architecture candidates；standard plan 必須說明 simpler alternative。 |
| **受 gate 管理、可恢復的執行** | `prospec status` 會路由下一個 station，以 canonical Skill 身分作為 action、解析後的 skill 檔案作為 fallback，並列出 entry gate。每次 station transition 都重新載入指示——agent registry 宣告該 host 具備 skill 機制時就以該機制載入，其餘 host 一律讀檔；會改變狀態的 command 對非法 transition 直接拒絕，不再只靠 prose 約束；`implemented` 與每次 `review merge` 都要求由 `prospec check --record-tests` 記錄的 fresh green 測試 attempt（沒有測試命令的專案或已證明的 backfill 以 `tests: not-adjudicated` WARN 放行）。Design 是條件式 station、Knowledge Update 成為正式 station，quick/backfill 路徑也明確分開。最新 grade 為 B/C/D 的 `verified` change 會被導回 verify，recorded verifier 結果為 FAIL 的 plan／tasks 站會被導回該站。Archive 與 verify 的 gate 以單一 change 為對象裁決：sibling change 缺少的 evidence 不會擋住 target（共用的 whole-tree evidence digest 仍會） |
| **有界重試與 escalation** | Planning、review 與 verify 共用 lifetime escalation history。重複的 pending event 提供 re-scope、abandon 或 break-glass；只有明確的人類理由能授權該事件與 station 的一次新 attempt。Accepted replay 不重耗授權、測試 gate 獨立，status／verify／archive 在 PASS 後仍保留 override 理由。 |
| **會自我修正的品質迴圈** | Drift 可建立有界的 follow-up draft；review 使用 fresh-context verifier loop 與 circuit breaker；Verify 記錄 judgment provenance；Archive 在改 trust zone 前檢查 requirement landing fidelity。反覆出現的 correction 可走 human-approved learning pipeline 晉升。 |

### 從 1.3 升級

既有的 1.3 專案依下列順序升級：

1. 把 standalone binary（或 pinned GitHub devDependency）更新到 2.0。
2. 在專案內執行 `prospec upgrade`。CLI 會記錄 installed version、重新同步 agent assets、刷新 deterministic scan、只建立缺少的 init docs，並回報 format/trigger gaps。
3. 依你的 host 語法明確呼叫 bare identity `prospec-upgrade`。逐項審閱並核可 curated-document migration；使用者撰寫的內容不會被靜默覆寫。
4. 恢復工作前，確認下列 behavior boundaries：
   - 明確呼叫 Skill 的語法由 host 決定（Claude Code 與 Copilot 使用 `/`、Codex 使用 `$`、Antigravity 使用 bare name 或 Skills browser）；共用 prose 與 automation 一律使用 bare `prospec-<name>` identity。
   - Lifecycle commands 現在會強制更多 entry gates，可能拒絕 1.3 曾接受的 shortcut。請用 `prospec status` 當恢復點，不要手動編輯 lifecycle metadata。
   - 標準 post-Verify 路徑改為 `verify → knowledge-update → archive`；Knowledge changes 與 feature commit 一起提交，Feature Specs 仍在 Archive 才畢業。
   - L1 Knowledge entry point 是 `{base_dir}/index.md`。若專案仍只依賴 legacy `ai-knowledge/_index.md`，請先把 authored content 保留到 root index，再移除 orphaned file；已退役的 compatibility branch 不再代為搬移。
5. 執行 `prospec status` 與 `prospec check --strict`，處理新 gate 揭露的失敗，再從 CLI 回報的 station 繼續。

Major version 表示 **workflow contract 有相容性邊界**，不是要求重寫產品程式碼或現有 Markdown specs。Upgrade path 會保留既有 project choices，且 judgment-based 文件修改都先詢問；需特別規劃的是更嚴格的拒絕行為與 host invocation syntax。

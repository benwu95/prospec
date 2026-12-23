# Prospec 設定參考
[English](./configuration.md) • [文件](../README.zh-TW.md) • [CLI 參考](./cli-reference.zh-TW.md)

透過專案根目錄的 `.prospec.yaml` 設定 Prospec。下列表格涵蓋所有支援欄位，只有 `project.name` 必填。預設值表示省略欄位時的 runtime 行為，不代表初始化命令寫入的範例值。`prospec config example` 會輸出完整的 YAML 註解參考；命令用法見[基礎設施命令](./cli-reference.zh-TW.md#基礎設施命令)。

專案命令會檢查設定最外層，以及 `project`、`tech_stack`、`paths`、`test_evidence`、`knowledge`、`knowledge.token_budget`、`workflow` 中未定義的欄位名稱，並顯示警告；不會只因這項警告就中止命令。最外層的額外欄位仍接受並保留，巢狀位置的未知欄位則會從解析後的設定移除。這項檢查不會檢查 `skill_triggers`、`skill_exclusions` 中自訂的名稱，也不會檢查 `test_timeout_ms`、`pause_at`、`always_escalate` 的值內部，或繼續檢查未知欄位底下的內容。

每則警告會指出完整欄位路徑，不顯示設定值。若可能是拼字錯誤，Prospec 只會從同一設定區段中建議最接近、且沒有並列候選的合法名稱；拼字比較區分大小寫，最多允許兩次字元新增、刪除或替換（Levenshtein distance ≤2）。沒有符合條件的名稱時，只顯示未知欄位警告。這項檢查本身不會更名欄位或改寫 YAML 檔案；警告後會提示更名或移除這些欄位。`prospec upgrade` 會改寫設定並移除巢狀位置的未知欄位，最外層的額外欄位則保留。

命令通過必要的執行前檢查後，會針對目標目錄的設定檢查一次欄位名稱。警告寫入 stderr，使用 `--quiet` 時也一樣；`--json` 不另外輸出這些警告文字，MCP 的 stdout 則留給通訊協定。`init`、`config example`、`print-template`、help 與 version 不檢查未知欄位；`quickstart` 會在設定已存在時檢查。無法讀取設定或解析 YAML 時，略過這項警告檢查，由命令照原本方式處理錯誤。這項檢查只查看欄位名稱，設定是否合法、檔案路徑是否正確，仍由命令原本的檢查負責；程式直接呼叫 `readConfig` 或 `validateConfig` 時不會印出警告。

## 專案與路徑

| 欄位 | 型別 | 預設／必填 | 說明 |
| --- | --- | --- | --- |
| `version` | string | 未設定 | `prospec init` 或 `prospec upgrade` 最後寫入的版本。舊值 `"1.0"` 視為過期版本，不代表目前版本。 |
| `project.name` | string | 必填 | 專案名稱。 |
| `paths.base_dir` | string | `prospec` | Constitution、index、specs 與 Knowledge 目錄（`{paths.base_dir}/ai-knowledge`）的 artifact root。必須是 `.prospec.yaml` 旁的單層目錄名稱：不能是空字串、`.` 或 `..`，也不能含 `/`、`\`、NUL 或磁碟機字首（例如 `C:`）。它與 `{paths.base_dir}/specs`、`{paths.base_dir}/ai-knowledge` 存在時都必須是一般目錄，不能是 symlink。 |
| `exclude` | string[] | `[]` | Raw scan、新模組 README 骨架與 import 掃描額外排除的專案檔案，依 module path 規則判讀；內建敏感檔案排除規則仍適用。 |

專案列檔以 git index 成員為起點；掃描前先以 `git add` 加入新檔。不在 index 內的 untracked 與 ignored 檔案不會列出，但受追蹤的相依套件／建置檔案、點開頭目錄與深層檔案可被列出。不跟隨 symlink，也不展開 submodule gitlink。環境變數檔、credentials、secrets、keys、certificates 等敏感 patterns 一律排除；將 `exclude` 設為空陣列不會停用這些規則。受追蹤的專案檔案不再自動套用相依套件／建置目錄排除。

每筆 `exclude` 依 module path 規則判讀：不含 `*` 時為字面路徑（包括 `?`、`[]`、brace、開頭 `!` 與 extglob 寫法），結尾 `/` 排除子樹，`.` 排除全部。含 `*` 時原樣交給 git `:(glob)`：`*` 限於單一目錄層，`**/` 匹配任意層目錄。開頭 `!` 與 extglob 寫法沒有 fast-glob 特殊意義。要排除目錄子樹，把 `**/name` 改為 `**/name/**`。含 brace、`..` segment 或絕對路徑根的 glob 被拒收，由 `unsupported-module-path` 回報，不排除任何檔案。模組與排除 glob 分別正向列出，再扣除排除集合。

## Tech stack 與測試命令

| 欄位 | 型別 | 預設／必填 | 說明 |
| --- | --- | --- | --- |
| `tech_stack.language` | string | 自動偵測，或未設定 | 覆寫偵測出的專案語言。 |
| `tech_stack.framework` | string | 自動偵測，或未設定 | 覆寫偵測出的 framework。 |
| `tech_stack.package_manager` | string | 自動偵測，或未設定 | 覆寫偵測出的 package manager。 |
| `tech_stack.test_command` | string | 依專案設定與 manifests 解析 | `prospec check --record-tests` 執行的命令；解析順序與平台限制見下方。 |
| `tech_stack.test_timeout_ms` | integer | `900000`（15 分鐘） | 該命令的執行時間上限，也適用於 `prospec exclusive` 執行的命令，範圍 1～2147483647 毫秒。有可解析的 test command 且值不合法時，`--record-tests` 不執行測試，並記錄指出此鍵的 unprovable attempt。修改此值會使已記錄的測試證據過時，需重新執行 `--record-tests`。 |
| `tech_stack.test_queue_wait_ms` | integer | `60000`（1 分鐘） | `--record-tests` 或 `prospec exclusive` 等待 repository [測試佇列](./cli-reference.zh-TW.md#測試佇列)的時間上限，範圍 0～2147483647 毫秒；逾時以 exit code 75 結束且不執行任何命令，0 表示不等待。值不合法時在執行任何命令前拒絕。 |
| `tech_stack.test_queue_lease_ms` | integer | `300000`（5 分鐘） | 等待中的號碼在最後一次輪詢後保留順位的時間，範圍 30000～2147483647 毫秒。在此期間內重新執行同一個命令可沿用原號碼。值不合法時在執行任何命令前拒絕。 |

非空白的 `test_command` 優先。否則，若已設定 `package_manager` 且 `package.json` 宣告 test script，使用 `<package_manager> test`。若仍無可用命令，Prospec 會從 Rust、Python、Go、Node.js 或 Makefile manifests 偵測。無法取得命令時，test runner 回報 skip。

命令不經 shell 執行，不支援 pipes、`&&` 或重新導向。Windows 也不支援 `.cmd` 與 `.bat` shims，包括一般的 `pnpm` shim；依測試套件選用不需 shell 與 shim 的呼叫方式，例如 `node --test`。Runner 對這類 Windows shim 呼叫回報 skip 並附原因。記錄與重用規則見[審查與測試證據](./cli-reference.zh-TW.md#審查與測試證據)。

## Agents 與語言

| 欄位 | 型別 | 預設／必填 | 說明 |
| --- | --- | --- | --- |
| `agents` | string[] | `[]` | 要產生設定的 agents：`claude`、`codex`、`copilot`、`antigravity`。 |
| `artifact_language` | string | `English` | Change artifacts 與其封存摘要的語言；空白值也採 English。 |
| `trust_zone_language` | string | `English` | AI Knowledge、`specs/features/`、`specs/product.md`、`index.md`、`README.md`、`CONSTITUTION.md` 的語言；空白值也採 English。 |

程式碼、識別字、technical terms 與 git commit messages 保持 English。若整份專案文件採同一語言，將兩個欄位設為相同值。Runtime 不會將 `artifact_language` 自動繼承到 `trust_zone_language`。

互動式 `prospec init` 只在 artifact language 非 English 時詢問 trust-zone language，並以該語言作為提問預設值。`--trust-zone-language` 可直接指定；CI 模式（`--agents`）若未指定此 flag，維持 English。Init 以相同語言與路徑集合產生 Constitution 的路徑範圍 Language Policy 與 agent entry config。Constitution 的 Description 偏離時，`prospec check` 回報 `language-policy-drift`。

## Knowledge

| 欄位 | 型別 | 預設／必填 | 說明 |
| --- | --- | --- | --- |
| `knowledge.base_path` | string | 未設定 | 已棄用、不可再設定：Knowledge 目錄固定為 `{paths.base_dir}/ai-knowledge`。請省略此欄位；值恰為 `{paths.base_dir}/ai-knowledge` 時仍接受，其他值一律拒絕。 |
| `knowledge.strategy` | string | `auto` | 模組拆分策略：`auto`、`architecture`、`domain` 或 `package`。 |
| `knowledge.additional_core_conventions` | string[] | `[]` | 額外預載為 L1 Core Conventions 的慣例檔案，路徑相對 Knowledge 目錄。 |
| `knowledge.generated_artifacts` | string[] | `[]` | 以專案根目錄為基準的 generated artifact patterns，排除於 Knowledge staleness（模組原始碼 digest 與 `last_src_commit`）。 |

將應與內建 Core Conventions 一起載入的共用 API 或安全規則加入 `additional_core_conventions`。`generated_artifacts` 標示 source tree 裡的建置輸出：這些檔案不計入模組的原始碼 digest，也不會移動 `last_src_commit`，因此單純重新產生 bundle 不會讓模組變成 stale。Prospec 不會從建置系統推導這份清單。每個項目的讀法與 `module-map.yaml` 的 path 相同：不含 `*` 時是字面路徑，含 `*` 時是 git 以 `:(glob)` 比對的 glob，其中 `*` 只匹配單一目錄層，`**/` 匹配任意層目錄。`prospec check` 以 `unsupported-module-path` 回報的 pattern 不排除任何檔案。

## Knowledge 預算

| 欄位 | 型別 | 預設／必填 | 說明 |
| --- | --- | --- | --- |
| `knowledge.token_budget.l1_per_file` | number | `1800` | 每個 L1 檔案的 token 上限，包含 `index.md` 與各 Core Convention。 |
| `knowledge.token_budget.l2_per_module` | number | `1000` | 每個 module README 或抽出的 sub-module 檔案的 token 上限。 |
| `knowledge.token_budget.readme_max_lines` | number | `100` | 每個 L2 模組檔案的行數上限。 |
| `knowledge.token_budget.spec_per_file` | number | `5000` | 每份 Feature Spec、spec slice 或 `product.md` 的 token 上限。 |
| `knowledge.token_budget.demand_knowledge_per_file` | number | `10000` | 每個 load-on-demand Knowledge 檔案的 token 上限，例如 lessons ledger 或 playbook。 |
| `knowledge.token_budget.headroom` | number | `0.85` | 開始觸發壓力訊號的預算比例；範圍為 `0`–`1`。 |
| `knowledge.size_ratchet.base` | string | 未設定（ratchet 關閉） | 比較基準的 git ref，例如 `origin/main`。設定後，已超標且比 `git merge-base <base> HEAD` 時更大的 L1 或 L2 檔，`knowledge-size` 會回報 FAIL。 |

`knowledge-size` 量測 agent 讀取的各個載入面。只覆寫需要調整的欄位，其餘沿用 shipped defaults。新初始化的專案沒有 `token_budget` 區塊。未設定 `size_ratchet` 時，檔案超標產生 WARN，不會造成建置失敗，也不影響 `--strict` 的 exit code。

設定 `size_ratchet` 後，既有的超標仍是 WARN；但已超標的 L1/L2 檔若比 merge-base 時更大，或在 merge-base 沒有對應版本（例如改名、未被追蹤或被 ignore 的檔案），會回報 FAIL，`--strict` 以非零結束。finding 會寫出 merge-base commit；在 merge-base 沒有對應版本的檔案會寫成「在 merge-base 不存在」，而不是「變大」。行尾不影響是否判為變大：比較時兩邊都會先去掉 carriage return，所以 `core.autocrlf` 不會讓內容未變的檔案 FAIL，也不會掩蓋真正的成長；只因 carriage return 才超出預算的檔案維持 WARN。finding 的 `actual` 仍是檔案的原始大小；當拿來和 `base_actual` 比較、去掉 carriage return 的大小與它不同時（例如 CRLF 檔的 token 數），finding 會另帶這個值作為 `ratchet_actual`，`prospec check` 會把這兩個值並列印出。這項檢查需要完整的 git 歷史：CI 請以 `fetch-depth: 0` checkout；shallow clone、不存在的 ref 或格式錯誤的 `size_ratchet` 都會讓檢查失敗，而不是默默略過 ratchet；finding 的修正提示依原因而定：格式錯誤時修正 `size_ratchet.base`，shallow clone 時取得完整歷史，找不到 merge-base 時修正 base 或取得完整歷史後重跑，git 本身無法讀取時在可讀取的 git 工作樹內重跑。檔案若在工作樹中本身是 symlink 或路徑經過 symlink、在 merge-base 的路徑經過 submodule 或 symlink 或在那裡不是一般檔案，或在 `core.ignorecase` 為 true 時有多個 index 路徑不分大小寫與它相符，就不比較：維持 WARN，finding 的 `ratchet_skipped` 會說明原因。因此整個放在 submodule 裡的知識庫不會受 ratchet 管控。`core.ignorecase` 設為 true 時，只改大小寫的目錄會以 git 記錄的路徑比較。在本機若 base ref 已過時，請先 `git fetch`，否則會以較舊的 merge-base 比較。在 delegation snapshot 中，`origin/*` 指的是主 repo 的本機 branch，因此要改為在主 repo 更新 base branch（例如在主 repo 執行 `git fetch origin main:main`）。同一個 change 調高 `token_budget` 也能讓 FAIL 消失；這類調高必須依預算覆寫的規則明確揭露。

一次 ratchet 的所有 Git 讀取共用 30 秒時限。符合批次條件的檔案以 `-Z` 讀取一次，需要 Git 2.42 以上。整批輸出上限為 256 MiB。checkout 屬性可能影響批次分界的檔案沿用逐檔讀取，仍使用同一時限。超過時限或批次失敗時，ratchet 會回報 environment FAIL。請用支援的 Git 版本，在可讀取的 git 工作樹內重跑。

每則 finding 會指出對應載入面的處理方式：縮減 L1 檔案或把細節移至所屬模組、抽出 L2 sub-module、將 Feature Spec 分割至 `specs/features/{feature}/`，或對治理檔案執行 `prospec-learn` 的 Staleness Sweep。封存變更會把正式化的 requirements 加入 Feature Specs；抽出的各 slice 仍適用相同的 `spec_per_file` 預算。

Skill 與 reference 預算隨 Prospec 版本提供：**每個 skill 為 12,500 tokens**，**每個 reference 為 4,000 tokens**。它們不是專案設定；覆寫 `skill_per_file` 與 `reference_per_file` 不會生效，`unjustified-budget-override` 會要求移除。只有持有 skill template source 的 authoring 專案會量測它們，並檢查每份已部署的 `SKILL.md` 與 reference，包含手寫 skills。單純使用生成 skills 的專案無法處理這些 findings，因此不列入評定。Skill findings 建議抽出各階段 references；reference findings 建議依階段拆分，或將少用內容移回所屬 skill。

## 測試證據

| 欄位 | 型別 | 預設／必填 | 說明 |
| --- | --- | --- | --- |
| `test_evidence.scope` | string | `repository` | 控制 review 與測試證據的輸入範圍。可選 `repository` 或 `change`。 |
| `test_evidence.exclude_knowledge` | boolean | `repository` 模式為 `true` | 測試輸入不含 Knowledge，只改 Knowledge 時既有的測試證據仍有效。測試會讀取 Knowledge 時請設為 `false`。只影響測試；`change` 模式不接受 `true`。 |
| `test_evidence.base` | string | 僅 `change` 模式可用且必填 | 指向 commit 的完整直接 ref，位於 `refs/heads/` 或 `refs/remotes/` 下。 |
| `test_evidence.dependencies` | string[] | 僅 `change` 模式可用，預設 `[]` | 以專案相對 POSIX 路徑逐一列出 git index 內的共用檔案。不可使用 glob、目錄或 Prospec 工作流程記錄檔。 |
| `test_evidence.scoped_command` | string | 不設定 | 只跑變更影響到的測試的指令。`prospec check --record-tests --scoped` 會執行它並記錄 `tier: scoped`，`prospec review merge` 接受這筆紀錄。`implemented`、`test-provenance` 與 verify 仍要求以 `tech_stack.test_command` 跑全套。設定時不可為空字串。 |
| `test_evidence.reuse_full_run` | boolean | `true` | 在 repository 模式且 `exclude_knowledge: false` 時，若輸入（包含 Knowledge）和解析出的命令都不變，verify 可直接引用本 change 已認證的全套結果。若要每次都重跑，須同時將此 key 與 `exclude_knowledge` 設為 `false`。局部測試不符合條件。 |
| `test_evidence.reuse_after_merge` | boolean | `true` | 僅 `change` 模式適用。啟用期間記錄的證據，歸檔時可用 `--merged` 分別檢查 review 與全套測試是否仍有效。設為 `false` 可關閉。 |

在兩種 scope 下，只有明確指定 `--scoped` 才會執行局部測試。局部測試使用相同的測試佇列及同一筆 `test_attempt`／`test_provenance`。即使局部測試通過並取代了先前的全套失敗紀錄，仍須以可解析的 `tech_stack.test_command` 通過全套測試才能完成 verify。

在 repository 模式且 `exclude_knowledge: false` 時，測試證據沿用 `snapshot-v2` 身分，`reuse_full_run` 不寫入任何新欄位。最新的全套 attempt 與 provenance 相連、日期相同，且紀錄的、執行的與目前解析出的命令都相同時，通過的閘門會另外回報 `test_policy: {version: 1, reuse: "full-run"}`。`.prospec.yaml` 本身也是 repository 輸入，所以更改這個 key 會讓既有紀錄過期——切換後的第一次 verify 仍會跑全套。紀錄不包含工具鏈版本（Node、全域工具）。這些改變後請以 `--record-tests` 重跑，pre-merge CI 也照常執行。

在 repository 模式下，除非 `exclude_knowledge` 設為 `false`，測試輸入不含 `{paths.base_dir}/ai-knowledge`，只改 Knowledge 時可重用測試結果。既存的上層目錄須為可讀取的一般目錄，不能是 symlink。路徑不安全或無法確認時，CLI 會拒絕認證；未設定此 key 且整個儲存庫的輸入仍可認證時，拒絕原因會指出可改設 `exclude_knowledge: false`。Review 仍涵蓋 Knowledge。

測試會讀取 Knowledge 時，請設定 `exclude_knowledge: false`。測試證據會涵蓋整個儲存庫的輸入，Knowledge 變更後需要重新跑全套。兩種設定都不改變實際執行的測試，也不取代 pre-merge CI。

若要依 change 限定兩種證據的範圍，請改用下列設定，並填入專案實際的基準與共用檔案。

```yaml
test_evidence:
  scope: change
  base: refs/remotes/origin/main
  dependencies: [package.json]
```

請使用完整 Git 歷史，確保 `HEAD` 和 `base` 有唯一的 merge base。同一工作樹的所有 change 共用從該基準到工作樹的 Git diff。Prospec 會再納入目標明確宣告的 `related_modules` 路徑與上述相依檔案。沒有相關模組時請明示 `[]`。若無法確認範圍或找不到相依檔案，CLI 不會認證。

若要在 Git merge 後歸檔，除非 `reuse_after_merge` 設為 `false`，在 change 模式記錄的證據已帶有歸檔所需的資料。有效 diff 非空時，符合條件的 review 與全套測試各自記錄 `merge_proof`。沒有這份資料的舊紀錄無法追補。只有具名歸檔搭配 `--merged <name>=<full-oid>` 才會使用證明。一般檢查與 repository 模式維持原判定。

確認解析出的命令會執行全套測試。範圍外未宣告的輸入可能影響測試結果，卻不會使證據失效。範圍、設定內容或選取的輸入改變後，請重新驗證。不論 `reuse_full_run` 的設定為何，`scope: change` 都使用自己的重用政策。所有模式都只能重用目標已認證的全套測試結果。明確執行 `--record-tests` 不會重用結果，較新的失敗或未完成紀錄也不會恢復舊 PASS。請維持完整的驗證上下文、Knowledge 檢查與文件審查，並獨立執行完整的 pre-merge CI。詳見 [CLI 證據參考](./cli-reference.zh-TW.md#審查與測試證據)。

## Workflow

| 欄位 | 型別 | 預設／必填 | 說明 |
| --- | --- | --- | --- |
| `workflow.max_station_retries` | number | `3` | 站點連續 recovery failures 達上限時升級至人工處理；非正數或非整數回退為 3。 |
| `workflow.max_verifier_confirmations` | integer | `1` | 每個變更分別計算 plan 和 tasks 每次完整稽核後的自動確認上限。請填正的安全整數。無效值會觸發診斷並回退為 1。 |
| `workflow.max_full_lens_rounds` | integer | `2` | 每個 review 迴圈從第一輪起必須採 full review 的輪數。僅接受 1–5 的整數。 |
| `workflow.pause_at` | string[] | `[]`，另依 Premise 加入暫停 | 需要人工 sign-off 的站點；目前只有 `plan`，適用 `standard` 與 `full` 變更。 |
| `workflow.always_escalate` | string[] | `[re-scope, break-glass-override, breaking-change]` | 一般性委派不代為決定的決策類別；`[]` 停用此清單。 |

依預設設定，若流程進入第 1、2 輪，都必須採 full review，最早第 3 輪才可使用 `prospec review merge --focus`。後續輪次仍預設採 full review。通過審查可提前結束。設為 5 時，五輪上限內一律採 full review。

Retry 上限適用於 verify 未達門檻，以及 plan/tasks verifier 發現 flaws。設定 `pause_at: [plan]` 後，流程會在驗證前暫停，等候開發者選定候選方案。若 `standard` 沒有正式候選方案，則在檢視既有作法後核准方向。沒有環境變數覆寫時，verified Premise 為 `ai-proposed` 的變更即使未設定 `pause_at` 或設為空陣列，仍在 plan 暫停。

直接執行 `prospec change tasks` 或 `prospec change status tasks` 也會檢查方向授權與驗證狀態。離開 plan 或 tasks 前，須記錄 verifier 的 PASS 或 WARN，且沒有待確認的必修項目。設定 `max_verifier_confirmations: 2` 時，每站可自動確認兩次。若第二次確認回報 WARN 並列出新必修項目，先處理尚待解決的 escalation 或方向選擇。之後即使停用例行暫停，`prospec status` 仍會顯示 `AWAITING_HUMAN_VERIFIER_DECISION`。若回報 FLAWS，則依完整稽核的重試規則處理。重送已受理的報告不增加輪次。純建議不觸發此停點。

`PROSPEC_PAUSE_AT` 一旦設定即單獨決定結果，站點名稱以逗號分隔。空值或 `none` 會停用例行暫停，重大待決事項仍須處理；Windows shell 會移除空值變數，因此使用 `none`。非法 pause 值會報錯。若 `.prospec.yaml` 存在但無法讀取或解析為 YAML，會保守採用暫停，並由 `prospec status` 揭露；其他欄位的驗證錯誤不會阻止讀取 `workflow.pause_at`。

`always_escalate` 將列出的決策保留給使用者，除非使用者已明確指定該項變更。`breaking-change` 指移除或縮小正式 requirement 承諾的行為，例如 delta-spec 的 REMOVED entry 或 Dropped bullet。非法類別會報錯。`AWAITING_HUMAN_PLAN_SIGNOFF` route 會列出目前生效的類別。

## 學習門檻

| 欄位 | 型別 | 預設／必填 | 說明 |
| --- | --- | --- | --- |
| `learn.thresholds.frequency` | number | `3` | 建議晉升所需的最低不同來源出現次數。 |
| `learn.thresholds.impact_modules` | number | `2` | 建議晉升所需的最低受影響模組數。 |
| `learn.lens_thresholds.consecutive_zero_threshold` | positive integer | `5` | Lens 連續零 yield 變更達此數量時建議 `retire`。 |
| `learn.lens_thresholds.min_invocations` | positive integer | `3` | 提供建議前所需的最低已宣告 lens 執行次數。 |
| `learn.lens_thresholds.min_yield` | number | `0.1` | Yield ratio 低於此值時建議 `review`；範圍為 `0`–`1`。 |

晉升建議須同時達到 frequency 與 impact-module 門檻。非正數或非數字的晉升門檻會個別回退至預設值。Lens 門檻另外驗證；非法 config 值會報錯，有效的 `prospec learn yield` CLI options 則覆寫對應 config 欄位。Must-run lenses 不會收到退休建議。晉升建議不會自動晉升 lesson。

## Skill 在地化

| 欄位 | 型別 | 預設／必填 | 說明 |
| --- | --- | --- | --- |
| `skill_triggers.<skill-name>` | string[] | English trigger baseline | 為指定 skill 加入母語啟動關鍵字。 |
| `skill_exclusions.<skill-name>` | string[] | 不追加子句 | 在 skill description 後加入母語負向範圍詞句，呈現為 `Not for:` 子句。 |

使用 `prospec-explore` 等 canonical names；未知名稱會產生警告並忽略。空的 exclusions 保留 description 原有的 English boundary。沒有自訂 triggers 時，非 English 的 artifact language 會在 English baseline 旁加入語意比對提示。`prospec agent triggers` 對兩個 mappings 的缺漏項目產生翻譯範本；`prospec agent sync` 將設定輸出至 skills 與 entry configs。

## 範例

以下是精簡設定，不是預設值清單。只複製專案需要的設定；執行 `prospec config example` 取得完整的 YAML 註解參考。

```yaml
project:
  name: my-project
agents: [codex]
tech_stack:
  language: typescript
  package_manager: pnpm
artifact_language: Traditional Chinese (Taiwan)
trust_zone_language: English
workflow:
  pause_at: [plan]
knowledge:
  strategy: domain
  token_budget:
    l2_per_module: 1500
skill_triggers:
  prospec-explore: [探索]
```

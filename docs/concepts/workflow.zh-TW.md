# AI Skills 與工作流程
[English](./workflow.md) • [文件](../README.zh-TW.md)

Prospec 生成 16 個 Skills —— 14 個涵蓋完整 SDD 生命週期，外加兩個週期性收尾：`prospec-quickstart`（啟動）與 `prospec-upgrade`（版本升級）：

| Skill | Canonical Skill | 說明 |
|-------|---------------|------|
| **探索** | `prospec-explore` | 思考夥伴，協助釐清需求；選定技術方向前查找既有做法 |
| **新需求** | `prospec-new-story` | 建立結構化的變更需求 |
| **計劃** | `prospec-plan` | 生成實作計劃 + delta-spec |
| **任務** | `prospec-tasks` | 拆分為可執行的任務 |
| **快速前進** | `prospec-ff` | 一次生成 story → plan → tasks |
| **實作** | `prospec-implement` | 逐項實作任務；UI 變更以 host 的工具讀取其宣告的 Design Source |
| **審查** | `prospec-review` | 依規格審查並修正，直到 critical 和 major 全數解決 |
| **驗證** | `prospec-verify` | 5+1 維度稽核，含品質等級（S/A/B/C/D）；達 S/A 後提示 commit |
| **歸檔** | `prospec-archive` | 歸檔變更 + Spec Sync + Knowledge 同步 Entry Gate |
| **學習** | `prospec-learn` | 回饋晉升：反覆出現的教訓 → 團隊 `_playbook` / Constitution（可審計、人工核可） |
| **知識生成** | `prospec-knowledge-generate` | AI 驅動的模組分析與知識建立 |
| **知識更新** | `prospec-knowledge-update` | 基於 delta-spec 的增量知識更新 |
| **回填規格** | `prospec-backfill-spec` | 從既有 brownfield code 反向萃取 Feature Spec 草稿（僅 stage 草稿，絕不直寫信任區） |
| **晉升回填** | `prospec-promote-backfill` | 把審閱過的回填草稿定型化為 backfill change scaffold（proposal + delta-spec + metadata、`scale: backfill`、`status: implemented`，略過 plan 和 tasks）。Feature Specs 由 Archive 寫入 |
| **快速開始** | `prospec-quickstart` | `prospec quickstart` 執行 init + agent sync 後，依 artifact language 在地化 skill 觸發詞、準備 Knowledge 掃描，並串接 `prospec-knowledge-generate` 生成 AI Knowledge |
| **升級** | `prospec-upgrade` | `prospec upgrade` 記錄版本、重新同步 agents 並補建缺少的 init 檔案後，依 report 的 docs inventory 逐檔處理：遷移漂移的 init 檔案格式 + 補齊已建檔案，並為新增 skill 補譯觸發詞（只補缺）—— 每步附確認 + diff／內容預覽；絕不覆寫你撰寫的內容 |

> [!NOTE]
> **週期性收尾 Skills**：`prospec-quickstart`（`prospec quickstart` 後執行一次）與 `prospec-upgrade`（版本升級時於 `prospec upgrade` 後執行）完成 CLI 無法決定性處理的判斷步驟。兩者皆以 Skill 形式部署於磁碟，但不列入常駐 entry config；每份已部署 `SKILL.md` 的 name 與 description 仍會在每個 session 載入，省下的是 entry config 的列表，不是 skill metadata。

## 品質閘門與自我改進

除了線性流程，每個 workflow Skill 都內建品質機制：

- **Output Contract** — 每個 Skill 對客觀準則自評 `Met N/M | Overall: PASS|WARN|FAIL`，不必逐行檢查 artifact。
- **依 host 能力進站** — 每次轉站或重新進站都先執行 `prospec status`。生命週期為 `persistent-reattach` 的 host 會呼叫指定的 Skill，無法呼叫時改讀備用檔案。生命週期為 `tool-output` 或 `unknown` 的 host 則直接讀取指定的 `SKILL.md`。兩者都要在指定階段載入參考文件，並檢查進站條件。
- **Station reference map** — `prospec status` 依 phase 顯示下一站的 references，包含條件式載入提示。共用 registry 驅動產生的 reference maps 與部署清單；`prospec check` 的 `skill-reference-map` 檢查可偵測缺檔與 phase 引用不符。修正來源後，執行 `prospec agent sync` 更新已部署的 Skills。詳見 [CLI 參考](../reference/cli-reference.zh-TW.md)。
- **Entry / Exit gates** — Skill 啟動前檢查前置條件（Entry）、結束時比對 Constitution（Exit）；WARN/FAIL 記入跨階段 `quality_log`，讓前一階段的疑慮在下一階段被 surface。
- **Skill 指令品質** — 每個 numbered phase 帶自己的 gate checklist（比 skill 層 Entry/Exit gate 更細）；在 `prospec-ff` cascade 之外，線性流程 Skill（plan→tasks→implement→knowledge-update→review→verify→archive）結尾有 status-aware 的**下一步 handoff**；新 session 偵測進行中的變更以接續；`prospec-implement` 每完成一個 task 後重錨 `Progress X/Y | Goal | Next`；`prospec-explore` 與 `prospec-knowledge-generate` 在 Constitution 仍實質空白時提醒（否則其 gate 形同 no-op）；選定技術方向前，`prospec-explore` 與 `prospec-plan` 以需求本身查找既有做法——優先第一手來源、每項主張標明是來源事實、推論或本專案實測、有停止條件，無搜尋能力時揭露限制；plan verifier 判 FLAWS 時，`prospec-plan` 依 proposal 分流每個 finding，並在同一機制的修補一再引入新問題時重新比較替代方案。各站也帶有迴圈的收斂紀律：先定義輸入的合法範圍，而不是繞著它的邊界值打補丁；只為下一張移除而保留的行為，與該移除放在同一個 change；讓外部工具自己產生判定；不把工具的最終結果寫成 Spec 宣稱；遵守已說好的停止條件。
- **可執行 Constitution** — 規則帶 RFC-2119 嚴重度（MUST→FAIL／SHOULD→WARN／MAY→資訊性），由 `prospec-verify` 分級。
- **確定性 drift 閘門** — `prospec check` 以零 token 機器驗證 spec ↔ code ↔ knowledge 的指涉完整性；`prospec-verify` 透過 `prospec verify record` 依目前的輸入重新計算 drift。產生的 CI workflow 在 PR 上執行 `prospec check --strict`。搭配選配的 `feature-map.yaml`（feature→module 索引，archive 時 bootstrap）再加兩條治理檢查：REQ-prefix 合法性（WARN）與 feature→module 邊（FAIL）。
- **對抗式審查** — `prospec-review` 位於 implement 與 verify 之間。預設由獨立 reviewer 在全新 context 審查累積 diff，無子代理時在單一 context 執行相同迴圈。critical 和經查證的 major 都必須解決。修正 critical 前須獨立確認並建立經 mutation 驗證的回歸測試。只自動處理能直接套用的局部修正，必要修正有風險或不明確就交由人處理。只要有 critical 或 major 需要修正，就必須同批修完所有未解決的 minor，包含前輪保留的項目。每次修正後都要執行測試，整批完成後再審查。預設審查完整 diff。每個迴圈從第一輪起連續完成[設定輪數](../reference/configuration.zh-TW.md#workflow)的 full review 後，若修正範圍明確、只影響單一模組且契約不變，可用 `review merge --focus`。須檢查完整的受影響函式、同類缺陷與下游影響，包含未改動的呼叫端。兩種模式都須執行相同的必查 lens。通過各項閘門後，在第一輪沒有未解決 critical 與 major 時停止，列出剩餘 minor。**commit 邊界**在 verify 達 S/A **之後**，讓 implement + review + verify 的修正落入單一 atomic commit（prospec 提示、絕不自動 commit）。 Findings 依同一失效模式歸為一條。每次修正掃描該類別與受影響平行站點，包含測試計數與擁有者規格；下一輪 reviewer 取得已修類別與判準並重跑。重複的宣稱措辭迴圈以刪除宣稱收斂。環境中已安裝且與 diff 相符的審查 skill 每輪在 prospec 契約與專案慣例之下加入其準則。若接受隨資料量成長的成本，提供 production 資料量或可執行的量測方法即可保留原決定並解除該要求。
- **回饋晉升** — 每個 **Archive** 都自動 harvest 該變更反覆出現的教訓進版控的 `_lessons-ledger.md`；`prospec-learn` 以明文可重現準則（頻次 + 影響模組數）評分，**僅在顯式人工核可後**晉升進團隊 `_playbook.md` 或 Constitution；Archive 也會把由已安裝審查 skill 的準則抓到且已修正的 finding 收進 ledger 成為 lesson。每次收集前它還會**掃描兩份檔案裡專案已經長大而不再需要的條目** —— 規則已由某道閘門執行、規則的主體已不存在、或與 Constitution 互相矛盾 —— 並帶著證據交由人工退役；退役一律就地標記（ledger 列保留所有計數、playbook 編號永不重用），清理不會損及稽核軌跡。

## 相稱流程（Scale）

不是每個變更都值得完整儀式。story 階段由 `prospec-new-story`（或 `prospec-ff`）依明文判準評估複雜度並記錄 scale 至 `metadata.yaml`：Draft-First 自主選擇並記錄 assumptions；interactive 模式由人類決定；`prospec change auto-draft` 依觸發的 drift check 指派。

| Scale | 流程差異 |
|-------|---------|
| `quick` | 精簡 proposal（單 Story、免 FR/SC 枚舉）、**完全跳過 plan 階段**（`story → tasks`）、拆分任務與實作時仍須查閱相關模組 README；review/verify 的 delta-spec 維度標示 `not-applicable`（絕不偽裝 PASS） |
| `standard`（預設；既有變更無欄位即此級） | 現行精簡流程 —— plan ≤ 120 行，結尾必含 **Simpler Alternative** 段落（實質更簡單的替代方案或明文 concede，附檔數/行數變更表面估算） |
| `full` | 完整架構分析 —— 擴充 Technical Summary、逐進入點 Call Chain、Best-of-N 候選架構選定，以 `prospec validate candidates` 量測（其非選中候選記錄替代 Simpler Alternative 段落） |

兩道誠實的 backstop 防止 `quick` 變成 spec drift 破口：評估階段就把「預期影響 spec-covered 行為」的變更**否決出 quick**；`prospec-archive` Entry Gate 再以**實際 diff** 複核 —— 有 spec 影響即阻擋歸檔，直到補上極簡 Spec Impact 段落，knowledge-sync gate 則改由 diff 檔案路徑推導受影響模組（不依賴缺席的 delta-spec）。Forward-change scales 保留 TDD、對抗式審查與 Constitution 稽核；proven backfill 採獨立 fidelity contract，code review 為 optional。

任務同時帶 **kind** 標記（`[M]` manual、`[V]` verification、無標記＝code）：完成率只計 code task，「手動跑個指令」之類未勾選的提醒不會卡住或扭曲任何 gate。

<details>
<summary>Cache 穩定前綴排序（進階內部機制）</summary>

每個 skill 的 Startup Loading 區段以**靜態優先**排序，讓 provider 的 prompt cache（Anthropic 顯式 `cache_control`、OpenAI/Gemini 自動 prefix caching）能跨觸發重用最長前綴。每個載入項帶兩種標注之一：

- **`[STABLE]`** — 僅在 `agent sync` 或治理變更時改動：啟動即需的 `references/` 格式規格、Constitution、`_conventions.md`。最先載入。（`ff` / `plan` / `archive` 的分階段格式規格改為**逐 phase on-demand** 讀取 —— 移出穩定前綴，中途 abort 就不必為後續 phase 的格式付出成本。）
- **`[DYNAMIC]`** — 隨 knowledge 更新、change 或每次觸發變動：`prospec/index.md`（cache boundary 後第一位）、模組 README、`_playbook.md`、Feature/Product Specs、`.prospec/changes/` artifacts。最後載入。

判準是**跨請求前綴穩定性**，不是「是否由範本生成」：entry config 的 Available Skills 列表每專案固定（只在 skill 集變動時改變），因此屬 `[STABLE]`。Extension 開發者新增 skill 須遵循同一排序 —— 靜態在 boundary 前、動態在後 —— 否則每次觸發都打破 cache 前綴。範本層排序在 agent 部署層生效；預期效益依據各 provider 文件化的 prefix-caching 語意推導，本專案沒有宣稱該排序經過 before/after 直接量測。

</details>

## 具來源的需求前提

新的 standard/full change 會在 proposal.md 產生 pending 的 `## Premise`，metadata 宣告 `premise_version: 1`。需記錄問題、原始來源與參照、證據及結果、撤回條件與驗證紀錄。`prospec validate proposal <change>`（可加 `--json`）檢查完整性；`prospec status` 將未完成的前提導向 `prospec-explore`，再由 `prospec-new-story` 更新同一份 proposal。Plan/tasks、向前 status 變更、verify record 與 archive 會在寫入前拒絕未完成的前提；已過 story 再升級 standard/full 時也會檢查目標 scale。Quick 與 backfill 免填完整 Premise。重試若連結到已放棄的變更，任何 scale 都必須在 `retry_difference` 具體說明這次有何不同。沒有版本欄位的 metadata 保持 legacy 並揭露限制。缺少 metadata 或未知版本則拒絕。

驗證不會把 `ai-proposed` 的原始來源改名。可重現 bug 需記錄步驟、預期／實際行為與結論，因此可縮短訪談。CLI 只檢查結構，不認證來源或證據真實性，也不執行重現步驟。Auto-draft 的前提會維持 pending，直到查證完成。

## Plan 與 tasks 驗證

`standard` 與 `full` 變更的 plan verifier 會從五個面向稽核 `plan.md` 與 `delta-spec.md`。即使沒有修改，完整稽核也須逐句檢查每個 REQ 的 Spec 條列，才能讓計畫通過。不成立或互相矛盾的敘述必須修正。Risk Assessment 參照 `quality_log` 中的建議和緩解方式。tasks verifier 從四個面向稽核 `tasks.md`，`quick` 變更也適用。即使任務結構正確，誤引函式名稱等事實錯誤仍可能需要修正。

兩站確認時只檢查同站上一份已受理報告的必修項目，以及該版之後的新增、修改和刪除內容。`prospec-ff` 也適用。未改動的文字可作為查證依據。plan verifier 只重新分類確認範圍內的 Spec 子句。Skill 會說明實際採用的方式，是委派給新的子代理，或在同一個 context 內分兩階段隔離檢查。

純建議無須確認。新發現的必修項目記為 `WARN`。原項目未修妥或有結構性缺陷時判為 `FLAWS`，依既有重試與 escalation 規則回到完整稽核。若修訂 story、調整範圍、改選方案、簽核決定改變行為，或無法確認前一版內容，也須重新完整稽核。

預設每站每次完整稽核後可自動確認一次。達到[設定上限](../reference/configuration.zh-TW.md#workflow)時若仍有新必修項目，agent 會等你裁決整批項目後才再次送驗，改做完整稽核也一樣。已知錯誤必須修正。若判為誤判或決定如何處置風險，verifier 會獨立核實理由。之後每次確認若又發現必修項目，都須重新裁決。目前版本已有 `PASS` 或 `WARN` 紀錄且沒有待確認的必修項目，才能前進。

## 接續進行中的變更

執行 `prospec status`，一起查看下一站與關卡。即使 metadata 狀態未變，下一步也可能不同。離開 story 後，切換 scale 不能增減必要的規劃站別。

| 看到的狀態或提示 | 處理方式 |
|---|---|
| `PLAN_VERIFIER_PENDING` 或 `TASKS_VERIFIER_PENDING` | 分別執行 `prospec-plan` 或 `prospec-tasks`。即使未設定人工暫停，必要的站別仍須記錄 verifier 的 PASS 或 WARN。若需簽核的 plan 在稽核後有改動，須重新提交報告。 |
| `AWAITING_HUMAN_VERIFIER_DECISION` | 決定清單中每一項的處理方式。agent 會用 `--resolve-attempt` 和 `--resolution` 隨下一份報告記錄整批裁決。 |
| `AWAITING_HUMAN_PLAN_SIGNOFF` | 在驗證前選定方向，或處理新增的決策。等待期間不計入重試次數。 |
| 狀態為 `tasks`，下一站是 `implement` | 開始實作尚未勾選的程式任務。完成後先同步 Knowledge 與產生檔，用 `prospec check --record-tests --change <name>` 記錄測試，再執行 `prospec change status implemented --change <name>`。 |
| 審查證據缺漏或已過期 | 針對目前內容執行 `prospec-review`。`prospec check --record-review` 要求最近一次已接受的 review merge 為 PASS，且程式碼、delta-spec 與 `review.md` 仍與該次紀錄相符。 |
| `VERIFY_GRADE_BELOW_BAR` | 即使狀態仍為 `verified`，最新評級 B、C 或 D 也會阻擋封存。處理問題後重新執行 `prospec-verify`，取得 S 或 A。 |
| `ESCALATE_TO_HUMAN` | 停下來檢視原因。一次授權只允許在迴圈上限內接受一次嘗試。本次審查迴圈進入第 5 輪後只能在同一輪內更正，若仍需新的一輪，請重新界定範圍或放棄變更。 |

## 實作中調整範圍

保留目前的狀態。若只有任務有誤，在 `tasks.md` 改寫或移除該任務並記錄原因。未實作的工作不可勾選完成。變更需求、已凍結的情境或方向，以及任何修改 plan 或 delta-spec 的情況，agent 都會先請你明確決定。每項受影響的內容都要依下列方式處理。

- **需求** — 更新 plan 與 delta-spec，重新完整稽核 plan 並確認必修項目。若先前已有人工簽核，請重新簽核後再繼續。
- **已凍結的情境** — 使用 `prospec change story <name> --amend-scenarios --reason "<text>" --expected-digest <sha256>`。對 standard 與 full 變更而言，在 story 或 plan 階段修訂仍有機會取得 S。從 tasks 起修訂會造成基準缺口，無法取得 S。Quick 以 proposal 的情境為規格。
- **方向** — 若方向已不成立，請放棄變更。重試時另開 story 並說明差異。

## Cascade 與暫停

在 cascading mode 中，`prospec-ff` 會在關卡通過後自動前進。遇到待釐清事項、關卡阻擋、circuit breaker 或最後的 Tastemaker sign-off 時會停下來。Cascade 之外的個別 station Skills 會依 `prospec status` 的結果交接。

對 `standard` 和 `full` 變更，設定 `workflow.pause_at: [plan]` 即可在規劃驗證前選擇方向。若已驗證的 Premise 標示 `source: ai-proposed`，預設會在此暫停。單次執行以 `PROSPEC_PAUSE_AT` 為優先，空值或 `none` 會取消例行暫停。Windows 請使用 `none`。

在 plan Phase 4 審閱範圍與假設。`standard` 只有一種具體作法時只需摘要。若 issue、探索或規劃過程已提出兩種以上作法，plan.md 會逐欄比較，並標明排除哪些方案及理由。agent 會先呈現比較再請你選擇，恢復流程時也會再次呈現。

除了設計、介面、狀態、優點、風險、適用情境、估算、現在與實作後的改選代價，表格還會針對這次決策提出具體問題。例如，更新出錯後能還原昨天的設定嗎？採用快照需要保留舊副本，記錄每次變更則能重播到更新前。表後摘要會解釋得失、推薦依據及改選條件。只有 `full` 或明確要求 Best-of-N 的 `standard` 才會產生正式候選方案並另列量測表。

若 agent 推薦 A 而你選 B，agent 會將選擇記在 `plan_directions`，依 B 完成 plan.md 與 delta-spec.md，只驗證 B。所有必修項目確認完畢後，agent 可直接進入 tasks，無須再次簽核方向。修改文件後仍須重新驗證。若要放棄已承諾的相容性等重大取捨，agent 會請你決定。改選方向須重新完整稽核。

概括授權仍把 `workflow.always_escalate` 指定的決策留給你。預設包含重新界定範圍、Break-Glass override 與破壞既有需求承諾的變更。最後取得 S/A 時，agent 會呈現 diff 與證據，須經你明確核准才會 commit、push 或歸檔。

站別邊界就是 context 邊界。`prospec status` 指名另一站、而你的請求在目前這一站結束時，站別的 handoff 會建議在新的 context 開始那一站：站別從 `prospec status` 與變更的 artifacts 開始，所以在新的 context 執行 `prospec status` 就能接續進行中的變更。你的請求延伸過目前這一站時，agent 會在同一個 context 繼續進那一站。請求只決定 context：站別的人工關卡（例如 plan 簽核，或 commit 與 archive 前的簽核）仍會讓 agent 停下。在同一個 context 繼續仍然可以。Cascade 在 orchestrator 的 context 執行各站；在站別邊界結束 cascade（這是你的決定，不屬於上述 cascade 自己的停點）之後，後續每一站都能在自己的 context 開始。探索是例外：`prospec-explore` 不寫 artifact，所以探索結果要在同一個 context 交給 `prospec-new-story`。

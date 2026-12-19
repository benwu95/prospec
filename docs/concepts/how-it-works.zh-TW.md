# 運作原理
[English](./how-it-works.md) • [文件](../README.zh-TW.md)

Prospec 保留兩類專案紀錄。每次變更都會更新後續工作參考的規格與 Knowledge，反覆出現的教訓則可晉升為團隊規則。

```mermaid
flowchart TD
    E([探索<br/>Explore]) --> S([需求<br/>Story]) --> P([計劃<br/>Plan]) --> T([任務<br/>Tasks]) --> I([實作<br/>Implement]) --> KU([更新知識<br/>Knowledge Update]) --> R([審查<br/>Review]) --> V([驗證<br/>Verify]) -- Entry Gate --> A([歸檔<br/>Archive]) -- 定期 --> L([學習<br/>Learn])

    V -. quality_log .-> L
    R -. findings .-> L
    L -- 人工核可 --> RULES[("Constitution + _playbook<br/>團隊規則持續累積")]

    KU --> AK[("AI Knowledge<br/>受影響的模組")]
    A -- Spec Sync --> FS[("Feature Specs<br/>歸檔時沉澱")]

    AK -.-> NEXT["下一次變更的參考資料"]
    FS -.-> NEXT
    RULES -.-> NEXT
    NEXT -. context .-> P

    classDef asset fill:#eef7ff,stroke:#2b6cb0,stroke-width:2px;
    classDef gain fill:#e9f9ee,stroke:#2f855a,stroke-width:2px;
    class AK,FS,RULES asset;
    class NEXT gain;
```

實作結束時，agent 先更新受影響的模組文件，再記錄最終測試與審查證據。**Archive** 檢查 Knowledge 是否仍與程式碼一致，並將需求同步至 Feature Specs。審查發現、`quality_log` 與 session 中的修正若反覆出現，**須經人工核准**才能晉升為 playbook 或 Constitution 的團隊規則。

圖中顯示標準路徑。流程同時是 **scale-aware** 的：`quick` 變更完全跳過 Plan（`story → tasks`），可由 Draft-First 自主選擇、interactive 模式由人類確認，或 `prospec change auto-draft` 指派；Brownfield backfill 則從 `prospec-promote-backfill` 進入 Verify，不重跑標準 planning path。Archive-time gates 仍是 backstop —— 見[相稱流程](./workflow.zh-TW.md#相稱流程scale)與[回填流程](../guides/backfill.zh-TW.md#backfill把既有程式碼納進信任區)。

## Skill 與 CLI 協同模式：判斷面與確定性執行

先執行 `prospec status` 查看下一站與阻擋原因，再請 AI agent 執行指定的 Skill。例如，`prospec-tasks` 會把計畫拆成任務，並呼叫 CLI 記錄 verifier 報告。

Skills 與 CLI 各自負責不同工作。

- **Skills** 引導需求訪談、架構決策、對抗式審查與設計評估。進入 Verify 時，agent 提交判斷結果與佐證。
- **CLI** 建立變更骨架、驗證報告、檢查前置條件並寫入工作流程狀態。`prospec verify record` 結合 agent 的判斷與機器檢查結果，計算並記錄評級。

```
  使用者 ⇄ AI Agent (Skills)
           │
           │  (1) 提問與引導 SDD 開發流程
           │  (2) 執行高階判斷（撰寫文章、對抗審查、編寫程式碼）
           ▼
  Skill 執行迴圈
           │
           │  背景自動呼叫：Skills 執行 `prospec <command>`
           ▼
  `prospec` CLI (確定性執行引擎)
           │
           ├── 骨架建立（story / plan / tasks）
           ├── 生命週期與 Metadata（status / scale / progress）
           ├── 確定性稽核與評分（check / verify record / review merge）
           └── 知識與規格同步（archive / knowledge update / learn upsert）
```

**範例**

已標為 `verified` 的變更若重驗得到 C，狀態會保留 `verified`。Archive 會檢查最新評級，即使加上 `--allow-incomplete` 仍會拒絕歸檔。執行 `prospec status`、修正問題，再重新驗證至 S 或 A。詳見[工作流程關卡](./workflow.zh-TW.md#接續進行中的變更)。

## 誰在強制什麼

各層分別負責不同的檢查。

- **CLI 強制（決定性）** — CLI 針對目標變更檢查任務完成度與測試證據。`prospec check` 檢查整個儲存庫的 Knowledge。Verify 只將受影響或範圍不明的警告計入評級，並在 `verify.md` 分列無關的缺口。
  由於快照涵蓋整個工作樹，其他變更修改程式碼也可能讓本次變更的證據失效。
- **Skill 指示（程序性）** — Skills 說明何時請求核准、收集哪些證據以及何時停止。
  例如，Skills 要求在選案前提供逐項比較表。CLI 在路由或直接進入 tasks 時，會檢查適用的方向授權與驗證紀錄。
- **模型判斷（有界）** — REQ 意圖對照程式碼（verify 2/5）、對抗式審查的搜尋、UI 變更與其 Design Source 的設計符合度，以及
  `quick` 變更的 Knowledge 影響檢查——該 scale 沒有 delta-spec，其 spec 影響是對照實際 diff 判斷的。
  這一層的品質取決於你路由到的模型層級。Prospec 選擇量測而非假設——有界的固定情境評估與其記錄的限制
  見 [`scripts/workflow-eval/README.md`](../../scripts/workflow-eval/README.md)——所以請把「閘門通過」讀作
  關於那一次執行的證據，而不是對模型可靠度的普遍宣稱。

## 核心原則

產生的 Skills、設定與目錄結構遵循六項原則。

1. **Progressive Disclosure First** — 永遠不要一次載入所有資訊；索引 → 細節
2. **Spec is Source of Truth** — 變更在寫程式碼前先記錄在規格中
3. **Zero Startup Cost for Brownfield** — 不需要預先文件化整個程式碼庫
4. **AI Agent Agnostic** — 透過 Markdown Skills 支援 Claude Code、Codex、GitHub Copilot 與 Antigravity
5. **User Controls the Rules** — Constitution 由使用者定義；CLI 機械地列出其規則與嚴重度，由 verify 的稽核依此為變更評分
6. **Language Policy** — 變更文件使用 `prospec init` 時選擇的語言（預設英文）；trust zone（AI Knowledge base、Feature Spec、Constitution）依 `trust_zone_language` 設定的語言（預設英文）；程式碼、專業術語與 git commit message 一律英文

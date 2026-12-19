# cap-review-rounds — Archive Summary

- **Archived**: 2026-12-19
- **Original Created**: 2026-12-19
- **Quality Grade**: S
- **Issue**: #515
- **Plan Decision**: option-a (graded_by: human)

## User Story

開發者希望複查範圍能反映修正風險，同時保留零未解 critical 與 major 的結案門檻。每個 loop 預設先做兩輪 full review。若仍需修正，只有影響限於單一明確模組且契約不變時，才能縮小範圍。逐檔申報的完整性、同類缺陷及下游影響由 reviewer 確認。

CLI 統一計算明示與推算輪號，預設第 3 輪仍有 major 阻擋時停下交由人決定，每個 loop 最多 5 輪。修正同一輪的判斷不能用來認證變更過的輸入。

## Affected Modules

| Module | Impact | Description |
|---|---|---|
| types | High | 定義設定、申報與歷史欄位 |
| lib | High | 判定輪次、唯一模組歸屬與範圍，保留舊紀錄語意 |
| services | High | 核對 receipt、維護停點與認證，提供歷史摘要 |
| cli | High | 接受 `--focus` 並輸出輪次與判斷依據 |
| templates | High | 同步 review、ff、verify 及共用指引 |
| tests | High | 覆蓋兩種輪號來源、回放、更正、重入及範圍拒絕 |

## Requirements

| REQ ID | Status | Description |
|---|---|---|
| REQ-TYPES-122 | ADDED | Review 範圍與完整審查輪數設定 |
| REQ-LIB-121 | ADDED | 判定各 loop 的輪次與範圍 |
| REQ-SERVICES-135 | ADDED | 連結範圍報告、收據與認證 |
| REQ-TESTS-173 | ADDED | 範圍及輪次上限的回歸測試 |
| REQ-SERVICES-098 | MODIFIED | 保留 major 停點並套用輪次上限 |
| REQ-CLI-043 | MODIFIED | 驗證申報並顯示審查範圍 |
| REQ-TEMPLATES-066 | MODIFIED | 依條件選擇 full 或 focused |
| REQ-TEMPLATES-067 | MODIFIED | 維持嚴重度及共同結案條件 |
| REQ-TEMPLATES-202 | MODIFIED | 保留每項 critical 的回歸測試 |
| REQ-TEMPLATES-203 | MODIFIED | 同步審查格式與熔斷指引 |
| REQ-TEMPLATES-250 | MODIFIED | 複查同類缺陷與下游影響 |

## Completion

- **Tasks**: 23/23 (100%)，另完成 1 項驗證工作。
- **Acceptance Criteria**: 9/9。三檔案例中，第三輪檢查範圍從 3 檔縮為 2 檔，包含未變更的呼叫端。未量測 token 或執行時間。

## Review & Verify

- **Review**: 兩個 loop 共 5 輪 full review，7 項 critical 均修復，0 項 major。修正部分寫入的重播、同輪更正的停點、舊資料的範圍、重複關閉輪次、讀取與寫入前比對、舊認證失效及模組歸屬歧義。封存時剩餘 1 項 minor，依開發者指示於封存後修正 `--round` 說明。
- **Verify**: Grade S。任務、Knowledge、測試、需求 11/11 及 Constitution 8/8 全數通過。無 Design Source，設計驗證不適用。完整測試 390/390 檔，10,954 項通過，4 項 Windows 測試跳過。
- **Quality Log**: 規劃與拆解提醒認證識別、跳號後推算及公開文件同步，均已納入。Review 前兩輪與重入首輪的阻擋項目均已清除。首次 verify 因 lib 檔案數未更新評為 C，重新計數為 85 並完成複查後評為 S。

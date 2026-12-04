# exclude-ratchet-environment-drafts — Archive Summary

- **Archived**: 2026-12-04
- **Original Created**: 2026-12-04T01:49:35.864Z
- **Quality Grade**: S
- **Issue**: https://github.com/benwu95/prospec/issues/459
- **Plan Decision**: plan (graded_by: human)

## User Story

身為維護者，我希望 status 和自動起草所列的項目能透過專案變更處理。淺層複製與 Git 執行環境造成的 ratchet 失敗仍須保留在 drift report，讓維護者能按提示修正環境。

## Affected Modules

| Module | Impact | Description |
| --- | --- | --- |
| types | 低 | 漂移報告新增選填的 ratchet cause，舊報告仍可解析。 |
| lib | 低 | 評估器傳遞既有四類 cause，共用 predicate 排除 `history` 與 `environment`。 |
| services | 間接 | status 與兩個自動起草入口沿用同一個 predicate。 |
| tests | 低 | 固定結構化欄位、分類、真實淺層複製及相容行為。 |

## Requirements

| REQ ID | Status | Description |
| --- | --- | --- |
| REQ-TYPES-083 | MODIFIED | 將知識大小量測欄位限定在有檔案量測的 findings。 |
| REQ-TYPES-118 | MODIFIED | 報告接受選填的 `ratchet_unresolvable.cause` 與四類值。 |
| REQ-LIB-111 | MODIFIED | Ratchet 無法解析時，原 FAIL 紀錄保留 collector 的 cause。 |
| REQ-SERVICES-093 | MODIFIED | 起草流程與 status 共用執行環境類排除規則。 |
| REQ-TESTS-148 | MODIFIED | 覆蓋四類原因、突變、真實淺層複製及舊輸出相容性。 |

## Completion

- **Tasks**: 7/7（100%），3/3 項驗證任務完成。
- **Acceptance Criteria**: 4/4 個凍結情境通過。淺層複製的可起草數量由 2 降到 1，嚴格檢查仍以 1 結束。未設定 ratchet 的兩個命令輸出逐位元組相同，退出碼一致。

## Review & Verify

- **Review**: 2 輪，0 critical、0 major。唯一的 minor 已修正，將分類的 JSDoc 移到匯出型別旁並區分逾時。
- **Verify**: Grade S。Task Completion、Knowledge、Tests、Delta Spec（5/5 項）、Constitution（8/8 條）通過。Design 不適用。全套 10,010 個測試通過、4 個 Windows 專屬案例在 macOS 略過，0 失敗。四種起草分類的突變均被測試捕捉。
- **Quality Log**: 第一輪 plan verifier 指出更替需求內文時漏保留起草群組的無上限行為，且未明列 evaluator 四類輸出驗證。兩項均修正，計畫複審通過。Tasks verifier 僅記錄 10 項任務低於建議區間的粒度提醒。

## Knowledge Update

已同步 types、lib、services、tests 的 README 或子模組內容，並更新四個模組的 Knowledge 驗證紀錄。

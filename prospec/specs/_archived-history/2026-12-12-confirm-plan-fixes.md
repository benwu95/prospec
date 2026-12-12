# confirm-plan-fixes — Archive Summary

- **Archived**: 2026-12-12
- **Original Created**: 2026-12-12T11:18:27.698Z
- **Quality Grade**: A
- **Issue**: #485
- **Plan Decision**: option-a (graded_by: human)

## User Story

開發者要在完整稽核首次通過後，只確認必修項目及修正引入的問題，同時保留每個 REQ 的 Spec 逐句查核。簽核者要能直接簽核通過確認的版本，並從 quality_log 區分完整稽核和確認。

## Affected Modules

| Module | Impact | Description |
|---|---|---|
| types | 高 | 定義完整與確認報告的欄位，保留舊紀錄。 |
| lib | 高 | 追溯完整稽核基準，解析並重查同一份 metadata。 |
| services | 高 | 驗證基準、檔案雜湊及推薦，沿用重播、授權與簽核。 |
| cli | 中 | 說明兩種報告如何使用同一個命令。 |
| templates | 高 | 在 plan、ff、改選與重入時套用相同停止條件。 |
| tests | 高 | 驗證必修分類、版本失效、競態與退化路徑。 |

## Requirements

| REQ ID | Status | Description |
|---|---|---|
| REQ-TESTS-153 | ADDED | 確認、版本與交接的回歸測試 |
| REQ-TEMPLATES-265 | MODIFIED | 必修分類、累積差異與 Spec 逐句檢查 |
| REQ-TEMPLATES-183 | MODIFIED | 完整稽核與確認的委派、收件與停止條件 |
| REQ-TEMPLATES-182 | MODIFIED | 兩種報告及共用收件流程 |
| REQ-TEMPLATES-192 | MODIFIED | 完成確認後才交給 tasks |
| REQ-TYPES-096 | MODIFIED | 驗證確認報告的封閉格式 |
| REQ-TYPES-022 | MODIFIED | 區分新報告種類並相容舊紀錄 |
| REQ-SERVICES-109 | MODIFIED | 確認基準、版本檢查與寫入保護 |
| REQ-CLI-053 | MODIFIED | 同一個報告入口的使用說明 |
| REQ-TESTS-143 | MODIFIED | 保留 FLAWS 判準並驗證必修與建議的區別 |
| REQ-TEMPLATES-185 | MODIFIED | 完成驗證後才決定候選方案交接 |
| REQ-TEMPLATES-236 | MODIFIED | 改選方案時重新完整稽核 |
| REQ-TEMPLATES-247 | MODIFIED | 簽核裁決改變行為時重新完整稽核 |
| REQ-TEMPLATES-280 | MODIFIED | 實作中修改需求時沿用完整判定流程 |

## Completion

- **Tasks**: 18/18 (100%)，另完成 1 項手動量測與 1 項驗證。
- **Acceptance Criteria**: 8/8，涵蓋 14/14 條需求。

## Review & Verify

- **Review**: 共 2 輪，1 critical、1 major 及首輪 1 minor 均修復。修正 metadata 兩次讀取可能覆寫較新 FLAWS 的競態，並補上可辨識縮減確認範圍的 mutation 測試。第二輪保留 1 項文件 minor。
- **Verify**: Grade A。任務、需求、Knowledge、測試皆 PASS。Constitution 為 WARN，未指定 Design Source。Vitest 4.0.18 共 371 個檔案，10,293 項通過，4 項 Windows 專用測試跳過。行覆蓋率 98.2%。
- **Quality Log**: 本次計畫依部署前流程完成，首輪 FLAWS 指出提前交接與過期報告風險，修正後第二輪 PASS。第一輪 review WARN 的必要修正已通過第二輪。Verify 唯一警告為雙語 CLI 文件與 services README 未明說只有 full 規模會在發布前重查候選檔。

## 實跑與限制

獨立 standard 樣本 show-audit-kind 使用兩個 fresh context。完整稽核 WARN 花費 11 次請求、613,504 cache-read tokens。修正互動式 JSON 輸出的錯誤敘述後，確認 PASS 花費 8 次、274,432 tokens。共 1 輪完整稽核、1 輪確認。#485 的完整稽核基準中位數為 3 輪，fresh 重驗中位數為 56.5 次請求與 9.4M tokens。單一樣本沒有同題對照組。無子代理路徑以契約測試與手動演練驗證。

合併後以接續 10 個經 plan 的 standard 或 full change 評估。若完整稽核中位數仍達 3 輪，或每個 change 平均有超過 0.3 個下游才發現的 critical 或 FAIL 級 plan 缺陷，依 #485 撤回。

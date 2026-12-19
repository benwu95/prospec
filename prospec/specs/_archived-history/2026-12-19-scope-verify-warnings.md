# scope-verify-warnings — Archive Summary

- **Archived**: 2026-12-19
- **Original Created**: 2026-12-19T13:15:57.082Z
- **Quality Grade**: S
- **Issue**: #517
- **Plan Decision**: option-a (graded_by: human)

## User Story

維護者需要區分本次變更應處理的 Knowledge 警告與無關模組的舊警告，讓 Verify 等級反映本次變更的證據。standard/full 變更若從 tasks 起才擷取或修訂基準，即使目前版本已完整判定，仍須揭露晚補，最高為 A。

## Affected Modules

| Module | Impact | Description |
|--------|--------|-------------|
| lib | High | 分開計算警告預算與晚補上限。 |
| services | High | 判定模組範圍，保留計分警告及 advisory，重播時沿用判定。 |
| types | High | 定義評級輸入與 Verify 紀錄的選用欄位。 |
| cli | Medium | 顯示計分原因與 advisory。 |
| templates | Medium | 同步 Verify、Review、基準擷取與 metadata 契約。 |
| tests | Medium | 涵蓋範圍、等級邊界、舊資料與文件契約。 |

## Requirements

| REQ ID | Status | Description |
|--------|--------|-------------|
| REQ-SERVICES-136 | ADDED | 分開記錄計分警告與 advisory，保留可重播的結果。 |
| REQ-TEMPLATES-034 | MODIFIED | Verify 4/5 依變更範圍判定。 |
| REQ-TEMPLATES-045 | MODIFIED | 受影響或無法證明無關的模組仍計分，保留語意檢查細節。 |
| REQ-LIB-085 | MODIFIED | 有效且完整判定的晚補基準不占警告預算，最高為 A。 |
| REQ-CLI-029 | MODIFIED | 揭露評級與證據缺口。 |
| REQ-LIB-116 | MODIFIED | 共用具型別的評級輸入。 |
| REQ-TEMPLATES-281 | MODIFIED | 呈現評級門檻與上限。 |
| REQ-TEMPLATES-150 | MODIFIED | 說明選用的 advisories 欄位並相容舊紀錄。 |
| REQ-DOCS-004 | MODIFIED | 中英文 CLI 文件說明晚補判定。 |
| REQ-TESTS-123 | MODIFIED | 以回歸測試固定計分邊界。 |
| REQ-TEMPLATES-207 | MODIFIED | 區分全域 Knowledge 健康狀態與單次 Verify。 |
| REQ-TEMPLATES-131 | MODIFIED | 對齊 Review 的範圍與證據要求。 |

## Completion

- **Tasks**: 9/9 (100%)，另完成 1/1 項驗證提醒。
- **Acceptance Criteria**: 8/8，涵蓋兩則 User Story。

## Review & Verify

- **Review**: 4 輪，1 critical、2 major，均已修正。保留舊紀錄同名 extension、按區段驗證文件、將 metadata-format 壓至 3,950/4,000 tokens。4 項 minor 已修正 3 項，舊封存紀錄的 advisories 型別仍可能比原始資料窄。
- **Verify**: Grade S。任務、Delta Spec（12/12）、Constitution、Knowledge、測試均 PASS，設計不適用。Vitest 4.0.18 共 391/391 檔通過，11,032 項通過，4 項 Windows shim 測試跳過。
- **Quality Log**: 無 FAIL。Plan 的 WARN 涉及計分範圍、平行契約與過期 Dropped 宣告，修正後通過。Tasks 的 WARN 已拆分拒寫與重播驗證。前兩輪 Review 的 WARN 均已修正。首次 Verify 因輸出檢核仍要求全域狀態一致而評為 A，修正後重新審查與驗證為 S。

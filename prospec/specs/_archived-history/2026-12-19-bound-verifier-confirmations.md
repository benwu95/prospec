# bound-verifier-confirmations — Archive Summary

- **Archived**: 2026-12-19
- **Original Created**: 2026-12-19T10:47:07.554Z
- **Quality Grade**: S
- **Issue**: #516
- **Plan Decision**: option-a (graded_by: human)

## User Story

開發者修正 plan 或 tasks 後，只需確認上一輪必修與此後的增刪改。維護者可以限制自動確認次數，達限仍有新必修時，由開發者決定整批項目的處理方式。

## Affected Modules

| Module | Impact | Description |
|--------|--------|-------------|
| types | High | 定義兩站的確認報告、裁決資料與人工停點。 |
| lib | High | 從同站受理紀錄計算輪次，讓路由與直接轉站共用規則。 |
| services | High | 驗證前版、檔案與待修集合，將裁決與新報告一併寫入。 |
| cli | Medium | 提供待修項目、輪次與恢復指令。 |
| templates | High | 同步兩站 rubric、Skill 與跨站流程。 |
| tests | High | 驗證停點、重送、拒絕寫入、指引及英中文件。 |

## Requirements

| REQ ID | Status | Description |
|--------|--------|-------------|
| REQ-TYPES-096 | MODIFIED | 兩站確認共用上輪識別碼及修正結果，依站別驗證目前檔案。 |
| REQ-TYPES-022 | MODIFIED | 兩站標記類型及待修項，同筆記錄裁決。 |
| REQ-SERVICES-109 | MODIFIED | 兩站逐版比對，達限時與下一次報告一起記錄開發者裁決。 |
| REQ-TYPES-106 | MODIFIED | 加入兩站共用的必修裁決停點。 |
| REQ-LIB-087 | MODIFIED | 授權後依共用必修規則區分自動確認與停等裁決。 |
| REQ-LIB-115 | MODIFIED | 兩站共用必修與額度判定，未達限回原站，達限等候人工裁決。直接轉站也檢查待修項。 |
| REQ-SERVICES-070 | MODIFIED | 提供待修清單、已確認次數及上限。 |
| REQ-CLI-053 | MODIFIED | 兩站皆可記錄確認。達限後隨報告一併傳入整批裁決及其目標。 |
| REQ-TEMPLATES-265 | MODIFIED | 兩站確認只複查前輪必修與相對前輪的修改。自動確認額度用完仍有必修，先取得整批裁決。 |
| REQ-TEMPLATES-182 | MODIFIED | 依兩站報告契約引用 plan 的確認格式。 |
| REQ-TEMPLATES-183 | MODIFIED | 每次依上輪已接受版本派送待修清單與差異。 |
| REQ-TEMPLATES-186 | MODIFIED | 完整報告保留四面向，明列非結構性事實錯誤時另作限定範圍的確認。 |
| REQ-TEMPLATES-187 | MODIFIED | tasks 在交接前依共用確認規則處理上輪必修。 |
| REQ-TEMPLATES-195 | MODIFIED | 另處理自動確認達限的人工停點。 |
| REQ-TEMPLATES-236 | MODIFIED | 方向授權不替代確認達限的裁決。 |
| REQ-TEMPLATES-228 | MODIFIED | ff 也遵守確認達限的停點。 |
| REQ-TESTS-153 | MODIFIED | 測試分別驗證初驗與前後兩輪差異，重播兩站上限、人工裁決及直接寫入。 |

## Completion

- **Tasks**: 20/20 (100%)。另完成 1/1 項驗證。
- **Acceptance Criteria**: 10/10。重播 collect-test-counts 的修改時，24 條未改且非待修的 WHEN 均不需重新分類。此數字描述檢查範圍，未量測實際耗時。

## Review & Verify

- **Review**: 三輪完整審查，2 critical、1 major、1 minor 全數修正。方向或推薦變更時提示完整稽核，補回前版資格拒絕測試，限定文件測試的比對區段，並區分 WARN 裁決與 FLAWS 重試。
- **Verify**: Grade S。任務、Knowledge、測試、17 條規格與 8 條 Constitution 原則均 PASS，無 Design Source。Vitest 4.0.18 共 11,012 項通過，4 項限 Windows 執行。行覆蓋率 98.26%。
- **Quality Log**: plan 初驗 FAIL，補足 rubric 預算基準、釐清 FLAWS 優先序、quick 適用範圍、Story 歸屬與設定入口。複驗 WARN 的輸出清理及前版遺失情境分別以測試驗證。tasks 初驗 FAIL，修正步驟對應與工作分類後 PASS。前兩輪 review 的 WARN 於第三輪確認解決。

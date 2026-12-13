# lean-grade — Archive Summary

- **Archived**: 2026-12-12
- **Original Created**: 2026-12-12T18:58:48.532Z
- **Quality Grade**: S
- **Issue**: #488
- **Plan Decision**: plan (graded_by: human)

## User Story

維護者可在開發環境證明評級資格的限制，再對同一批資料執行 Lean 與 TypeScript，區分模型性質與正式實作的觀測結果。實際寫入仍須另行檢查站別、證據與授權。

## Affected Modules

| Module | Impact | Description |
|--------|--------|-------------|
| tests | Medium | 在 tests/lean-grade/ 隔離 Lean 4.24.0 模型、執行器和開發文件，與既有測試共用評級變異。 |

## Requirements

| REQ ID | Status | Description |
|--------|--------|-------------|
| REQ-TESTS-159 | ADDED | 證明選入 FAIL 排除 S/A、完整 judgment 自評排除 S、升級資格限於 S/A，核對命題及相依假設。 |
| REQ-TESTS-160 | ADDED | 重播原版與本機錯誤版本，保留反例和成本，普通測試及發行無須 Lean 或 Lake。 |

## Completion

- **Tasks**: 12/12 (100%)，另完成 3/3 項驗證。
- **Acceptance Criteria**: 4/4。三項全稱定理通過，正式版差異 0/1,296，C 改成 A 產生 643/1,296 筆差異。有限案例不能證明 TypeScript 等價。macOS arm64 工具鏈安裝 18.897 秒，含本機變異的冷、暖執行各 2.017、1.190 秒。未執行遠端手動 CI。

## Review & Verify

- **Review**: 兩輪，0 critical、1 major。原檢查漏掉直接呼叫 sorryAx 的情形，已加上來源防護並檢查三個執行函式的假設。獨立複審確認 4/4 個來源變異與 18/18 個輸出變異都遭拒。
- **Verify**: Grade S。任務、Knowledge、測試、規格符合度 2/2、Constitution 8/8 均通過，Design 不適用。無 Lean 的 macOS 環境建置、封裝與啟動成功。Vitest 4.0.18 通過 10,407/10,411 項，略過 4 項 Windows 測試。行覆蓋率 98.22%。
- **Quality Log**: plan 首輪 FAIL 後實測基準 0/32 差異並移除 CI 變異，第二輪 WARN 建議分列本機與手動 CI 結果。review 首輪 WARN 的假設檢查缺口已修正，第二輪 PASS。

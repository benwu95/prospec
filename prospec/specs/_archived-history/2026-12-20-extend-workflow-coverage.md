# extend-workflow-coverage — Archive Summary

- **Archived**: 2026-12-20
- **Original Created**: 2026-12-20T03:37:35.194Z
- **Quality Grade**: S
- **Issue**: #532
- **Plan Decision**: plan (graded_by: human)

## User Story

維護者修改評級或歸檔流程時，可以判斷既有模型能否表達新行為，並用回歸案例辨識漏套評級上限、跨件衝突及預檢後的目標變動。

## Affected Modules

| Module | Impact | Description |
|--------|--------|-------------|
| tests | High | 擴充 Lean 配對比對與 TLA+ 批次模型，從三個維護入口連到同一張判斷表。 |

## Requirements

| REQ ID | Status | Description |
|--------|--------|-------------|
| REQ-TESTS-174 | ADDED | 檢查同批衝突、獨立項目發布、目標改指與兩種故障反例。 |
| REQ-TESTS-159 | MODIFIED | 證明開啟延後擷取提示時，原始與最終等級只有 S 會降到 A。 |
| REQ-TESTS-160 | MODIFIED | 每筆輸入都比對兩個旗標值，分開驗證既有錯誤評級和漏套上限。 |
| REQ-TESTS-164 | MODIFIED | 規劃時分別評估兩種方法，審查和驗證時區分新增、沿用、不適用與未執行。 |

## Completion

- **Tasks**: 10/10 (100%)。另有 4/4 項驗證任務完成，無手動待辦。
- **Acceptance Criteria**: 8/8 個凍結情境。

## Review & Verify

- **Review**: 5 輪，0 critical、4 major，均已解決。文件契約會驗出反向指令、失效連結與錨點衝突，導言同詞或 CRLF 不再誤報。
- **Verify**: Grade S。任務、規格、Constitution、Knowledge、測試皆 PASS，設計不適用。Vitest 4.0.18 共 393 個測試檔通過，11,092 項通過，4 項 Windows 專用測試在 macOS 跳過，行覆蓋率 98.28%。
- **Quality Log**: Plan 的 agent sync 呼叫鏈已修正為 mergeManagedDoc。前四輪 Review 的 WARN 涵蓋指令方向、範例結尾、變異範圍、換行、HTML 遮蔽與重複錨點。經授權續審，第五輪 PASS，無 FAIL。

## 驗證範圍

- Lean 4.24.0 通過 4 項證明。1,296 組輸入各跑兩次，2,592 筆原版比對無差異。移除上限出現 16 筆差異，既有 C → A 故障出現 1,286 筆差異。
- TLC 308bdb6 的單件及批次模型各探索 2,920 和 9 個相異狀態。略過衝突或重查分別違反 NoConflict 和 NoChangedTarget。實作邊界由 archive-dry-run.service 的 42 項測試對照。
- 維持按需執行。共用 Skill、下游安裝與必要 CI 未增加形式工具。重現方式見 `tests/lean-grade/README.md` 與 `tests/workflow-model/README.md`。

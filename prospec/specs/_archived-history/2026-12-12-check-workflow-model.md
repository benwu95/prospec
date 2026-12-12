# check-workflow-model — Archive Summary

- **Archived**: 2026-12-12
- **Original Created**: 2026-12-12T19:44:14.102Z
- **Quality Grade**: S
- **Issue**: #489
- **Plan Decision**: plan (graded_by: human)

## User Story

維護者可檢查單一 standard change 的建議路由與直接寫入結果，在明確的環境條件下檢查進度，並用真實 CLI 重播模型找到的反例。

## Affected Modules

| Module | Impact | Description |
|---|---|---|
| tests | Medium | 加入維護者選用的 TLA+ 模型、TLC 設定和重播說明，沿用既有 TypeScript fixture。 |

## Requirements

| REQ ID | Status | Description |
|---|---|---|
| REQ-TESTS-161 | ADDED | 分開檢查路由與歸檔准入、直接驗證、證據及有條件進度。 |
| REQ-TESTS-162 | ADDED | 固定工具版本並記錄搜尋、變異反例與歷史重播結果。 |

## Completion

- **Tasks**: 8/8 (100%)，另完成 5/5 項驗證。
- **Acceptance Criteria**: 5/5。TLC 搜尋 2,920 個不同狀態，無違規或非預期死結，取得一般歸檔與人工等待見證。錯誤讀取舊 A 時，第 9 個狀態的 C 觸發路由反例。實際 CLI 拒絕歸檔。另比對 812258cf 和 74079a6f 的 seed 549 四例，切換 scale 超出模型範圍。

## Review & Verify

- **Review**: 1 輪，0 critical、0 major。保留 1 項 minor，tests/workflow-model/README.md:9 未明列重播命令需 Bash 或 Zsh，dash 不適用。
- **Verify**: Grade S，任務、Knowledge、測試、規格 2/2、Constitution 8/8 均 PASS，Design 不適用。Vitest 4.0.18 在 macOS 通過 10,407/10,411 項，略過 4 項 Windows 測試。
- **Quality Log**: plan WARN 建議區分 metadata 豁免與證據失效、辨明重試上限、單獨記錄完整模型的結果。三項均已反映在模型與維護文件。

## Reproduction

TLA+ v1.8.0，Java 21。下載、SHA-256 比對與啟動檢查合計 1.224 秒。兩次獨立 JVM 的完整搜尋分別為 412 與 411 毫秒。模型選用兩次重試，預設為三次。只在維護者本機注入讀取舊評級的錯誤，TLC 以 exit 12 找到反例。重播見 tests/workflow-model/README.md。

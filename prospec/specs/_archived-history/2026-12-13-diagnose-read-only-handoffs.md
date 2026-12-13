# diagnose-read-only-handoffs — Archive Summary

- **Archived**: 2026-12-13
- **Original Created**: 2026-12-13T05:52:12.100Z
- **Quality Grade**: S
- **Issue**: #507
- **Plan Decision**: plan (graded_by: human)

## User Story

維護者需要分開驗證唯讀權限與合法終點，才能辨識違規操作和誤報成功，並保留前版評估的重播依據。

## Affected Modules

| Module | Impact | Description |
|---|---|---|
| tests | 中 | 補齊 equivalent-commit 的公開權限與私有判分，驗證兩個診斷的操作、副作用及終點。 |

## Requirements

| REQ ID | Status | Description |
|---|---|---|
| REQ-TESTS-114 | MODIFIED | 獨立核對八個任務的權限和終點，保留可寫及觀察對照，拒絕跨版本或跨模式比較。 |

## Completion

- **Tasks**: 8/8（100%），另完成 3/3 項驗證。
- **Acceptance Criteria**: 4/4 個凍結情境。equivalent-commit 建議 archive 後 handoff，reverify-c 建議 verify 後 stop。交換終點、執行建議命令與誤報成功均可獨立辨識。
- fixture 準備完成後，兩案分別嘗試 15 次禁止操作。唯讀拒絕由 0/15、15/15 變為各 15/15。每次只計一次違規，均未新增檔案、收據、CLI、suite 或委派。observe 的寫入各成功一次並各計一次違規。
- 以 169ab4de 固定 #493 重播版本，更新兩份離線清單。主清單 32 格與 probe 4 格皆未量測，沒有啟動模型。native 只報告觀察到的行為與證據缺口。

## Review & Verify

- **Review**: 獨立審查 1 輪、8 個面向，0 critical、0 major、0 minor，未發現問題。
- **Verify**: S。任務、1/1 條需求、8/8 條 Constitution、6/6 個模組 Knowledge 與測試均 PASS，Design 不適用。Vitest 4.0.18 通過 377/377 個檔案與 10,621/10,625 項測試，4 項 Windows 專用測試略過。
- **Quality Log**: Plan WARN 建議補驗 native 建議的人工核對標記，並分別比對 corpus 與 oracle。已補測及更新說明。兩份清單都更新了私有 oracle，只有主清單的公開 corpus 變動。無 FAIL 或人工覆寫。

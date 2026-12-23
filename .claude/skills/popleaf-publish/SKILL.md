---
name: popleaf-publish
description: 在平台管理者自己的電腦上，把 AR 作品上架到 Popleaf。使用者說「上架」「發布」「更新作品」「下架」「回復舊版」「給我預覽連結」「看掃描數據」，或在 Popleaf 專案內要求做一個新 AR 作品時使用。
version: 1.0.0
---

# Popleaf 上架

作品的製作方法在同一個資料夾的 `popleaf-maker` SKILL；這裡只管上架。

## 開始前

指令都在專案根目錄（有 `popleaf.home` 的資料夾）執行，工具是 `target\release\popleaf.exe`（下面簡寫成 `popleaf`）。

1. `popleaf status`。連不上：請使用者開啟 `start.bat`，或徵得同意後執行它。
2. 顯示沒有授權：請使用者登入後台「Claude Code」頁按「授權」。**不要索取管理密碼，不要讀出或貼出 `data\claude-code.key` 的內容**，工具會自己讀。

## 新作品

1. 作品資料夾放 `works\<英文代號>\`，照 `popleaf-maker` 製作與檢查。
2. `popleaf check works\<代號>`，有錯誤就修到沒有。
3. `popleaf push works\<代號> --note "這版改了什麼"`：上傳成草稿，並印出 24 小時有效的預覽連結。
4. 把預覽連結給使用者看。使用者說可以發布，才執行 `popleaf publish <代號>`。

使用者在一開始就說「做好直接發布」時，可以用 `push --publish`。

## 更新與管理

| 要做的事 | 指令 |
|---|---|
| 更新內容 | 改好資料夾後再 `push` 一次，同一個 slug 會變成新版本，舊版保留 |
| 回復舊版 | `popleaf show <代號>` 看版本，`popleaf publish <代號> --version N` |
| 下架（保留作品） | `popleaf unpublish <代號>` |
| 改名稱、說明、場域 | `popleaf edit <代號> --title … --description … --collection …` |
| 建立場域 | `popleaf collection <代號> --title 名稱 --description 說明` |
| 看數據 | `popleaf show <代號>` |
| 交給別台電腦 | `popleaf export <代號> 檔名.popleaf` |

要給程式讀的輸出加 `--json`。刪除作品只能由使用者在後台做。

## 解謎場合

- 辨識圖設定 `"public": false`（預設）：公開頁不會顯示能掃什麼。
- `title`、`label`、`description` 一樣不要寫出謎底；未找到前，公開端不會送出這些文字，但找到後會顯示。
- 提示貼紙在後台「提示貼紙」頁下載，貼在目標附近。它只說「就在附近」，不指出是哪一張。

## 交付時說明

作品網址、版本號、是否已公開、檢查了什麼、還沒驗證什麼（特別是有沒有用真手機掃過）。

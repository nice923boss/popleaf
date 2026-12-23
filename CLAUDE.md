# Popleaf

網頁 AR 平台：手機瀏覽器掃一張圖片，圖片上長出立體動畫。

- 做作品：SKILL `popleaf-maker`；上架：SKILL `popleaf-publish`。作品原始檔放 `works/<slug>/`，可匯入的成品放 `packages/`。兩個資料夾都是使用者要保留的，不要清掉。`works/samples.json` 列出後台「示範作品」一次放入的作品，使用者自己的作品不要加進去。
- 不進版控的本機檔案：`works/local/`、`works/red-hood/audio/`（授權素材）、`packages/red-hood*.popleaf`、`print/`、`公網網址.txt`。不要用 `git add -f` 加進去。
- 改平台程式前先讀 `docs/architecture.md`。

## 規則

- 使用者看得到的文字一律繁體中文，不用破折號；程式碼與註解用英文。
- 對外埠（28560）只能有唯讀路由。會改資料的一律放管理埠（28561），它只綁 127.0.0.1。
- 不讀出、不輸出 `data/claude-code.key`、`tunnel/popleaf_tunnel.json` 的內容。
- `web/scan` 是手機要下載的程式，加套件前先想清楚大小。
- `web/shared/types/` 由 `cargo test` 產生，之後執行 `node web/tools/types.mjs --tidy`。

## 建置與測試

- 全部重建：`build.bat`。只改前端：在 `web/` 執行 `npm run build -w scan|studio|kit`（正式版 exe 內嵌前端，之後仍要重編 exe）。
- 測試：`cargo test --workspace`；前端型別：`npx tsc --noEmit -p scan`（studio、kit 同）。
- 瀏覽器實測工具在 `tools/e2e/`，每支檔案開頭有用法。
- 測試時用別的資料夾與埠：`popleaf serve --home <測試資料夾> --public-port 28660 --studio-port 28661 --metrics-port 28662`，不要碰正式的 `data/`。

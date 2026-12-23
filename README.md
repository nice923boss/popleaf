# Popleaf

手機開網址、對準一張圖片，圖片上就長出立體動畫。不用裝 App、不用登入。主機是一台 Windows 電腦，經 Cloudflare Tunnel 對外。

![小紅帽示範作品](docs/images/red-hood.jpg)

<sub>掃描頁對著合成的測試影片執行的畫面，不是手機實拍。</sub>

**先看限制**：追蹤、幀率、多人的數字都來自合成影片與本機模擬，**還沒有用真的手機掃過**；只在一台 Windows 11 電腦建置與執行過；主機關機，網址就連不上。完整清單在 [GAPS.md](GAPS.md)。

## 特色

- 自寫的 Rust 平面影像追蹤引擎，編成 WebAssembly 在手機瀏覽器執行，不依賴 WebXR 或 AR 服務商。
- 畫面顯示的相機影格，就是算出位置的那一格，立體場景不會慢半拍。
- 掃描端與後台分開在兩個埠。上架路由只在綁 127.0.0.1 的後台，不經過通道。
- Claude Code 可用 `popleaf.exe` 或本機 API 上架。別台電腦的人用 SKILL、提示詞或離線工作台做出 `.popleaf` 檔，由管理者匯入。
- 解謎模式：不公開能掃什麼，「就在附近」貼紙只提示附近有圖。
- 作品檔預先下載到手機並快取，多人同時掃描時排隊下載。

## 安裝

需要 Windows 11、[Rust](https://rustup.rs)（含 Visual Studio C++ Build Tools）、[Node.js](https://nodejs.org) 22.12 以上。

```
git clone https://github.com/nice923boss/popleaf.git
cd popleaf
build.bat
start.bat
```

1. 在視窗裡設定管理密碼。
2. 作品頁按「全部放入並公開」，5 件示範作品一次上架。
3. 列印圖卡，例如 `works\red-hood\images\card.png`，寬 15 公分。

手機瀏覽器只在 https 開放相機，所以要先設定對外網址。需要一個在 Cloudflare 上的網域：

```
winget install Cloudflare.cloudflared
cloudflared tunnel login
target\release\popleaf.exe tunnel-setup popleaf.example.com
```

再到後台「對外網址」頁打開開關，用手機開網址、按「開啟相機」、對準圖片。通道鑰匙存在 `tunnel\`，不要外流。

關閉視窗會縮到右下角系統匣，服務繼續執行。完全停止：系統匣選「結束並停止服務」，或執行 `stop.bat`。

## 做一個新作品

**同一台電腦的 Claude Code**：後台「Claude Code」頁按一次「授權」。之後用 Claude 桌面版 Code 模式開啟這個資料夾，給圖片和想要的風格即可，例如：

> 用 popleaf 做一個新作品：辨識圖是我附的圖片，風格照著它。故事分三段，最後主角揮手說再見。做好後上傳成草稿給我預覽。

**別台電腦的人**：後台「上架與匯入」頁下載製作規則給對方，三選一：

| 檔案 | 適合 |
|---|---|
| `popleaf-skill.zip` | 對方有 Claude Code，能做角色模型 |
| `popleaf-prompt.txt` | 對方用任何聊天 AI，貼上就能用 |
| `popleaf-workbench.html` | 離線網頁，檢查、預覽、打包成 `.popleaf` |

對方交回一個 `.popleaf` 檔，管理者在同一頁拖進去：看檢查結果、換圖片、改名稱、預覽，再決定要不要公開。作品包可以含程式，公開前先確認來源。

## 內附作品

「作品」頁（還沒有作品時）或「上架與匯入」頁按一次，全部放入並公開。已經有的不會覆蓋。

| 作品 | 要列印的圖 | 擺法與寬度 |
|---|---|---|
| 小紅帽與餓肚子的大野狼 | `works\red-hood\images\card.png` | 桌面，15 公分 |
| 退潮了，誰在家？（彈塗魚） | `works\tide-who-is-home\target.png` | 貼牆，40 公分 |
| 小鳥的捉迷藏（只用提示詞做的） | `works\library-bird\images\card.png` | 桌面，15 公分 |
| 貓頭鷹的窗 | `works\owl-window\images\card.png` | 貼牆，40 公分 |
| 小鳥的小島 | `works\bird-island\images\card.png` | 桌面，15 公分 |

清單在 `works\samples.json`。`packages\` 另有可以直接傳給別人匯入的 `.popleaf` 檔。

![小鳥的捉迷藏、貓頭鷹的窗、小鳥的小島](docs/images/cards.jpg)

![退潮了，誰在家？](docs/images/tide.jpg)

小紅帽的配樂與音效是授權素材，不能散布，所以這裡的版本沒有聲音。想要聲音，把自己的 mp3 放進 `works\red-hood\audio\`，檔名見 `scene.js` 開頭的 `names`。

## 解謎活動

- 圖片預設不公開：訪客看不到能掃什麼。
- 一個場地一個場域，用場域網址，手機只載入那個場地的作品。
- 在目標附近貼「就在附近」貼紙：後台「提示貼紙」頁下載 SVG、PNG。

## 其他

| | |
|---|---|
| 已知限制、還沒驗證的事 | [GAPS.md](GAPS.md) |
| 架構與量測數據 | [docs/architecture.md](docs/architecture.md) |
| 場景程式說明 | [kit/guide/references/scene.md](kit/guide/references/scene.md) |
| 測試 | `cargo test --workspace` |
| 列印用 PDF | `python tools/print.py popleaf.example.com`（要 Playwright） |
| 備份 | 複製 `data\` 與 `tunnel\` |
| 忘記密碼 | `target\release\popleaf.exe reset-password` |

## 授權

程式與內附作品採 MIT，見 [LICENSE](LICENSE)。介面字型 jf open 粉圓採 SIL OFL 1.1，見 [OFL.txt](web/shared/fonts/OFL.txt)。其他套件依各自授權。

製作者：黃政文

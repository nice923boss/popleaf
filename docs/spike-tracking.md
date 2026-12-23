# Spike 報告：自寫 Rust／WASM 圖片追蹤引擎

日期：2026-12-23　標記：[Spike]，結論為通過，程式已轉為正式 crate（`crates/tracker`）。

## 要回答的問題

手機瀏覽器內，能否用自寫的 Rust 引擎辨識一張圖片，並讓 3D 內容在人走動時貼著圖片不滑動？

## 為何自寫

| 方案 | 結論 |
|---|---|
| WebXR image tracking | iOS Safari 不支援，排除 |
| 8th Wall | 託管服務已於 2026-02-28 關閉，核心引擎只釋出封閉 binary |
| MindAR、AR.js | 可用，但抖動與大角度表現有負面評價，且無法與伺服器端共用評分程式 |
| 自寫 Rust | 伺服器編譯目標圖、評分，瀏覽器追蹤，全部同一份程式碼 |

## 成功標準與結果

素材：一張實體書封面照片（有著作權，未收進 repo），校正後當參考圖；以 Blender 規格的針孔相機模型合成 11 段 640×360 影片（含模糊、雜訊、遮擋、低光、反光、滾動快門、出鏡再入鏡），每格有真值姿態。

| 標準 | 門檻 | 實測 |
|---|---|---|
| 追蹤覆蓋率 | 95% 以上 | 11 段皆 100% |
| 首次鎖定 | 0.5 秒內 | 第 1 格 |
| 平面對位誤差（中位） | 1 px 以內 | 0.10 到 0.29 px |
| 高處誤差（離紙面半個圖寬，中位） | 2 px 以內 | 10 段 0.09 到 0.36 px，特寫反光段 2.64 px |
| 靜置抖動（中位） | 0.1 px 以內 | 0.00 到 0.03 px |
| 未知焦距自校正 | 誤差 2% 以內 | 11 段皆在 0.7% 以內 |
| 單格耗時（WASM，桌機） | 5 ms 以內 | 中位 1.3 到 1.8 ms |
| 誤鎖（11 個目標、200 段無關畫面） | 0 | 0 |

真實照片：

- 書封實拍照加模擬晃動：60 格全部鎖定，框線貼齊封面邊緣（目視）。
- 一張 AR App 截圖（封面大半被 3D 物件蓋住）：第 6 格鎖定，之後 84 格維持。

重跑方式：

```
cargo build --release --examples
# spike/data 沒有收進 repo：自備一張平面圖片當參考圖（spike/data/cover.png，灰階版 cover.gray），
# 再執行 spike 內的 make_sequences.py、make_multi.py 產生測試影片（約 1.2GB）
target/release/examples/eval.exe spike/data/cover.gray 1400 1385 spike/data/seq
target/release/examples/multi.exe spike/data/multi
node spike/wasm_bench.mjs b_handheld d_fast
```

## 限制

- 測試影片是合成的；實體 iPhone、Android 尚未實測，列入 `GAPS.md`。
- 引擎假設圖片是平的。書頁明顯彎曲時，邊緣會有幾 px 偏差。
- 大面積漸層、沒有紋理的圖無法辨識（11 張測試圖中有 1 張），後台評分會先擋下。
- 圖片完全離開畫面時內容會淡出，不做空間延伸追蹤。

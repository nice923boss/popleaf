# 檔案格式

`.popleaf` 是改了副檔名的 ZIP，`popleaf.json` 在最上層（或唯一的一層資料夾內）。

```
作品/
├─ popleaf.json      設定（必要）
├─ images/target.png 辨識圖（必要）
├─ scene.js          場景腳本
├─ models/*.glb      模型
├─ audio/*.mp3       聲音
└─ src/ 或 _開頭     工作檔，打包時略過
```

## popleaf.json

欄位名稱要完全相同，多寫未列出的欄位會被退回。

```json
{
  "schema": 1,
  "slug": "pond-frog",
  "title": "荷塘的早晨",
  "description": "青蛙從荷葉間跳出來。",
  "credit": "插畫、場景與動畫：○○",
  "targets": [
    { "id": "card", "image": "images/target.png", "label": "荷塘卡片", "widthMm": 150, "public": false }
  ],
  "scene": { "posture": "table", "script": "scene.js", "hint": "點一點青蛙" }
}
```

| 欄位 | 規則 |
|---|---|
| `schema` | 固定 1 |
| `slug` | 網址用，2 到 48 字，小寫英文、數字、連字號；不可用 `import` |
| `title` | 1 到 60 字 |
| `description` | 600 字以內，選填 |
| `credit` | 作者與素材來源，選填 |
| `collection` | 場域代號，通常留給管理員填，不寫 |
| `cover` | 封面圖路徑，選填 |
| `targets` | 1 到 20 張圖，每張都會播同一個場景 |
| `targets[].widthMm` | 印出來的寬度，10 到 20000 公釐 |
| `targets[].public` | `true` 才會在作品頁給人看到這張圖；解謎用一律 `false` |
| `scene.posture` | `table` 平放，`wall` 貼牆 |
| `scene.script` | 場景腳本路徑。`script` 與 `layers` 至少要有一個，可以並用 |
| `scene.hint` | 沒有章節的場景才會出現的開場提示。有章節時，把操作提示寫進第一章的 `text` |
| `scene.ambient` | `{ "src": "audio/bg.mp3", "volume": 0.4 }` 背景聲，循環播放 |
| `scene.captions` | `[{ "at": 1, "to": 5, "text": "…" }]`，給沒有章節的作品用 |

## 不寫程式：layers

`scene.layers` 直接擺素材，最多 40 個。

```json
"layers": [
  { "type": "model", "src": "models/frog.glb", "place": { "position": [0, 0, 0.1], "rotation": [0, 20, 0], "scale": 0.5 }, "animation": "idle", "enter": "pop" },
  { "type": "video", "src": "video/fairy.mp4", "width": 0.6, "standing": true, "looped": true, "alpha": { "mode": "chroma", "color": "#00ff00" } },
  { "type": "image", "src": "images/cloud.png", "width": 0.3, "standing": true, "float": true }
]
```

- 單位與方向同場景腳本：圖寬是 1，x 右、y 離開紙面、z 朝圖下緣。`rotation` 是角度。
- `enter`：`pop` 彈出、`fade` 淡入、`none`。
- 影片透明背景 `alpha.mode`：`none`、`chroma`（去背色，另有 `tolerance` 預設 0.32、`softness` 預設 0.1）、`sideBySide`（左彩色、右黑白遮罩）、`stacked`（上彩色、下遮罩）。後兩種邊緣最乾淨。影片用 H.264 MP4，長邊 1280 以內。

## 限制

- 可以放的檔案：json js mjs glb gltf bin png jpg jpeg webp svg hdr mp4 webm mp3 m4a ogg wav woff2 ttf txt vtt
- 整包 200MB、1500 個檔案以內；建議 25MB 以內，觀眾是用行動網路下載
- 模型合計建議 25 萬個三角形以內，單張貼圖 4MB 以內
- 檔名用英文、數字、連字號、底線
- 辨識圖短邊至少 240 像素，長寬比不超過 4:1

# 場景腳本

`scene.js` 匯出一個函式，平台呼叫它一次，之後每一格呼叫它回傳的 `update`。不能寫 `import`，three.js 由參數 `ctx.THREE` 給（r188）。

```js
export default async function (ctx) {
  const { THREE, root, card, assets, kit, onTap, say, play, night } = ctx
  const frog = await assets.glb('models/frog.glb')
  root.add(frog.scene)
  return {
    tall: 0.6,
    update(dt, t) {},
    chapters: [{ name: '醒來', text: '荷塘的早晨。', length: 8, enter() { frog.play('idle') } }],
  }
}
```

## 座標

- 原點在圖片中心，**圖片寬度 = 1**，高度是 `card.height`（正方形圖是 1）。
- x 向右、**y 離開紙面**、z 向圖片下緣（靠近觀眾）。
- 貼牆時座標不變，但要多轉一次，見下方「貼牆」。
- 角度一律弧度（只有 `popleaf.json` 的 layers 用角度）。
- 內容放在圖片範圍內（x 在 -0.5 到 0.5）。高度 0.4 到 0.9 最好看，太高會跑出手機畫面。
- 圖片可能不是正方形：直式圖照正方形做；橫式圖用 `card.height` 當深度，把地面做成橢圓（`scale.z`），位置的 z 也乘上它。整個島等比縮小會讓兩側空著。

## ctx

| 名稱 | 用途 |
|---|---|
| `THREE` | three.js |
| `root` | 所有東西加到這裡 |
| `card` | `{ id, label, width: 1, height, widthMm, posture }` |
| `assets.glb(路徑)` | 回傳 `{ scene, clips, mixer, play(名稱, { fade, loop, speed, from }) }`。每次都是新的一份。動作由播放器推進，**不要自己呼叫 `mixer.update`** |
| `assets.texture / sound / json / url(路徑)` | 貼圖、聲音、資料、網址。路徑相對作品資料夾 |
| `kit` | 植物、光、水、角色走路等工具，見 [素材工具](kit.md) |
| `onTap(物件, (點) => {})` | 點到物件或它的子物件。重疊時最近、最內層的回應。`點` 是 `root` 的座標，放進別的群組要先換算：`島.worldToLocal(root.localToWorld(點.clone()))` |
| `play(聲音, { volume, rate, loop, delay })` | 播放，回傳 `{ stop(淡出秒數) }` |
| `say(文字, 秒數)` | 臨時顯示一句話，例如點到東西時。會蓋住章節字幕，時間到了再換回來 |
| `night(0 到 1, 秒數)` | 把燈光與相機畫面一起調暗成月夜；0 回到白天 |
| `next()` | 進入下一章。觀眾遲遲不動時可以由腳本呼叫 |
| `lite` | 手機較慢時為 `true`，數量減半 |
| `calm` | 使用者要求減少動態時為 `true`，不要晃動與閃爍 |
| `camera`、`renderer` | 需要時才用，不要修改 |

## 回傳值

| 名稱 | 用途 |
|---|---|
| `update(dt, t)` | 每一格。`t` 從第一次看到圖開始算，看不到圖時停住 |
| `chapters` | 章節陣列，見下 |
| `tall` | 最高的東西有多高（圖寬為單位），預設 0.8 |
| `dispose()` | 離開時收尾，例如停掉循環音樂 |

## 章節

```js
{ name: '跳過荷葉', text: ['第一句。', '第二句。'], length: 12, enter() {}, update(dt, t) {}, leave() {} }
```

- 章節只往前走。`length` 秒後「下一頁」箭頭亮起，由觀眾自己按；最後一章的箭頭換成打勾。
- `text` 給陣列會依序顯示，每句約 `2 + 字數 × 0.17` 秒。每句 24 字以內。
- 觀眾可能在上一章演到一半就按下一頁，所以每個 `enter()` 開頭先把角色擺到該章的起點。
- 重新開始會重新執行整個腳本，不需要自己歸零。

## 貼牆

座標不變：y 朝觀眾，牆上的「上」是 `-z`。先轉一次，裡面就是平常的站立世界（x 右、y 往上、z 朝觀眾）：

```js
const page = kit.page({ hole: [0.42, 0.4], inside: '#5d6f8f' })   // 紙面不用轉
const wall = kit.group()
wall.rotation.x = -Math.PI / 2
const ledge = kit.group()                                          // 角色與植物都放這裡
ledge.position.set(0, -0.19, 0.1)
ledge.rotation.x = 0.38                                            // 往觀眾傾 22 度
wall.add(ledge)
root.add(page, wall)
```

- **地面要前傾 0.35 到 0.45 弧度**。觀眾平視，水平的地面只看得到一條線。傾斜後東西仍垂直於地面，看起來會稍微往前倒，這是正常的。
- **出場先在洞裡縮小、擺平，穿出來再放大、前傾**。`kit.page` 的紙是一整片，東西在紙的高度比洞大，就會被紙面切過。
- **洞裡要有背景，而且做成碗**：中間往後退 0.3，四邊往前彎到紙的後面。平的背景從下面或側面看會看到邊緣，小朋友就是從下面看。
- **背景不能比海報大**，左右各留 0.03，不然會從海報後面露出來。
- 重心放在圖片下半部。`tall` 是朝觀眾凸出多少，0.4 到 0.6 就夠，太多會貼到臉上。
- 完整範例是 SKILL 的 `templates/scene-wall.js`，用 `new … --posture wall` 建立。

## 聲音

- 背景聲寫在 `popleaf.json`：`"ambient": { "src": "audio/bg.mp3", "volume": 0.35 }`，會自己循環、看不到圖時停。單次音效用 `assets.sound` 加 `play`。
- 平台不附聲音檔。來源：自己錄、使用者提供、授權允許公開散布的音效庫（寫進 `credit`），或用程式合成水聲、風聲、點擊聲。沒有就不放，不要留空檔。
- 循環聲頭尾要接得起來，10 到 30 秒、MP3 96 到 128 kbps。

## 時間與表演

```js
kit.perform(async (cue) => {
  await cue(1.2)                                  // 等 1.2 秒
  await cue.run(0.6, (k) => { box.scale.setScalar(kit.ease.back(k) + 1e-4) })  // 0.6 秒內 k 從 0 到 1
  await cue(actor.go([[0.1, 0.2], [0.2, 0]]))     // 等角色走到
})
```

**新的 `perform` 會中斷前一段**，包括該章還沒演完的部分。所以 `onTap` 裡的小反應（跳一下、揮手）不要用 `perform`：設一個變數，在 `update` 裡遞減，範例的小鳥就是這樣做。看不到圖時一起暫停。不要用 `setTimeout`、`requestAnimationFrame`、`Date.now()`：圖片離開畫面時它們不會停，畫面會跟故事錯開。

## 容易出錯的地方

- 縮放不要用 0，會讓陰影計算出錯；用 `1e-4`。
- 要投影的物件設 `castShadow = true`，地面設 `receiveShadow = true`。透明平面不要投影。
- 材質用 `MeshStandardMaterial`，`roughness` 0.7 到 1。平台已打好燈，不要自己加燈，最多加一盞沒有陰影的小點光。
- `onTap` 綁在角色群組上，不要綁在細小的零件上，手指點不到。太小的東西包一顆看不見的球：`new THREE.Mesh(球, new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }))`。
- 解謎時，答案被樹叢擋住就會先點到樹叢，從幾個方向都試點一次。
- 不要每一格 `new` 物件，手機會頓。向量先建好重複用。
- 同樣的東西超過 20 個用 `THREE.InstancedMesh`。
- 瀏覽器要等觀眾碰過螢幕才准出聲，所以不能只靠聲音傳達內容，字幕要寫完整。

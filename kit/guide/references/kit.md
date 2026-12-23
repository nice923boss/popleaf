# 素材工具 ctx.kit

都是程式算出來的，不增加下載量。`create` 類函式回傳 three.js 物件，加到場景即可；風吹、閃爍、水波會自動動。

位置清單 `at` 的格式是 `[[x, z], [x, z, 高度], …]`。

## 地面與植物

| 函式 | 參數（括號為預設） |
|---|---|
| `terrain(地形物件, { cells (128), outside (0) })` | 先把地形加進場景再呼叫。回傳 `ground(x, z)` 給高度，座標是地形上一層群組的；`ground.lift(位置清單)` 補上高度。`cells` 是取樣格數，地形很細才加大；`outside` 是地形範圍外的高度 |
| `scatter({ radius: [寬, 深], hole, center }, 數量, 間距, random)` | 撒點，回傳位置清單，可再 `.filter(([x, z]) => …)` |
| `tree({ height (0.7), crown (0.2), seed, lean, leaves: [暗, 中, 亮], bark })` | 圓頂樹 |
| `bush({ crown (0.09), seed, leaves })` | 矮樹叢，高度約是 `crown` 的 1.6 倍 |
| `grass({ at 或 area, count (160), height (0.05), colors, seed })` | 草 |
| `fern({ size (0.12), fronds (8), colors, seed })` | 蕨類 |
| `flowers({ kind, at, colors, size (0.045), height (0.08), seed })` | `kind`：`daisy` `poppy` `tulip` `bell`。`.grow(0 到 1)` 長出來，`.poke(x, z)` 讓附近的花彈一下 |

## 紙面與水

| 函式 | 參數 |
|---|---|
| `page({ center, hole: [半寬, 半高] (0.42), inside })` | 圖片中間撕開一個洞，露出下面。`.open` 0 到 1 打開；`.ripple(x, z, 強度)` 紙面起伏；`.shine` 發光。`hole` 要給陣列。撕開的毛邊與捲起來的紙會比 `hole` 再大約 0.05，旁邊的標題文字要留距離 |
| `water({ radius: [寬, 深] (0.1), deep, shallow, foam, opacity })` | 橢圓水池，`.poke(x, z)` 起漣漪。只有橢圓；要別的形狀就用地形蓋住邊緣，或自己做平面 |

圖片下方有洞，所以東西可以從 y 負值升上來，像從書裡長出來。

## 光與粒子

| 函式 | 參數 |
|---|---|
| `fireflies({ area: { radius }, count (60), color, size, height: [低, 高] })` | 螢火蟲，`.level` 0 到 1 |
| `dust({ … })` | 陽光裡的細塵，參數同上 |
| `beams({ color, count (5), height (1.3), width (0.6), strength (0.3) })` | 光束，`.level` 0 到 1 |
| `burst({ look, colors, count (240), size, gravity })` | `look`：`spark` `petal` `paper`。`.fire(x, y, z, 數量, 速度)` 噴一次 |
| `contact(半徑 (0.1), 深淺 (0.42), 顏色)` | 腳下的接觸陰影，小東西看起來才不會飄 |
| `halo(半徑, 顏色, 強度)` | 柔光圈，提示「這裡可以點」。淡入淡出改 `.material.opacity` |

光與粒子不會擋住點擊。

## 角色

```js
const hero = kit.actor(await assets.glb('models/girl.glb'), { ground, scale: 0.4, rest: 'idle', stride: { walk: 0.46 } })
island.add(hero.object)
hero.stand(0, 0.3)                       // 站定；第三個參數是面向（點 [x, z] 或弧度，0 面向圖下緣）
await hero.go([[0.1, 0.1], [0.2, -0.1]], { clip: 'walk', speed: 0.2 })
hero.turn([0, 0.4])                      // 轉向某個點
await cue(hero.act('wave'))              // 播一次動作，回傳秒數，結束後回到 rest
hero.rest('afraid')                      // 換待機動作
```

`stride` 是縮放 1 時走一輪前進的距離，`popleaf.mjs model` 會量出來（腳骨要叫 `foot_l`、`foot_r`）。填對了腳才不會滑。`go` 被新的 `go` 或 `stand` 打斷時不會結束，所以放在 `perform` 裡等它。

`go` 預設面向前進方向。螃蟹橫走、角色倒退時加 `facing`（點 `[x, z]` 或弧度）：`crab.go([[0.2, 0.1]], { clip: 'walk', facing: 0 })`。

## 小工具

- `ease.linear / in / out / inOut / back / spring`、`clamp(x)`、`mix(a, b, k)`、`smooth(t, 開始, 結束)`
- `random(seed)` 回傳固定順序的亂數函式，另有 `.range(低, 高)`、`.pick(陣列)`。不要用 `Math.random()`，每次重看都不同就無法檢查
- `new kit.Spring(值, 目標, 硬度, 阻尼)`，每格 `.step(dt)`
- `group()` 建立群組；`face(物件)` 讓平面一直面向觀眾；`wind.strength.value` 風的強弱

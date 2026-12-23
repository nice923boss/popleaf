# 鍛造管線

用 Python 描述形狀，產出帶骨架、動作、手繪感貼圖的 GLB。需要 Python 3.10 以上：

```
python -m pip install numpy scipy scikit-image pillow xatlas fast-simplification
python <skill>/forge/make.py <skill>/forge/example/frog.py frog 作品/models/frog.glb --draft
node <skill>/tools/popleaf.mjs model 作品/models/frog.glb --clip wave
```

`--draft` 貼圖減半，試形狀時用；定稿拿掉。預設用「處理器數減 2、最多 10」個程序，記憶體不夠時加 `--workers 4`。先讀 `forge/example/frog.py`，它是一隻有四個動作的青蛙加一朵蓮花，照著改最快。你的檔案放在作品的 `src/`，打包時會略過。

## 一個模型

```python
def frog():
    return Model('frog', [
        Part('body', body, (-0.3, 0, -0.3), (0.3, 0.6, 0.3), 0.007, 5200, skin, bones='hips'),
    ], bones=BONES, clips={'idle': …}, texture=1024, ground=0.0)
```

`Part(名稱, 形狀, 最小角, 最大角, 取樣間距, 三角形數, 上色函式, bones, detail)`

- 範圍要比形狀大一點。印出 `body is cut off at +y, -z` 就是那幾側切到了，放大那一側的範圍。
- 間距越小越細也越慢：身體 0.006 到 0.008，手指、眼睛 0.003 到 0.005。
- `bones` 是骨頭名稱，或權重函式。會彎的地方（手肘、脖子）用 `near({'arm_l': (起點, 終點, 1), 'hand_l': (起點, 終點, 1)})` 混合。
- `detail` 大於 1 分到較多貼圖面積，臉用 1.5 到 2。

座標：x 右、y 上、z 朝觀眾，腳底在 y = 0，總高約 0.6 到 1。

## 形狀（sdf.py）

`ball(中心, 半徑)` `egg(中心, (rx, ry, rz), 旋轉角度)` `stick(a, b, 半徑a, 半徑b)` `tube([(x, y, z, 半徑), …], 段數)` `ring(中心, 大半徑, 小半徑)` `box(中心, 半尺寸, 圓角)` `lathe([(y, 半徑), …])`

組合：`melt(a, b, k=0.03)` 或 `a.melt(b, k)` 圓滑融合，`a.carve(b, k)` 挖掉，`a | b` 直接相加，`a & b` 交集，`.shell(厚度)` 變薄殼，`.mirror()` 左右對稱，`.move() .turn() .bump(函式)`。

頭身比抓 1:1 到 1:1.5，手腳粗短、轉角用 `melt` 融圓，就會有童書感。

## 上色（paint.py）

```python
def skin(b):
    c = mix(b.flat('#58b947'), rgb('#f3eec2'), step(b.z, 0.12, 0.05))
    return b.paint(c, flow=(0, 1, 0), width=0.007, length=0.05, amount=0.45)
```

`b.x b.y b.z b.p b.n` 是每個點的座標與法線。`step(值, 分界, 柔和)` 做漸變，`noise(b.p, 大小, 種子)` 做斑點，最後交給 `b.paint` 加上筆觸、凹處陰影、上方受光。臉上的嘴、腮紅用座標算距離畫上去。

## 骨架與動作（rig.py）

```python
# (名稱, 上一層, 轉動中心)
BONES = [('root', None, (0, 0, 0)), ('hips', 'root', (0, 0.2, 0)), ('head', 'hips', (0, 0.36, 0.04)), ('eye_l', 'head', (0.09, 0.5, 0.1)), ('arm_l', 'hips', (0.15, 0.3, 0.08))]
rig = Rig(BONES, rest={'eye_l.sy': 1})
clips = {
    'idle': rig.clip(4, {0: {}, 60: {'eye_l.sy': 1}, 62: {'eye_l.sy': 0.1}, 65: {'eye_l.sy': 1}}, waves={'hips.sy': (0.02, 2, 0)}),
    'wave': rig.clip(2, {0: {'arm_l.rz': 0}, 9: {'arm_l.rz': 62}, 46: {'arm_l.rz': 0}}, loop=False),
}
```

- 每秒 24 格。`{格數: {'骨頭.通道': 值}}`，通道有 `rx ry rz`（角度）、`tx ty tz`、`s sx sy sz`。
- 某一格沒寫到的通道不設關鍵格，會在前後兩格之間補間。
- `waves={'骨頭.通道': (幅度, 圈數, 相位)}`：在關鍵格之上再加一條正弦波，做呼吸、搖擺。幅度單位同該通道；圈數是整段動作裡來回幾次，循環動作要用整數才接得起來；相位 0 到 1 是起點，左右腳差 0.5。
- `Rig(rest={…})`：每個動作的起始姿勢，格式同一格。模型捏的時候手臂張開，就在這裡寫 `'arm_l.rz': -50` 放下來，所有動作都從它開始，不用每個都重寫。會用到縮放的骨頭也在這裡寫 1，換動作時大小才不會跳。
- `dangles=[(骨頭, 尾端位移, 硬度, 阻尼, 重力)]` 讓耳朵、尾巴、辮子慢半拍。
- 走路做原地循環，腳骨取名 `foot_l`、`foot_r`，`popleaf.mjs model` 就能量出 `stride`（向前或橫向）。量得出來的條件：一隻腳貼地往後滑、另一隻抬起往前；兩腳同時離地或都貼著地就沒有。

正負方向容易弄反：先做一個大角度，拍圖確認，再收小。

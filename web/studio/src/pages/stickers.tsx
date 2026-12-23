import { useState } from 'react'
import art from '../../../shared/sticker.svg?raw'
import { Button, Page } from '../ui.tsx'

/** Whole sticker in centimetres, and how many fit on a sheet of A4. */
const SIZES = [
  { cm: 5, across: 3, down: 5, far: 0.9 },
  { cm: 8, across: 2, down: 3, far: 1.4 },
  { cm: 12, across: 1, down: 2, far: 2.1 },
]
const PNG = 2000

const Art = () => <div className="art" dangerouslySetInnerHTML={{ __html: art }} />

function save(blob: Blob, name: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
}

const svg = () => new Blob([art], { type: 'image/svg+xml' })

async function png() {
  const image = new Image(PNG, PNG)
  const url = URL.createObjectURL(svg())
  try {
    image.src = url
    await image.decode()
    const canvas = Object.assign(document.createElement('canvas'), { width: PNG, height: PNG })
    canvas.getContext('2d')!.drawImage(image, 0, 0, PNG, PNG)
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done))
    if (!blob) throw new Error('這個瀏覽器無法產生 PNG，請改下載 SVG')
    save(blob, 'popleaf-sticker.png')
  } finally {
    URL.revokeObjectURL(url)
  }
}

export function StickersPage() {
  const [pick, setPick] = useState(SIZES[1])
  const each = pick.across * pick.down
  return (
    <>
      <Page title="提示貼紙" lead="貼在圖片附近。相機看到貼紙，就會跳出「就在附近」，不會說出是哪張圖。">
        <div className="split">
          <section className="panel">
            <h2>列印</h2>
            <div className="tabs" role="group" aria-label="貼紙直徑">
              {SIZES.map((s) => (
                <button key={s.cm} type="button" aria-pressed={s === pick} onClick={() => setPick(s)}>{s.cm} 公分</button>
              ))}
            </div>
            <dl className="facts">
              <div><dt>一張 A4</dt><dd>{each} 個</dd></div>
              <div><dt>大約多遠看得到</dt><dd>{pick.far} 公尺內</dd></div>
            </dl>
            <div className="row">
              <Button look="main" icon="print" act={() => print()}>列印一張 A4</Button>
              <Button icon="save" act={() => save(svg(), 'popleaf-sticker.svg')}>SVG</Button>
              <Button icon="save" act={png}>PNG</Button>
            </div>
            <p className="help">列印時縮放選 100%。要送廠印製就給 SVG，外圈白邊要留著。距離是電腦模擬的結果，實際會受手機、光線和角度影響。</p>
          </section>
          <section className="sticker-show"><Art /></section>
        </div>
        <section className="panel">
          <h2>怎麼貼</h2>
          <ul className="tips">
            <li>貼在圖片旁邊幾步內，不要貼在圖片上。</li>
            <li>貼平、貼正面，避開反光和強烈陰影。用霧面紙比較好認。</li>
            <li>所有圖片共用同一款貼紙，貼紙本身不會洩漏答案。</li>
            <li>貼完用手機走一次遊客的路線，確認相機看得到。</li>
          </ul>
        </section>
      </Page>
      <div className="print" aria-hidden="true" style={{ '--size': `${pick.cm}cm`, '--across': pick.across } as React.CSSProperties}>
        {Array.from({ length: each }, (_, i) => <Art key={i} />)}
      </div>
    </>
  )
}

import { useState } from 'react'
import type { Imported, WorkCard } from '../../../shared/types/api.ts'
import type { Layer, Manifest, Posture } from '../../../shared/types/manifest.ts'
import type { Report, TargetReport } from '../../../shared/types/report.ts'
import { api, refused, upload } from '../api.ts'
import { size } from '../../../shared/format.ts'
import { Preview } from '../preview.tsx'
import { Facts, Heat, ReportView, Stars } from '../rating.tsx'
import { Link } from '../route.tsx'
import { ImportWay } from './import.tsx'
import { Button, Drop, Field, Icon, notify, Page, Switch } from '../ui.tsx'

export function AddPage() {
  const [way, setWay] = useState<'package' | 'build'>('package')
  return (
    <Page title="上架與匯入">
      <div className="tabs" role="group" aria-label="上架方式">
        <button type="button" aria-pressed={way === 'package'} onClick={() => setWay('package')}>匯入作品檔</button>
        <button type="button" aria-pressed={way === 'build'} onClick={() => setWay('build')}>用圖片和素材組成</button>
      </div>
      {way === 'package' ? <ImportWay /> : <BuildWay />}
    </Page>
  )
}

// ---------------------------------------------------------------- builder

type Cut = 'none' | 'green' | 'blue' | 'sideBySide' | 'stacked'

interface Piece {
  id: number
  file: File
  kind: Layer['type']
  x: number
  y: number
  z: number
  turn: number
  width: number
  standing: boolean
  float: boolean
  cut: Cut
}

const KINDS: [RegExp, Layer['type'], string][] = [
  [/\.(glb)$/i, 'model', '3D 模型'],
  [/\.(mp4|webm)$/i, 'video', '影片'],
  [/\.(png|webp|jpe?g)$/i, 'image', '立牌'],
]
const kindOf = (name: string) => KINDS.find(([r]) => r.test(name))
const CUTS: [Cut, string][] = [['none', '不去背'], ['green', '去綠幕'], ['blue', '去藍幕'], ['sideBySide', '左彩色右遮罩'], ['stacked', '上彩色下遮罩']]
const ending = (f: File) => f.name.toLowerCase().match(/\.[a-z0-9]+$/)?.[0] ?? ''
let serial = 0

function layerOf(p: Piece): Layer {
  const place = { position: [p.x, p.y, p.z] as [number, number, number], rotation: [0, p.turn, 0] as [number, number, number], scale: 1 }
  const src = `assets/${p.id}${ending(p.file)}`
  if (p.kind === 'model') return { type: 'model', src, place, fit: p.width, enter: 'pop' }
  if (p.kind === 'image') return { type: 'image', src, place, width: p.width, standing: p.standing, float: p.float ? 0.05 : 0, enter: 'pop' }
  const alpha: Extract<Layer, { type: 'video' }>['alpha'] =
    p.cut === 'green' || p.cut === 'blue' ? { mode: 'chroma', color: p.cut === 'green' ? '#00b140' : '#0047bb', tolerance: 0.32, softness: 0.1 } : { mode: p.cut }
  return { type: 'video', src, place, width: p.width, alpha, standing: p.standing, looped: true, enter: 'fade' }
}

function BuildWay() {
  const [picture, setPicture] = useState<{ file: File; src: string } | null>(null)
  const [rating, setRating] = useState<TargetReport | null>(null)
  const [title, setTitle] = useState('')
  const [slug, setSlug] = useState(() => `card-${Math.random().toString(36).slice(2, 7)}`)
  const [open, setOpen] = useState(false)
  const [posture, setPosture] = useState<Posture>('table')
  const [pieces, setPieces] = useState<Piece[]>([])
  const [version, setVersion] = useState<number | null>(null)
  const [problems, setProblems] = useState<Report | null>(null)

  const takePicture = async (files: Map<string, File>) => {
    const [file] = files.values()
    setRating(null)
    setPicture({ file, src: URL.createObjectURL(file) })
    setRating(await api<TargetReport>('POST', '/check-image', file))
  }
  const takePieces = (files: Map<string, File>) => {
    const known = [...files.values()].filter((f) => kindOf(f.name))
    if (known.length < files.size) notify('只收 GLB、MP4、WebM、PNG、WebP、JPG', true)
    setPieces((old) => [...old, ...known.map((file): Piece => ({
      id: ++serial, file, kind: kindOf(file.name)![1], x: 0, y: 0, z: 0, turn: 0, width: 0.6, standing: true, float: false, cut: 'none',
    }))])
  }
  const put = (id: number, e: Partial<Piece>) => setPieces((all) => all.map((p) => (p.id === id ? { ...p, ...e } : p)))

  const save = async () => {
    if (version === null && (await api<WorkCard[]>('GET', '/works')).some((w) => w.slug === slug)) throw new Error('這個網址名稱已經有作品在用，換一個')
    const target = `target${ending(picture!.file)}`
    const manifest: Manifest = {
      schema: 1, slug, title: title.trim(), description: '',
      targets: [{ id: 'main', image: target, widthMm: 150, public: open }],
      scene: { posture, layers: pieces.map(layerOf), captions: [] },
    }
    const files = new Map<string, Blob>([
      ['popleaf.json', new Blob([JSON.stringify(manifest, null, 2)], { type: 'application/json' })],
      [target, picture!.file],
      ...pieces.map((p): [string, Blob] => [layerOf(p).src, p.file]),
    ])
    try {
      const done = await upload<Imported>('/works/import', files)
      setProblems(null)
      setVersion(done.version)
      // Trying positions should not leave a trail of versions behind.
      if (version !== null) await api('DELETE', `/works/${slug}/versions/${version}`).catch(() => {})
    } catch (e) {
      setProblems(refused(e))
      throw e
    }
  }

  const ready = !!picture && !!title.trim() && pieces.length > 0
  return (
    <div className="split build">
      <div className="stick">
        {version !== null ? <Preview slug={slug} version={version} title={title} /> : (
          <div className="frame waits"><p>放好圖片與素材後，按「看看效果」，預覽會出現在這裡。</p></div>
        )}
        <div className="row">
          <Button look="main" icon="cube" disabled={!ready} act={save}>{version === null ? '看看效果' : '更新預覽'}</Button>
          {version !== null && <Link className="btn plain" to={`/works/${slug}`}>完成，去作品頁發布</Link>}
        </div>
        {problems && <ReportView report={problems} />}
      </div>
      <div className="stack">
        <section className="panel">
          <h2>辨識圖</h2>
          {picture ? (
            <div className="target">
              {rating ? <Heat src={picture.src} heat={rating.heat} alt="辨識圖" /> : <span className="heat"><img src={picture.src} alt="辨識圖" /></span>}
              <div>
                {rating ? <><Stars value={rating.stars} /><Facts t={rating} /></> : <p className="help">計算中</p>}
                <Button look="quiet" act={() => setPicture(null)}>換一張</Button>
              </div>
            </div>
          ) : (
            <Drop accept="image/png,image/jpeg,image/webp" take={takePicture}>
              <Icon name="picture" /><b>放入要掃描的圖片</b><span>遊客的相機對準這張圖時，動畫就會出現。</span>
            </Drop>
          )}
          <Field label="標題">{(id) => <input id={id} type="text" maxLength={60} value={title} onChange={(e) => setTitle(e.target.value)} />}</Field>
          <Field label="網址名稱" help="小寫英文、數字、連字號。發布後會印在 QR 碼裡。">
            {(id) => <input id={id} type="text" maxLength={48} disabled={version !== null} value={slug} onChange={(e) => setSlug(e.target.value.toLowerCase())} />}
          </Field>
          <Field label="圖片會怎麼擺">
            {(id) => (
              <select id={id} value={posture} onChange={(e) => setPosture(e.target.value as Posture)}>
                <option value="table">平放在桌上，東西從紙面站起來</option>
                <option value="wall">掛在牆上，東西往外浮出來</option>
              </select>
            )}
          </Field>
          <Switch label="公開這張圖" help="公開後，遊客看得到作品名稱、能下載圖片來列印。解謎用的圖，或沒有圖片版權，就保持關閉。" on={open} change={setOpen} />
        </section>
        {pieces.map((p) => <PieceForm key={p.id} p={p} put={(e) => put(p.id, e)} remove={() => setPieces((all) => all.filter((x) => x.id !== p.id))} />)}
        {picture && (
          <Drop accept=".glb,.mp4,.webm,.png,.webp,.jpg,.jpeg" multiple take={takePieces}>
            <Icon name="add" /><b>加入 3D 模型、影片或立牌</b><span>GLB、MP4、WebM、PNG、WebP、JPG</span>
          </Drop>
        )}
      </div>
    </div>
  )
}

function PieceForm({ p, put, remove }: { p: Piece; put: (e: Partial<Piece>) => void; remove: () => void }) {
  const slide = (label: string, key: 'x' | 'y' | 'z' | 'turn' | 'width', min: number, max: number, step: number, show: (n: number) => string) => (
    <Field label={label}>
      {(id) => (
        <div className="slide">
          <input id={id} type="range" min={min} max={max} step={step} value={p[key]} onChange={(e) => put({ [key]: +e.target.value })} />
          <output>{show(p[key])}</output>
        </div>
      )}
    </Field>
  )
  const part = (n: number) => `${Math.round(n * 100)}%`
  return (
    <section className="panel piece">
      <div className="row between">
        <h2>{kindOf(p.file.name)![2]}</h2>
        <Button look="quiet" icon="trash" act={remove}>移除</Button>
      </div>
      <p className="help">{p.file.name}，{size(p.file.size)}</p>
      <div className="slides">
        {slide('大小', 'width', 0.1, 2, 0.05, part)}
        {slide('左右', 'x', -1, 1, 0.05, part)}
        {slide('前後', 'z', -1, 1, 0.05, part)}
        {slide('離紙面', 'y', 0, 1.5, 0.05, part)}
        {slide('轉向', 'turn', -180, 180, 5, (n) => `${n}°`)}
      </div>
      <p className="help">百分比以圖片寬度為準，50% 是半張圖寬。</p>
      {p.kind !== 'model' && <Switch label="站起來" help="關掉就平貼在圖片上。" on={p.standing} change={(standing) => put({ standing })} />}
      {p.kind === 'image' && <Switch label="輕輕浮動" on={p.float} change={(float) => put({ float })} />}
      {p.kind === 'video' && (
        <Field label="背景">
          {(id) => <select id={id} value={p.cut} onChange={(e) => put({ cut: e.target.value as Cut })}>{CUTS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>}
        </Field>
      )}
    </section>
  )
}


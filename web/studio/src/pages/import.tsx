/** Importing a work somebody else made: look first, adjust, then store. */
import { useRef, useState } from 'react'
import type { Collection, Existing, Imported, Offer } from '../../../shared/types/api.ts'
import type { Changes, TargetChange } from '../../../shared/types/changes.ts'
import type { Manifest } from '../../../shared/types/manifest.ts'
import type { Report } from '../../../shared/types/report.ts'
import { message, refused, upload, type Upload } from '../api.ts'
import { Facts, Heat, ReportView, Stars } from '../rating.tsx'
import { go } from '../route.tsx'
import { Button, Drop, Field, Icon, LinkButton, notify, Switch, useApi } from '../ui.tsx'
import { Samples } from './works.tsx'

type Settings = Required<Omit<Changes, 'targets'>> & { targets: Record<string, Required<TargetChange>> }

/** Drops the folders above `popleaf.json`. */
function atRoot(files: Map<string, File>): Map<string, File> {
  const home = [...files.keys()].filter((p) => /(^|\/)popleaf\.json$/.test(p)).sort((a, b) => a.length - b.length)[0]
  if (home === undefined) throw new Error('找不到 popleaf.json，請放入 .popleaf 作品檔或整個作品資料夾')
  const top = home.slice(0, -'popleaf.json'.length)
  return new Map([...files].filter(([p]) => p.startsWith(top)).map(([p, f]) => [p.slice(top.length), f]))
}

/** What the package asks for, except where the owner has already decided. */
function settingsOf(m: Manifest, old: Existing | null): Settings {
  const kept = (id: string) => old?.manifest.targets.find((t) => t.id === id)
  return {
    slug: m.slug,
    title: old?.manifest.title ?? m.title,
    collection: (old ? old.manifest.collection : m.collection) ?? '',
    targets: Object.fromEntries(m.targets.map((t) => {
      const { widthMm, public: open } = kept(t.id) ?? t
      return [t.id, { widthMm, public: open }]
    })),
  }
}

export function ImportWay() {
  const [name, setName] = useState('')
  const [pack, setPack] = useState<Upload | null>(null)
  const [pictures, setPictures] = useState<Upload>(new Map())
  const [offer, setOffer] = useState<Offer | null>(null)
  const [now, setNow] = useState<Settings | null>(null)
  const [report, setReport] = useState<Report | null>(null)
  const [sent, setSent] = useState<number | null>(null)

  const parts = (files: Upload, swapped: Upload, changes: Changes): Upload =>
    new Map([...files, ...swapped, [':changes', new Blob([JSON.stringify(changes)])]])

  const look = async (files: Upload, swapped: Upload, changes: Changes) => {
    setSent(0)
    try {
      const o = await upload<Offer>('/inspect', parts(files, swapped, changes), setSent)
      setOffer(o)
      setReport(o.report)
      return o
    } catch (e) {
      const r = refused(e)
      if (r) setReport(r)
      throw e
    } finally {
      setSent(null)
    }
  }

  const take = async (given: Map<string, File>) => {
    const [first] = given.values()
    const single = given.size === 1 && /\.(popleaf|zip)$/i.test(first.name)
    const files: Upload = single ? new Map([[':package', first]]) : atRoot(given)
    setName(single ? first.name : [...given.keys()][0].split('/')[0])
    setPack(files)
    setPictures(new Map())
    setOffer(null)
    setReport(null)
    const o = await look(files, new Map(), { targets: {} })
    setNow(settingsOf(o.manifest, o.existing))
  }

  const swap = async (id: string, file: File) => {
    const next = new Map(pictures).set(`:picture/${id}`, file)
    await look(pack!, next, { slug: now!.slug, targets: {} })
    setPictures(next)
  }

  const rename = async (slug: string) => {
    if (slug === offer!.manifest.slug) return
    await look(pack!, pictures, { slug, targets: {} })
    setNow((old) => ({ ...old!, slug }))
  }

  const save = async (publish: boolean) => {
    try {
      const done = await upload<Imported>(`/works/import${publish ? '?publish=1' : ''}`, parts(pack!, pictures, now!))
      go(`/works/${done.slug}`)
      notify(done.created ? (publish ? '已匯入並公開' : '已匯入成草稿') : `已更新為第 ${done.version} 版${publish ? '並公開' : ''}`)
    } catch (e) {
      const r = refused(e)
      if (r) setReport(r)
      throw e
    }
  }

  const waiting = sent !== null
  const blocked = waiting || !now?.title.trim() || !!report?.errors.length || !!offer?.existing?.trashed
  return (
    <>
      <Drop accept=".popleaf,.zip,application/zip" folders take={take}>
        <Icon name="folder" /><b>拖 .popleaf 作品檔進來</b><span>點一下可以選檔，也收 zip 或整個作品資料夾。</span>
      </Drop>
      {!pack && (
        <section className="panel">
          <h2>請別人幫忙做作品</h2>
          <p>把製作規則交給對方，對方在自己的電腦請 AI 照著做，就會得到一個 .popleaf 檔，傳回來從這裡匯入。</p>
          <ul className="kits">
            <li><LinkButton to="/api/kit/skill" icon="save">SKILL</LinkButton><span>對方用 Claude Code 或 Claude 桌面版。附檢查、截圖、打包工具，成品最好。</span></li>
            <li><LinkButton to="/api/kit/prompt" icon="save">提示詞</LinkButton><span>對方用一般聊天視窗。整份貼上，連同圖片一起給 AI。</span></li>
            <li><LinkButton to="/api/kit/workbench" icon="save">工作台</LinkButton><span>用瀏覽器打開的單一網頁，不用安裝。預覽、檢查、打包，搭配提示詞使用。</span></li>
          </ul>
        </section>
      )}
      {!pack && <Samples />}
      {waiting && <p className="progress" role="status"><progress value={sent < 1 ? sent : undefined} />{sent < 1 ? '讀取中' : '檢查中，會模擬各種角度與光線'}</p>}
      {report && !offer && (
        <section className="panel"><h2>{name} 無法匯入</h2><ReportView report={report} /></section>
      )}
      {offer && now && (
        <div className="split">
          <div className="stack">
            <Pictures offer={offer} now={now} put={setNow} swap={swap} busy={waiting} />
          </div>
          <div className="stick">
            <About offer={offer} now={now} put={setNow} rename={rename} />
            <section className="panel">
              <h2>{report?.errors.length ? `有 ${report.errors.length} 個問題要先修` : '檢查通過'}</h2>
              {report && <ReportView report={report} />}
              {offer.hasCode && <p className="help">這個作品帶有程式碼，會在遊客的手機上執行。別人給的檔案先存成草稿，預覽過再公開。</p>}
              <div className="row">
                <Button look="main" icon="save" disabled={blocked} act={() => save(false)}>{offer.existing ? '存成新版本' : '匯入成草稿'}</Button>
                <Button icon="globe" disabled={blocked} act={() => save(true)}>匯入並公開</Button>
              </div>
            </section>
          </div>
        </div>
      )}
    </>
  )
}

interface Part { offer: Offer; now: Settings; put: (s: Settings) => void }

function About({ offer, now, put, rename }: Part & { rename: (slug: string) => Promise<void> }) {
  const collections = useApi<Collection[]>('/collections')
  const [slug, setSlug] = useState(now.slug)
  const { manifest: m, existing } = offer
  const known = collections.data?.some((c) => c.slug === now.collection)
  const other = async () => {
    const next = `${now.slug.slice(0, 43)}-${Math.random().toString(36).slice(2, 6)}`
    await rename(next)
    setSlug(next)
  }
  return (
    <section className="panel">
      <h2>作品資料</h2>
      {existing && (
        <div className="warnbox" role="status">
          <Icon name="warn" />
          <div>
            <p>{existing.trashed
              ? `「${existing.manifest.title}」用同一個網址名稱，目前在垃圾桶。先去還原，或存成另一個作品。`
              : `會更新既有的「${existing.manifest.title}」，成為第 ${existing.latest + 1} 版。標題、場域、尺寸與公開設定先沿用你原本的。`}</p>
            <Button look="quiet" act={other}>改存成另一個作品</Button>
          </div>
        </div>
      )}
      {m.description && <p className="help">{m.description}</p>}
      {m.credit && <p className="help">作者與素材來源：{m.credit}</p>}
      <Field label="標題">{(id) => <input id={id} type="text" maxLength={60} value={now.title} onChange={(e) => put({ ...now, title: e.target.value })} />}</Field>
      <Field label="網址名稱" help="小寫英文、數字與連字號。">
        {(id) => (
          <div className="row together">
            <input id={id} type="text" maxLength={48} value={slug} spellCheck={false} onChange={(e) => setSlug(e.target.value.trim())} />
            {slug !== now.slug && <Button act={() => rename(slug)}>套用</Button>}
          </div>
        )}
      </Field>
      <Field label="場域" help="同一個地點的作品放在同一個場域。">
        {(id) => (
          <select id={id} value={now.collection} onChange={(e) => put({ ...now, collection: e.target.value })}>
            <option value="">不放進場域</option>
            {now.collection && !known && <option value={now.collection}>{now.collection}（會新建）</option>}
            {collections.data?.map((c) => <option key={c.slug} value={c.slug}>{c.title}</option>)}
          </select>
        )}
      </Field>
    </section>
  )
}

function Pictures({ offer, now, put, swap, busy }: Part & { swap: (id: string, file: File) => Promise<void>; busy: boolean }) {
  const [heat, setHeat] = useState(false)
  return (
    <section className="panel">
      <div className="row between">
        <h2>掃描哪張圖</h2>
        <Button look="quiet" aria-pressed={heat} icon="gauge" act={() => setHeat(!heat)}>{heat ? '只看圖片' : '標出難認的地方'}</Button>
      </div>
      {offer.manifest.targets.map((spec) => {
        const t = offer.report.targets.find((x) => x.id === spec.id)
        const own = now.targets[spec.id]
        const change = (c: TargetChange) => put({ ...now, targets: { ...now.targets, [spec.id]: { ...own, ...c } } })
        const label = spec.label ?? spec.id
        return (
          <article className="target" key={spec.id}>
            {t ? <Heat src={offer.pictures[spec.id]!} heat={t.heat} on={heat} alt={label} /> : <span className="missing">讀不到圖片</span>}
            <div>
              <h3>{label}</h3>
              {t && <><Stars value={t.stars} /><Facts t={t} /></>}
              <Swap disabled={busy} take={(f) => swap(spec.id, f)} />
              <Field label="印出來的寬度（公分）" help="照實際貼在現場的大小填，影響動畫的比例提示。">
                {(id) => <input id={id} type="number" min={1} max={2000} step={0.5} defaultValue={own.widthMm / 10}
                  onChange={(e) => e.target.valueAsNumber > 0 && change({ widthMm: e.target.valueAsNumber * 10 })} />}
              </Field>
              <Switch label="公開這張圖" help="解謎用的圖請關著，網頁不會透露名稱與圖片。" on={own.public} change={(on) => change({ public: on })} />
            </div>
          </article>
        )
      })}
    </section>
  )
}

function Swap({ take, disabled }: { take: (f: File) => Promise<void>; disabled: boolean }) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <>
      <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => {
        const file = e.target.files?.[0]
        if (file) take(file).catch((x) => notify(message(x), true))
        e.target.value = ''
      }} />
      <Button icon="picture" disabled={disabled} act={() => input.current?.click()}>換一張圖</Button>
    </>
  )
}

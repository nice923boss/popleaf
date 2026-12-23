import { useState } from 'react'
import type { Collection, Edit, VersionInfo, WorkDetail } from '../../../shared/types/api.ts'
import { api } from '../api.ts'
import { Visits } from '../chart.tsx'
import { ago, exact, size } from '../../../shared/format.ts'
import { Preview, qr } from '../preview.tsx'
import { Facts, Heat, ReportView, Stars } from '../rating.tsx'
import { go } from '../route.tsx'
import { ask, Button, Copy, Dialog, Field, notify, Page, Ready, Switch, useApi } from '../ui.tsx'
import { Badge } from './works.tsx'

export function WorkPage({ slug }: { slug: string }) {
  const work = useApi<WorkDetail>(`/works/${slug}`)
  const [shown, setShown] = useState<number | null>(null)
  return (
    <Ready of={work}>
      {(d) => {
        const change = async (method: string, path: string, done: string, body?: unknown) => {
          await api(method, `/works/${slug}${path}`, body)
          await work.reload()
          notify(done)
        }
        const { card } = d
        const publish = (n: number) => change('POST', `/publish?version=${n}`, card.live === null ? '已公開，掃描網址可以用了' : `公開版本換成第 ${n} 版`)
        const trash = async () => {
          await api('DELETE', `/works/${slug}`)
          go('/')
          notify(`「${card.title}」移到垃圾桶`, false, async () => {
            await api('POST', `/works/${slug}/restore`)
            go(`/works/${slug}`)
          })
        }
        return (
          <Page
            title={card.title} lead={<Badge w={card} />}
            actions={card.trashed ? (
              <Button look="main" icon="restart" act={() => change('POST', '/restore', '已放回草稿')}>還原</Button>
            ) : (
              <>
                {card.live !== null && <Button act={() => change('POST', '/unpublish', '已下架，掃描網址暫停使用')}>下架</Button>}
                {card.live !== card.latest && <Button look="main" icon="globe" act={() => publish(card.latest)}>{card.live === null ? '發布' : `發布第 ${card.latest} 版`}</Button>}
              </>
            )}
          >
            <div className="split">
              <div className="stick">
                <Preview slug={slug} version={shown ?? card.latest} title={card.title} />
                <Targets d={d} />
              </div>
              <div className="stack">
                {card.live !== null && <Address url={d.url} title={card.title} />}
                <Details d={d} save={(e) => change('PATCH', '', '已儲存', e)} />
              </div>
            </div>
            <section className="panel">
              <h2>使用情形</h2>
              <Visits stats={d.stats} />
            </section>
            <Versions
              d={d} shown={shown ?? card.latest} show={(n) => (setShown(n), scrollTo({ top: 0, behavior: 'smooth' }))} publish={publish}
              remove={async (v) => {
                if (await ask(`刪除第 ${v.number} 版？`, '這一版的檔案會刪掉，無法復原。其他版本不受影響。', '刪除')) {
                  if (shown === v.number) setShown(null)
                  await change('DELETE', `/versions/${v.number}`, '已刪除')
                }
              }}
            />
            <section className="panel">
              <details>
                <summary>檔案與檢查結果</summary>
                <ReportView report={d.report} />
                <ul className="lines">{d.files.map((f) => <li key={f.path}><code>{f.path}</code><span>{size(f.size)}</span></li>)}</ul>
              </details>
              {!card.trashed && (
                <div className="row between">
                  <p className="help">移到垃圾桶會立刻下架，之後可以還原。</p>
                  <Button icon="trash" act={trash}>移到垃圾桶</Button>
                </div>
              )}
            </section>
          </Page>
        )
      }}
    </Ready>
  )
}

function Address({ url, title }: { url: string; title: string }) {
  const [big, setBig] = useState(false)
  return (
    <section className="panel address">
      <button type="button" onClick={() => setBig(true)} aria-label="放大 QR 碼"><img src={qr(url)} alt="" /></button>
      <div>
        <h2>掃描網址</h2>
        <p><a href={url} target="_blank" rel="noreferrer">{url.replace(/^https?:\/\//, '')}</a></p>
        <div className="row"><Copy text={url} label="複製網址" /><a className="btn quiet" href={qr(url)} download={`${title}.svg`}>下載 QR 碼</a></div>
      </div>
      {big && (
        <Dialog title={title} close={() => setBig(false)}>
          <img className="qr" src={qr(url)} alt="掃描網址的 QR 碼" />
          <div className="row end"><Button act={() => setBig(false)}>關閉</Button></div>
        </Dialog>
      )}
    </section>
  )
}

function Details({ d, save }: { d: WorkDetail; save: (e: Edit) => Promise<void> }) {
  const { card } = d
  const collections = useApi<Collection[]>('/collections')
  const now = { title: card.title, description: card.description, collection: card.collection ?? '', listed: card.listed }
  const [draft, setDraft] = useState(now)
  const changed = (Object.keys(now) as (keyof typeof now)[]).filter((k) => draft[k] !== now[k])
  const put = (e: Partial<typeof now>) => setDraft((old) => ({ ...old, ...e }))
  return (
    <section className="panel">
      <h2>作品資料</h2>
      <Field label="標題">{(id) => <input id={id} type="text" maxLength={60} value={draft.title} onChange={(e) => put({ title: e.target.value })} />}</Field>
      <Field label="介紹">{(id) => <textarea id={id} rows={3} maxLength={600} value={draft.description} onChange={(e) => put({ description: e.target.value })} />}</Field>
      <Field label="場域" help="同一個地點的作品放在同一個場域，遊客掃一次 QR 碼就能一路找完。">
        {(id) => (
          <select id={id} value={draft.collection} onChange={(e) => put({ collection: e.target.value })}>
            <option value="">不放進場域</option>
            {collections.data?.map((c) => <option key={c.slug} value={c.slug}>{c.title}</option>)}
          </select>
        )}
      </Field>
      <Switch label="首頁網址也能掃到" help="關掉後，只有用場域或作品自己的網址才掃得到。" on={draft.listed} change={(listed) => put({ listed })} />
      {changed.length > 0 && (
        <div className="row">
          <Button look="main" disabled={!draft.title.trim()} act={() => save(Object.fromEntries(changed.map((k) => [k, draft[k]])))}>儲存</Button>
          <Button act={() => setDraft(now)}>放棄修改</Button>
        </div>
      )}
    </section>
  )
}

function Targets({ d }: { d: WorkDetail }) {
  const [heat, setHeat] = useState(false)
  return (
    <section className="panel">
      <div className="row between">
        <h2>辨識圖</h2>
        <Button look="quiet" aria-pressed={heat} icon="gauge" act={() => setHeat(!heat)}>{heat ? '只看圖片' : '標出難認的地方'}</Button>
      </div>
      {d.report.targets.map((t) => {
        const spec = d.manifest.targets.find((x) => x.id === t.id)
        return (
          <article className="target" key={t.id}>
            <Heat src={`/api/works/${d.card.slug}/versions/${d.card.latest}/targets/${t.id}.jpg`} heat={t.heat} on={heat} alt={spec?.label ?? t.id} />
            <div>
              <h3>{spec?.label ?? t.id}</h3>
              <Stars value={t.stars} />
              <Facts t={t} />
              <p className="help">{spec?.public ? '圖片公開：遊客看得到作品名稱與圖片，也能下載來列印。' : '圖片保密：網頁不會透露名稱、圖片與內容，遊客要親自找到。'}</p>
            </div>
          </article>
        )
      })}
    </section>
  )
}

function Versions({ d, shown, show, publish, remove }: {
  d: WorkDetail; shown: number; show: (n: number) => void; publish: (n: number) => Promise<void>; remove: (v: VersionInfo) => Promise<void>
}) {
  const { live, slug, trashed } = d.card
  return (
    <section className="panel">
      <h2>版本</h2>
      <ul className="versions">
        {d.versions.map((v) => (
          <li key={v.number}>
            <div>
              <h3>第 {v.number} 版{v.number === live && <span className="badge live">公開中</span>}</h3>
              <p title={exact(v.createdAt)}>{v.author}，{ago(v.createdAt)}，{size(v.bytes)}</p>
              {v.note && <p className="said">{v.note}</p>}
            </div>
            <div className="row">
              <Button look="quiet" icon="cube" disabled={v.number === shown} act={() => show(v.number)}>{v.number === shown ? '預覽中' : '預覽'}</Button>
              <a className="btn quiet" href={`/api/works/${slug}/export?version=${v.number}`} download>匯出</a>
              {v.number !== live && !trashed && <Button look="quiet" act={() => publish(v.number)}>發布</Button>}
              {v.number !== live && d.versions.length > 1 && <Button look="quiet" act={() => remove(v)}>刪除</Button>}
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}

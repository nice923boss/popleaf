import { useState } from 'react'
import type { Collection, Imported, Sample, WorkCard } from '../../../shared/types/api.ts'
import { api } from '../api.ts'
import { ago, count } from '../../../shared/format.ts'
import { Stars } from '../rating.tsx'
import { Link } from '../route.tsx'
import { ask, Button, Empty, LinkButton, notify, Page, Ready, useApi } from '../ui.tsx'

export function Badge({ w }: { w: WorkCard }) {
  if (w.trashed) return <span className="badge">垃圾桶</span>
  if (w.live === null) return <span className="badge">草稿</span>
  return <span className="badge live">{w.live < w.latest ? `已公開 v${w.live}，有新草稿` : '已公開'}</span>
}

type Shelf = 'all' | 'live' | 'draft' | 'trash'
const SHELVES: [Shelf, string, (w: WorkCard) => boolean][] = [
  ['all', '全部', (w) => !w.trashed],
  ['live', '已公開', (w) => !w.trashed && w.live !== null],
  ['draft', '草稿', (w) => !w.trashed && w.live === null],
  ['trash', '垃圾桶', (w) => w.trashed],
]

export function WorksPage() {
  const works = useApi<WorkCard[]>('/works')
  const collections = useApi<Collection[]>('/collections')
  const [shelf, setShelf] = useState<Shelf>('all')
  const [text, setText] = useState('')
  const restore = async (slug: string) => {
    await api('POST', `/works/${slug}/restore`)
    await works.reload()
    notify('已放回草稿')
  }
  const erase = async (w: WorkCard) => {
    if (!(await ask('永久刪除這件作品？', `「${w.title}」的所有版本與統計都會刪掉，無法復原。`, '永久刪除'))) return
    await api('DELETE', `/works/${w.slug}/forever`)
    await works.reload()
    notify('已永久刪除')
  }
  return (
    <Page title="作品" actions={<LinkButton to="/add" look="main" icon="add">上架作品</LinkButton>}>
      <Ready of={works}>
        {(all) => {
          if (!all.length) return <First added={works.reload} />
          const rule = SHELVES.find(([id]) => id === shelf)![2]
          const q = text.trim().toLowerCase()
          const list = all.filter(rule).filter((w) => !q || `${w.title} ${w.slug} ${w.description}`.toLowerCase().includes(q))
          return (
            <>
              <div className="bar">
                <div className="tabs" role="group" aria-label="篩選">
                  {SHELVES.map(([id, name, rule]) => {
                    const n = all.filter(rule).length
                    if (!n && id !== 'all') return null
                    return <button key={id} type="button" aria-pressed={shelf === id} onClick={() => setShelf(id)}>{name}<small>{n}</small></button>
                  })}
                </div>
                {all.length > 6 && <input type="search" placeholder="找作品" aria-label="找作品" value={text} onChange={(e) => setText(e.target.value)} />}
              </div>
              {!list.length && <Empty title={q ? `沒有符合「${text}」的作品` : '這裡沒有作品'} />}
              <ul className="cards">
                {list.map((w) => (
                  <li key={w.slug}>
                    <Link to={`/works/${w.slug}`} className="card">
                      <img src={w.picture} alt="" loading="lazy" />
                      <Badge w={w} />
                      <h2>{w.title}</h2>
                      <p><Stars value={w.stars} short /><span>近 30 天 {count(w.opens)} 次開啟、{count(w.finds)} 次掃到</span></p>
                      <p>{[collections.data?.find((c) => c.slug === w.collection)?.title, ago(w.updatedAt)].filter(Boolean).join('，')}</p>
                    </Link>
                    {w.trashed && (
                      <div className="row">
                        <Button act={() => restore(w.slug)} icon="restart">還原</Button>
                        <Button look="risk" act={() => erase(w)}>永久刪除</Button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </>
          )
        }}
      </Ready>
    </Page>
  )
}

/** The works that came with the app, all added by one press. */
export function Samples({ added }: { added?: () => Promise<unknown> }) {
  const samples = useApi<Sample[]>('/samples')
  const all = samples.data ?? []
  const missing = all.filter((s) => s.place === 'missing')
  const trashed = all.filter((s) => s.place === 'trashed')
  const [busy, setBusy] = useState(false)
  if (!all.length) return null
  const add = async () => {
    setBusy(true)
    try {
      const done = await api<Imported[]>('POST', '/samples')
      notify(`${done.length} 件示範作品已公開，印出圖卡就能掃`)
      await added?.()
    } finally {
      setBusy(false)
      await samples.reload()
    }
  }
  const names = (list: Sample[]) => list.map((s) => `「${s.title}」`).join('、')
  return (
    <section className="panel">
      <h2>示範作品</h2>
      <p>隨附 {all.length} 件完整作品，角色會動、可以點：{names(all)}。</p>
      {trashed.length > 0 && <p className="help">{names(trashed)}在垃圾桶，要用請到「作品」還原。</p>}
      {missing.length > 0
        ? <div className="row"><Button act={add} icon="add">{missing.length === all.length ? `全部放入並公開（${all.length} 件）` : `放入其餘 ${missing.length} 件並公開`}</Button></div>
        : !trashed.length && <p className="help">已全部放入。</p>}
      {busy && <p className="progress" role="status"><progress />檢查圖片並放入，約需十幾秒</p>}
    </section>
  )
}

function First({ added }: { added: () => Promise<unknown> }) {
  return (
    <>
      <div className="ways">
        <section>
          <h2>交給 Claude Code 做</h2>
          <p>給一張圖片和想要的風格，Claude 會做好立體動畫並直接上架到這裡。</p>
          <LinkButton to="/claude" look="main" icon="terminal">授權 Claude Code</LinkButton>
        </section>
        <section>
          <h2>匯入或自己組</h2>
          <p>放入別人做好的 .popleaf 作品檔，或用手上的圖片加影片、立牌、GLB 模型組成作品。</p>
          <LinkButton to="/add" icon="add">上架與匯入</LinkButton>
        </section>
      </div>
      <Samples added={added} />
    </>
  )
}

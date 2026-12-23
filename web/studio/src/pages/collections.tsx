import { useState } from 'react'
import type { Collection, StudioState, WorkCard } from '../../../shared/types/api.ts'
import { api, message } from '../api.ts'
import { qr } from '../preview.tsx'
import { Link } from '../route.tsx'
import { ask, Button, Copy, Dialog, Empty, Field, Icon, notify, Page, Ready, useApi } from '../ui.tsx'

export function CollectionsPage({ state }: { state: StudioState }) {
  const collections = useApi<Collection[]>('/collections')
  const works = useApi<WorkCard[]>('/works')
  const [edit, setEdit] = useState<Collection | 'new' | null>(null)
  const remove = async (c: Collection) => {
    if (!(await ask(`刪除場域「${c.title}」？`, '場域網址會失效，裡面的作品會留著。', '刪除場域'))) return
    await api('DELETE', `/collections/${c.slug}`)
    await collections.reload()
    notify('已刪除場域')
  }
  return (
    <Page title="場域" lead="一個地點一個網址。遊客開一次相機，就能一路找下去，網頁不會透露有哪些圖。"
      actions={<Button look="main" icon="add" act={() => setEdit('new')}>新增場域</Button>}>
      <Ready of={collections}>
        {(all) => (
          <>
            {!all.length && <Empty title="還沒有場域"><p>同一個地點、同一本書或同一場解謎遊戲有好幾張圖片時，建一個場域放在一起。</p></Empty>}
            <div className="stack">
              {all.map((c) => {
                const url = `${state.publicUrl}/b/${c.slug}`
                const inside = works.data?.filter((w) => w.collection === c.slug && !w.trashed) ?? []
                return (
                  <section className="panel address" key={c.slug}>
                    <a href={qr(url)} download={`${c.title}.svg`} aria-label="下載 QR 碼"><img src={qr(url)} alt="" /></a>
                    <div>
                      <h2>{c.title}</h2>
                      {c.description && <p>{c.description}</p>}
                      <p><a href={url} target="_blank" rel="noreferrer">{url.replace(/^https?:\/\//, '')}</a></p>
                      <p className="names">
                        {inside.length ? inside.map((w) => <Link key={w.slug} to={`/works/${w.slug}`}>{w.title}{w.live === null && '（草稿）'}</Link>) : '裡面還沒有作品，到作品頁選擇場域就會放進來。'}
                      </p>
                      <div className="row">
                        <Copy text={url} label="複製網址" />
                        <Button look="quiet" act={() => setEdit(c)}>編輯</Button>
                        <Button look="quiet" act={() => remove(c)}>刪除</Button>
                      </div>
                    </div>
                  </section>
                )
              })}
            </div>
            {edit && (
              <Editor old={edit === 'new' ? null : edit} taken={all.map((c) => c.slug)} close={() => setEdit(null)}
                done={async () => (setEdit(null), await collections.reload(), notify('已儲存'))} />
            )}
          </>
        )}
      </Ready>
    </Page>
  )
}

function Editor({ old, taken, close, done }: { old: Collection | null; taken: string[]; close: () => void; done: () => Promise<void> }) {
  const [c, setC] = useState<Collection>(old ?? { slug: '', title: '', description: '' })
  const [error, setError] = useState('')
  const save = async () => {
    if (!old && taken.includes(c.slug)) return setError('這個網址名稱已經有場域在用')
    try {
      await api('PUT', '/collections', c)
      await done()
    } catch (e) {
      setError(message(e))
    }
  }
  return (
    <Dialog title={old ? '編輯場域' : '新增場域'} close={close}>
      <Field label="名稱">{(id) => <input id={id} type="text" autoFocus maxLength={60} value={c.title} onChange={(e) => setC({ ...c, title: e.target.value })} />}</Field>
      <Field label="網址名稱" help={old ? '印出去的 QR 碼會用到，所以不能改。' : '小寫英文、數字、連字號，例如 wetland-park。'}>
        {(id) => <input id={id} type="text" disabled={!!old} maxLength={48} value={c.slug} onChange={(e) => setC({ ...c, slug: e.target.value.toLowerCase() })} />}
      </Field>
      <Field label="給遊客的說明" help="會顯示在開啟相機之前，可以寫玩法，別寫出答案。">{(id) => <textarea id={id} rows={2} maxLength={600} value={c.description} onChange={(e) => setC({ ...c, description: e.target.value })} />}</Field>
      {error && <p className="error" role="alert"><Icon name="warn" />{error}</p>}
      <div className="row end">
        <Button act={close}>取消</Button>
        <Button look="main" disabled={!c.title.trim() || !c.slug} act={save}>儲存</Button>
      </div>
    </Dialog>
  )
}

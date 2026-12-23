import { useEffect, useState } from 'react'
import type { TargetReport } from '../../../shared/types/report.ts'
import { api, message } from '../api.ts'
import { Facts, Heat, Stars } from '../rating.tsx'
import { Button, Drop, Icon, Page } from '../ui.tsx'

interface Tried { id: number; name: string; src: string; report?: TargetReport; error?: string }
let serial = 0

export function CheckPage() {
  const [tried, setTried] = useState<Tried[]>([])
  const [heat, setHeat] = useState(true)
  useEffect(() => () => tried.forEach((t) => URL.revokeObjectURL(t.src)), [])
  const take = async (files: Map<string, File>) => {
    for (const f of files.values()) {
      const one: Tried = { id: ++serial, name: f.name, src: URL.createObjectURL(f) }
      setTried((all) => [one, ...all])
      const result: Partial<Tried> = await api<TargetReport>('POST', '/check-image', f).then((report) => ({ report }), (e) => ({ error: message(e) }))
      setTried((all) => all.map((t) => (t.id === one.id ? { ...t, ...result } : t)))
    }
  }
  return (
    <Page title="圖片檢測" lead="先看圖片好不好認，再開始做動畫。圖片只在這台電腦上計算，不會上架。"
      actions={tried.length > 0 && <Button aria-pressed={heat} icon="gauge" act={() => setHeat(!heat)}>{heat ? '只看圖片' : '標出難認的地方'}</Button>}>
      <Drop accept="image/png,image/jpeg,image/webp" multiple take={take}>
        <Icon name="picture" /><b>拖圖片進來，或點這裡選</b><span>也可以直接貼上。支援 PNG、JPG、WebP，一次可放多張。</span>
      </Drop>
      <div className="stack">
        {tried.map((t) => (
          <article className="panel target" key={t.id}>
            {t.report ? <Heat src={t.src} heat={t.report.heat} on={heat} alt={t.name} /> : <span className="heat"><img src={t.src} alt={t.name} /></span>}
            <div>
              <h3>{t.name}</h3>
              {t.report && <><Stars value={t.report.stars} /><Facts t={t.report} /></>}
              {t.error && <p className="error"><Icon name="warn" />{t.error}</p>}
              {!t.report && !t.error && <p className="help">計算中</p>}
            </div>
          </article>
        ))}
      </div>
      {!tried.length && (
        <section className="tips">
          <h2>好認的圖片</h2>
          <ul>
            <li>細節多，明暗對比清楚，而且散布在整張圖上。</li>
            <li>沒有重複的花紋。磁磚、條紋、棋盤格會讓程式分不清位置。</li>
            <li>印在平整、不反光的紙上。整面留白或漸層的地方認不出來。</li>
          </ul>
        </section>
      )}
    </Page>
  )
}

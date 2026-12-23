/** Live preview of a version, exactly as visitors will see it. */
import { useEffect, useState } from 'react'
import type { PreviewLink } from '../../shared/types/api.ts'
import { api, message } from './api.ts'
import { Button, Dialog, Icon } from './ui.tsx'

export const qr = (text: string) => `/api/qr?text=${encodeURIComponent(text)}`

export function Preview({ slug, version, title }: { slug: string; version: number; title: string }) {
  const [link, setLink] = useState<PreviewLink | null>(null)
  const [error, setError] = useState('')
  const [phone, setPhone] = useState(false)
  const load = async () => {
    setLink(null)
    setError('')
    try {
      setLink(await api<PreviewLink>('POST', `/works/${slug}/preview?version=${version}`))
    } catch (e) {
      setError(message(e))
    }
  }
  useEffect(() => void load(), [slug, version])
  // Without the tunnel the public address is this computer, which a phone cannot open.
  const reachable = link?.url.startsWith('https:')
  return (
    <section className="preview">
      <div className="frame">
        {link && <iframe src={`${link.localUrl}&view=stage`} title={`${title} 立體預覽`} allow="autoplay; fullscreen" />}
        {!link && !error && <div className="waiting"><i /></div>}
        {error && <p className="error"><Icon name="warn" />{error}</p>}
      </div>
      <div className="row">
        <span className="tag">第 {version} 版</span>
        <Button look="quiet" icon="restart" act={load}>重新載入</Button>
        <Button look="quiet" icon="photo" disabled={!link} act={() => void open(link!.localUrl, '_blank', 'noopener')}>用電腦鏡頭試</Button>
        <Button look="quiet" icon="phone" disabled={!link} act={() => setPhone(true)}>用手機試</Button>
      </div>
      {phone && link && (
        <Dialog title="用手機試這一版" close={() => setPhone(false)}>
          {reachable ? (
            <>
              <img className="qr" src={qr(link.url)} alt="預覽網址的 QR 碼" />
              <p>用手機相機掃這個 QR 碼。連結 24 小時後失效，沒有連結的人看不到草稿。</p>
            </>
          ) : <p>手機要透過對外網址才連得到。請先到「對外網址」開啟連線，再回來掃 QR 碼。</p>}
          <div className="row end"><Button act={() => setPhone(false)}>關閉</Button></div>
        </Dialog>
      )}
    </section>
  )
}

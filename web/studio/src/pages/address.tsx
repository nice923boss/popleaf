import { useEffect } from 'react'
import type { StudioState, TunnelStatus } from '../../../shared/types/api.ts'
import { api } from '../api.ts'
import { qr } from '../preview.tsx'
import { Copy, Icon, Page, Ready, Switch, useApi } from '../ui.tsx'

const WORDS = { notSetUp: '還沒設定', off: '已關閉', connecting: '正在連線', online: '連線中' }

export function AddressPage({ state }: { state: StudioState }) {
  const tunnel = useApi<TunnelStatus>('/tunnel')
  useEffect(() => {
    const t = setInterval(() => document.hidden || tunnel.reload(), 2000)
    return () => clearInterval(t)
  }, [tunnel.reload])
  return (
    <Page title="對外網址" lead="透過 Cloudflare Tunnel 讓手機連進來。管理後台只在這台電腦上，不會經過通道。">
      <Ready of={tunnel}>
        {(t) => {
          const wanted = t.state === 'online' || t.state === 'connecting'
          return (
            <>
              <section className={`panel tunnel ${t.state}`}>
                <div>
                  <p className="state"><i />{WORDS[t.state]}{t.state === 'online' && <small>{t.connections} 條線路</small>}</p>
                  {t.url && <p className="url"><a href={t.url} target="_blank" rel="noreferrer">{t.url.replace('https://', '')}</a></p>}
                  {t.problem && <p className="error"><Icon name="warn" />{t.problem}</p>}
                  {t.state === 'notSetUp' ? (
                    <p>在專案資料夾執行一次 <code>popleaf tunnel-setup 你的網域</code>，會建立專屬通道並寫好設定檔。</p>
                  ) : (
                    <Switch label="開放外面連線" help="關掉後，所有掃描網址都會暫停。" on={wanted}
                      change={async (on) => tunnel.set(await api<TunnelStatus>('PUT', '/tunnel', { on }))} />
                  )}
                  {t.url && <Copy text={t.url} label="複製網址" />}
                </div>
                {t.url && <img className="qr" src={qr(t.url)} alt="首頁網址的 QR 碼" />}
              </section>
              <section className="panel">
                <h2>在這台電腦上看</h2>
                <p><a href={state.localPublicUrl} target="_blank" rel="noreferrer">{state.localPublicUrl.replace('http://', '')}</a></p>
                <p className="help">不開通道也能用。瀏覽器只允許 https 或本機網址使用相機，所以手機一定要走對外網址。</p>
              </section>
            </>
          )
        }}
      </Ready>
    </Page>
  )
}

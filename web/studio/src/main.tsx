import { StrictMode, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import type { StudioState, TunnelStatus } from '../../shared/types/api.ts'
import '../../shared/fonts/huninn.css'
import { session } from './api.ts'
import { AddPage } from './pages/add.tsx'
import { AddressPage } from './pages/address.tsx'
import { CheckPage } from './pages/check.tsx'
import { ClaudePage } from './pages/claude.tsx'
import { CollectionsPage } from './pages/collections.tsx'
import { Gate } from './pages/gate.tsx'
import { SettingsPage } from './pages/settings.tsx'
import { StickersPage } from './pages/stickers.tsx'
import { WorkPage } from './pages/work.tsx'
import { WorksPage } from './pages/works.tsx'
import { Link, usePath } from './route.tsx'
import './style.css'
import { Empty, Icon, LinkButton, Notices, Page, Questions, Ready, useApi } from './ui.tsx'

const MENU: [string, string, string][] = [
  ['/', 'cube', '作品'],
  ['/add', 'add', '上架與匯入'],
  ['/collections', 'shelf', '場域'],
  ['/stickers', 'sticker', '提示貼紙'],
  ['/check', 'gauge', '圖片檢測'],
  ['/address', 'globe', '對外網址'],
  ['/claude', 'terminal', 'Claude Code'],
  ['/settings', 'gear', '設定'],
]

function Side({ state }: { state: StudioState }) {
  const path = usePath()
  const tunnel = useApi<TunnelStatus>('/tunnel')
  useEffect(() => {
    const t = setInterval(() => document.hidden || tunnel.reload(), 8000)
    return () => clearInterval(t)
  }, [tunnel.reload])
  const online = tunnel.data?.state === 'online'
  const here = (to: string) => (to === '/' ? path === '/' || path.startsWith('/works/') : path === to || path.startsWith(`${to}/`))
  return (
    <aside>
      <Link to="/" className="brand"><img src="/favicon.svg" alt="" />{state.site.title}</Link>
      <nav>
        {MENU.map(([to, icon, text]) => (
          <Link key={to} to={to} aria-current={here(to) ? 'page' : undefined}><Icon name={icon} />{text}</Link>
        ))}
      </nav>
      <Link to="/address" className={online ? 'line on' : 'line'}>
        <i /><span>{online ? '對外連線中' : tunnel.data?.state === 'connecting' ? '正在連線' : '只有這台電腦看得到'}</span>
      </Link>
    </aside>
  )
}

function Route({ state, refresh }: { state: StudioState; refresh: () => Promise<void> }) {
  const path = usePath()
  const [, page, slug] = path.split('/')
  switch (page) {
    case '': return <WorksPage />
    case 'works': return <WorkPage key={slug} slug={slug} />
    case 'add': return <AddPage />
    case 'collections': return <CollectionsPage state={state} />
    case 'stickers': return <StickersPage />
    case 'check': return <CheckPage />
    case 'address': return <AddressPage state={state} />
    case 'claude': return <ClaudePage />
    case 'settings': return <SettingsPage state={state} refresh={refresh} />
    default: return <Page title="找不到這一頁"><Empty title="網址可能打錯了"><LinkButton to="/" look="main">回到作品</LinkButton></Empty></Page>
  }
}

function Studio() {
  const state = useApi<StudioState>('/state')
  session.ended = () => void state.reload()
  return (
    <>
      <Ready of={state}>
        {(s) => s.signedIn ? (
          <div className="studio">
            <Side state={s} />
            <div className="stage">
              <Route state={s} refresh={state.reload} />
              <footer>製作者：黃政文</footer>
            </div>
          </div>
        ) : <Gate first={!s.hasOwner} done={state.reload} />}
      </Ready>
      <Questions />
      <Notices />
    </>
  )
}

createRoot(document.getElementById('app')!).render(<StrictMode><Studio /></StrictMode>)

import '../../shared/fonts/huninn.css'
import './style.css'
import { h, icon } from './dom.ts'
import { LoadError } from './api.ts'
import { entryPage } from './pages/entry.ts'
import { picturePage } from './pages/picture.ts'
import { workPage } from './pages/work.ts'

const app = document.querySelector('#app') as HTMLElement
const params = new URLSearchParams(location.search)

/** LINE opens links in its own browser; this parameter asks it to hand over to the real one. */
function leaveLine(): boolean {
  if (!/\bLine\//i.test(navigator.userAgent) || params.has('openExternalBrowser')) return false
  params.set('openExternalBrowser', '1')
  location.replace(`${location.pathname}?${params}`)
  return true
}

async function route() {
  const [kind, slug] = location.pathname.split('/').filter(Boolean).map(decodeURIComponent)
  const pages: Record<string, () => Promise<void>> = {
    w: () => workPage(app, slug, params),
    m: () => picturePage(app, slug),
    b: () => entryPage(app, { collection: slug }, params),
  }
  if (!kind) return entryPage(app, {}, params)
  if (!slug || !pages[kind]) throw new LoadError('找不到這個網頁')
  return pages[kind]()
}

if (!leaveLine()) {
  app.append(h('div', { class: 'waiting' }, h('i')))
  route().catch((e) => {
    console.error(e)
    const text = e instanceof LoadError ? e.message : '網頁載入失敗，請重新整理'
    app.replaceChildren(h('main', { class: 'empty' }, h('h1', {}, text), h('a', { class: 'big', href: '/' }, icon('back'), '回首頁')))
  })
}

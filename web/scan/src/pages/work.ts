import { scanSet, type Scope } from '../api.ts'
import { h, icon, title } from '../dom.ts'
import { share } from '../player/share.ts'
import { entryPage } from './entry.ts'
import { coarse, footer, handoff, hills, playerFor, stockUp } from './shared.ts'

export async function workPage(app: HTMLElement, slug: string, params: URLSearchParams) {
  const scope: Scope = { work: slug, preview: params.get('preview') ?? undefined }
  const set = await scanSet(scope)
  const [work] = set.works
  const { about } = work
  if (!about) return entryPage(app, scope, params, set)
  const player = playerFor(set, scope, params, true)
  if (params.get('view') === 'stage') {
    app.replaceChildren()
    return player.stage()
  }
  if (params.get('view') === 'camera') player.camera()
  const open = work.targets.filter((t) => t.picture)
  const art = about.cover ?? work.targets.find((t) => t.thumb)?.thumb
  const label = work.targets.map((t) => t.label).filter(Boolean).join('、')
  app.replaceChildren(
    h('main', { class: 'intro' },
      h('div', { class: 'art' }, art ? h('img', { src: art, alt: '' }) : h('span', { class: 'blank' })),
      h('div', { class: 'words' },
        title(about.title),
        about.description && h('p', { class: 'lead' }, about.description),
        h('p', { class: 'need' }, icon('scan'), label ? `準備好${label}，用相機對準它。` : '準備好圖片，用相機對準它。'),
        h('div', { class: 'actions' },
          h('button', { class: 'big', onclick: player.camera }, icon('photo'), '開啟相機'),
          h('button', { class: 'plain', onclick: player.stage }, icon('cube'), '沒有圖片，先看立體預覽'),
          open.length > 0 && !scope.preview && h('a', { class: 'plain', href: `/m/${slug}` }, icon('print'), '取得圖片')),
        work.files.length > 0 && stockUp(set),
        !coarse() && !scope.preview && handoff(`/w/${slug}`),
        h('div', { class: 'small' },
          about.credit && h('span', {}, about.credit),
          !scope.preview && h('button', { class: 'text', onclick: () => void share(about.title) }, icon('share'), '分享')))),
    hills(), footer(),
  )
}

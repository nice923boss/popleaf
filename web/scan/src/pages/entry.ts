import { scanSet, type Scope } from '../api.ts'
import { h, icon, title } from '../dom.ts'
import type { ScanSet } from '../../../shared/types/public.ts'
import sticker from '../../../shared/sticker.svg'
import { coarse, footer, handoff, hills, playerFor, sprout, stockUp } from './shared.ts'

/** The way in for visitors. It tells what to do and never what there is to find. */
export async function entryPage(app: HTMLElement, scope: Scope, params: URLSearchParams, known?: ScanSet) {
  const set = known ?? (await scanSet(scope))
  const ready = set.works.length > 0
  const player = playerFor(set, scope, params, ready)
  if (ready && params.get('view') === 'camera') player.camera()
  app.replaceChildren(
    h('main', { class: 'entry' },
      sprout(),
      title(set.title),
      set.text && h('p', { class: 'lead' }, set.text),
      ready
        ? h('button', { class: 'big', onclick: player.camera }, icon('photo'), '開啟相機')
        : h('p', { class: 'lead' }, '這裡還在準備，請晚點再來。'),
      ready && stockUp(set),
      ready && h('div', { class: 'asides' },
        h('p', { class: 'clue' }, h('img', { src: sticker, alt: '提示貼紙' }), h('span', {}, '看到這張貼紙，', h('br'), '答案就在附近。')),
        !coarse() && handoff(location.pathname))),
    hills(), footer(),
  )
}

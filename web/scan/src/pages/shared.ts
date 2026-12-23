import type { ScanSet } from '../../../shared/types/public.ts'
import { depotFor } from '../depot.ts'
import { h, icon, toast } from '../dom.ts'
import type { Scope } from '../api.ts'
import type { Player } from '../player/ui.ts'

export const footer = () => h('footer', {}, h('span', {}, '製作者：黃政文'))

export const coarse = () => matchMedia('(pointer: coarse)').matches

/** Layers of cut paper along the bottom of a page. */
export const hills = () =>
  h('div', {
    class: 'hills', 'aria-hidden': 'true',
    html: `<svg viewBox="0 0 1440 260" preserveAspectRatio="none">
      <path fill="#cfdcb4" d="M0 120C160 40 330 36 520 96s360 78 560 14 260-60 360-22v172H0z"/>
      <path fill="#8fb572" d="M0 176c190-76 360-60 560-6s330 50 520-10 280-54 360-26v126H0z"/>
      <path fill="#4e8f5b" d="M0 214c220-56 420-34 640 0s420 26 800-34v80H0z"/>
      <path fill="#1f5b45" d="M0 244c300-34 560-22 800-6s420 6 640-16v38H0z"/></svg>`,
  })

/** The mark of the app, large: a leaf growing out of an open book. */
export const sprout = () =>
  h('div', {
    class: 'sprout', 'aria-hidden': 'true',
    html: `<svg viewBox="2 2 60 58">
      <path fill="#143d2e" d="M8 40.500 32 46.500 56 40.500V52.500L32 58.500 8 52.500z"/>
      <path fill="#fffaf0" d="M8 38C16 34.500 25 35.500 32 41V55C25 49.800 16 48.800 8 51.500z"/>
      <path fill="#efe3c8" d="M56 38C48 34.500 39 35.500 32 41V55C39 49.800 48 48.800 56 51.500z"/>
      <g class="grow"><path d="M32 43C30.800 33 31 27 33 20" fill="none" stroke="#2b6a38" stroke-width="2.800" stroke-linecap="round"/>
      <path class="left" fill="#7fb35a" d="M32 27.500C20.500 29.500 12.500 22.500 12 9.500 24 9.500 32.300 15.500 32 27.500z"/>
      <path class="right" fill="#f5bd3d" d="M32.300 34.500C31.800 23 39 15.500 51.500 15.500 52 27.500 44 35 32.300 34.500z"/>
      <circle fill="#e4573c" cx="36" cy="11.500" r="4.600"/></g></svg>`,
  })

/** On a computer the camera of a phone is the better one. */
export const handoff = (path: string) =>
  h('div', { class: 'handoff' },
    h('img', { src: `/qr.svg?path=${encodeURIComponent(path)}`, alt: '用手機開啟的 QR 碼' }),
    h('p', {}, '用手機掃描，', h('br'), '在手機上開啟相機。'))

/** Above this, visitors decide themselves whether to spend the data. */
const FREE = 60e6

/** Puts everything on the phone while the visitor reads, and says how far it is. Never says what it is. */
export function stockUp(set: ScanSet) {
  const depot = depotFor(set)
  const line = h('p', { class: 'stock', role: 'status' })
  const go = () => void depot.ahead().catch((e) => console.warn(e))
  const saving = (navigator as { connection?: { saveData?: boolean } }).connection?.saveData
  depot.onChange = (s) => {
    if (s.stopped) return line.replaceChildren('下載停住了。', h('button', { class: 'text', onclick: go }, icon('restart'), '再試一次'))
    line.classList.toggle('ready', s.ready)
    if (s.ready) return line.replaceChildren(icon('check'), '故事都存到手機了')
    const percent = Math.min(99, Math.floor((s.bytes / Math.max(1, s.total)) * 100))
    line.replaceChildren(s.queued ? `現場人多，正在排隊下載 ${percent}%` : `故事先存到手機 ${percent}%`)
  }
  void depot.missing().then((bytes) => {
    if (bytes <= FREE && !saving) return go()
    line.replaceChildren(h('button', { class: 'text', onclick: go }, icon('save'), `先把故事存到手機（${Math.ceil(bytes / 1e6)} MB）`))
  })
  return line
}

/** The player is large, so it loads after the page has been drawn. */
export function playerFor(set: ScanSet, scope: Scope, params: URLSearchParams, warm: boolean) {
  let made: Promise<Player> | undefined
  const get = () =>
    (made ??= import('../player/ui.ts').then(async ({ Player }) => {
      const player = new Player(set, scope, () => {
        made = undefined
      })
      if (params.has('debug')) (await import('../debug.ts')).attachDebug(player)
      return player
    }))
  const fail = (e: unknown) => {
    console.error(e)
    made = undefined
    toast('播放器載入失敗，請檢查網路後重新整理')
  }
  if (warm) get().then((p) => p.warmUp()).catch(fail)
  return {
    camera: () => void get().then((p) => p.openCamera()).catch(fail),
    stage: () => void get().then((p) => p.openStage()).catch(fail),
  }
}

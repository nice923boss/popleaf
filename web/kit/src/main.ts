/** The workbench: rates pictures, checks works and plays them, all on this computer. */
import '../../shared/fonts/huninn.css'
import '../../scan/src/style.css'
import './style.css'
import type { Manifest } from '../../shared/types/manifest.ts'
import type { Issue, Report, TargetReport } from '../../shared/types/report.ts'
import { count, percent, size } from '../../shared/format.ts'
import { drawHeat, level } from '../../shared/rating.ts'
import { source } from '../../scan/src/api.ts'
import { h, icon, toast } from '../../scan/src/dom.ts'
import { footer, hills, sprout } from '../../scan/src/pages/shared.ts'
import { Player } from '../../scan/src/player/ui.ts'
import { type Files, fromDrop, fromPicker, openDesk, rooted, Shelf, toScanSet } from './files.ts'

interface Work {
  files: Files
  manifest: Manifest
  report?: Report
  shelf: Shelf
}

const PICTURE = /\.(png|jpe?g|webp)$/i
const app = document.querySelector('#app') as HTMLElement
const desk = openDesk()
const served = location.protocol.startsWith('http')
const urls: string[] = []
let work: Work | undefined
let player: Player | undefined

source.quiet = true

const blobUrl = (data: BlobPart, type = '') => {
  const url = URL.createObjectURL(new Blob([data], { type }))
  urls.push(url)
  return url
}

// --- parts of the page ----------------------------------------------------

const stars = (value: number) => {
  const [, tone, word] = level(value)
  return h('span', { class: `stars ${tone}` }, h('span', { 'aria-hidden': 'true', style: `--share:${value / 5}` }, '★★★★★'), h('b', {}, value.toFixed(1)), h('em', {}, word))
}

const fact = (name: string, value: string) => h('div', {}, h('dt', {}, name), h('dd', {}, value))

function rated(url: string, t: TargetReport, note = '') {
  const map = h('canvas')
  drawHeat(map, t.heat)
  return h('article', { class: 'target' },
    h('span', { class: 'heat' }, h('img', { src: url, alt: '辨識圖，紅色是不好認的地方' }), map),
    h('div', {}, h('h2', {}, note || '這張圖片'), stars(t.stars),
      h('dl', { class: 'facts' }, fact('模擬掃描成功率', percent(t.scanRate)), fact('有細節的面積', percent(t.coverage)), fact('大小', `${t.width} × ${t.height}`)),
      t.advice.length > 0 && h('ul', { class: 'advice' }, ...t.advice.map((a) => h('li', {}, a)))))
}

const issues = (list: Issue[], tone: 'bad' | 'warn') =>
  list.length > 0 && h('ul', { class: `issues ${tone}` }, ...list.map((i) => h('li', {}, icon(tone === 'bad' ? 'close' : 'warn'), h('span', {}, h('code', {}, i.at), i.message))))

function picker(props: Record<string, unknown>, text: string, look: string, name: string) {
  const input = h('input', { type: 'file', hidden: true, ...props, onchange: () => input.files?.length && void fromPicker(input.files).then(take).then(() => (input.value = '')) })
  return h('span', {}, input, h('button', { class: look, onclick: () => input.click() }, icon(name), text))
}

const pickers = (first: string) => [
  picker({ webkitdirectory: true }, '選資料夾', first, 'folder'),
  picker({ accept: '.popleaf,.zip,image/png,image/jpeg,image/webp' }, '選圖片或 .popleaf', 'plain', 'picture'),
]

function start(error?: Issue[]) {
  app.replaceChildren(
    h('main', { class: 'entry bench-start' }, sprout(), h('h1', {}, 'Popleaf 工作台'),
      h('p', { class: 'lead' }, '把作品資料夾、.popleaf 檔或一張圖片拖進來。檔案只留在這台電腦。'),
      error && issues(error, 'bad'),
      h('div', { class: 'actions' }, ...pickers('big'))),
    hills(), footer())
}

function busy(text: string) {
  app.replaceChildren(h('main', { class: 'empty' }, h('div', { class: 'waiting' }, h('i')), h('p', {}, text)))
}

const page = (...inside: (Node | string | false | null | undefined)[]) => app.replaceChildren(h('main', { class: 'bench' }, ...inside), footer())

// --- one picture ----------------------------------------------------------

async function rate(name: string, data: Uint8Array<ArrayBuffer>) {
  busy('正在評估圖片')
  const answer = await desk.rate(data)
  if ('issues' in answer) return start(answer.issues)
  page(h('header', {}, h('h1', {}, '圖片好不好認'), h('p', { class: 'lead' }, name)),
    rated(blobUrl(data), answer.report),
    h('div', { class: 'actions' }, ...pickers('plain')))
}

// --- a work ---------------------------------------------------------------

/** Reads the manifest only, so that the scene can be shown right away. */
async function load(files: Files): Promise<Work | Issue[]> {
  work?.shelf.close()
  urls.splice(0).forEach((u) => URL.revokeObjectURL(u))
  work = undefined
  await desk.clear()
  const refused: Issue[] = []
  for (const [path, data] of files) {
    await desk.put(path, data).catch(() => refused.push({ at: path, message: '檔名不能用，請改成英數字、連字號與底線' }))
  }
  const answer = await desk.manifest()
  if ('issues' in answer) return [...refused, ...answer.issues]
  work = { files, manifest: answer.manifest, shelf: new Shelf(files) }
  return refused.length > 0 ? refused : work
}

/** Opens the player on the work at hand. */
async function play(w: Work, mode: 'stage' | 'camera', held = false): Promise<Player> {
  source.locate = (path) => {
    const url = w.shelf.url(path)
    if (!url) throw new Error(`作品裡沒有 ${path}`)
    return url
  }
  const plf = await Promise.all(w.manifest.targets.map(async (_, i) => (mode === 'camera' ? blobUrl(await desk.target(i)) : '')))
  const made = new Player(await toScanSet(w.manifest, w.shelf, (i) => plf[i]), {}, () => (player = undefined))
  player = made
  made.engine.held = held
  Object.assign(window, { popleaf: made })
  await (mode === 'stage' ? made.openStage() : made.openCamera())
  return made
}

function show(w: Work) {
  const { manifest: m, report: r } = w
  const good = !!r && r.errors.length === 0
  const save = async () => {
    const data = await desk.pack()
    h('a', { href: blobUrl(data), download: `${m.slug}.popleaf` }).click()
    toast(`已打包 ${m.slug}.popleaf，把它交給平台管理員匯入`, 6000)
  }
  const run = (mode: 'stage' | 'camera') => void play(w, mode).catch((e) => (console.error(e), toast(String(e?.message ?? e), 8000)))
  page(
    h('header', {}, h('h1', {}, m.title), m.description && h('p', { class: 'lead' }, m.description)),
    h('div', { class: 'actions' },
      h('button', { class: 'big', onclick: () => run('stage') }, icon('cube'), '立體預覽'),
      h('button', { class: 'plain', disabled: !good, onclick: () => run('camera') }, icon('photo'), '用相機試'),
      h('button', { class: 'plain', disabled: !good, onclick: () => void save() }, icon('save'), '打包成 .popleaf')),
    !r && h('p', { class: 'checking', role: 'status' }, h('i'), '正在檢查圖片與檔案'),
    r && issues(r.errors, 'bad'), r && issues(r.warnings, 'warn'),
    good && r.warnings.length === 0 && h('p', { class: 'fine' }, icon('check'), '檢查通過，可以打包。'),
    ...(r?.targets ?? []).map((t) => {
      const spec = m.targets.find((x) => x.id === t.id)
      return rated((spec && w.shelf.url(spec.image)) ?? '', t, spec?.label || `辨識圖 ${t.id}`)
    }),
    r && h('ul', { class: 'lines' },
      ...r.models.map((x) => h('li', {}, h('span', {}, '模型 ', h('code', {}, x.path)), h('span', {}, `${count(x.triangles)} 個三角形${x.animations.length ? `，動作：${x.animations.join('、')}` : ''}`))),
      h('li', {}, h('span', {}, '檔案'), h('span', {}, `${r.files} 個，共 ${size(r.bytes)}`))),
    h('div', { class: 'actions other' }, ...pickers('plain')))
}

async function open(files: Files) {
  busy('正在讀取作品')
  const w = await load(files)
  if (Array.isArray(w)) return start(w)
  show(w)
  await inspect(w)
}

async function inspect(w: Work) {
  const answer = await desk.check()
  if (work !== w) return
  if ('issues' in answer) return start(answer.issues)
  w.report = answer.report
  show(w)
}

async function take(given: Files) {
  try {
    const files = rooted(given)
    const [first] = files
    if (!first) return toast('沒有讀到檔案')
    if (!files.has('popleaf.json') && files.size === 1) {
      const [name, data] = first
      if (PICTURE.test(name)) return await rate(name, data)
      if (/\.(popleaf|zip)$/i.test(name)) {
        busy('正在讀取作品')
        const answer = await desk.unzip(data)
        if ('issues' in answer) return start(answer.issues)
        const inside: Files = new Map()
        for (const path of answer.files) inside.set(path, await desk.read(path))
        return await open(inside)
      }
    }
    if (!files.has('popleaf.json')) return start([{ at: 'popleaf.json', message: '資料夾裡找不到這個檔案' }])
    await open(files)
  } catch (e) {
    console.error(e)
    start([{ at: '讀取', message: e instanceof Error ? e.message : String(e) }])
  }
}

// --- files from the `preview` command -------------------------------------

async function fetched(): Promise<Files> {
  const list = (await (await fetch('/files.json', { cache: 'no-store' })).json()) as string[]
  return new Map(await Promise.all(list.map(async (path): Promise<[string, Uint8Array<ArrayBuffer>]> =>
    [path, new Uint8Array(await (await fetch(`/files/${path.split('/').map(encodeURIComponent).join('/')}`, { cache: 'no-store' })).arrayBuffer())])))
}

/** Follows the folder: a saved file shows up here, in the scene that is open. */
function follow() {
  let queue = Promise.resolve()
  new EventSource('/changes').onmessage = () => {
    queue = queue.then(async () => {
      const staged = player?.root.dataset.mode === 'stage'
      player?.close()
      const w = await load(await fetched())
      if (Array.isArray(w)) return start(w)
      show(w)
      if (staged) await play(w, 'stage').catch((e) => (console.error(e), toast(String(e?.message ?? e), 8000)))
      await inspect(w)
    }).catch((e) => console.error(e))
  }
}

document.addEventListener('dragover', (e) => (e.preventDefault(), document.body.classList.add('over')))
document.addEventListener('dragleave', (e) => e.relatedTarget || document.body.classList.remove('over'))
document.addEventListener('drop', (e) => {
  e.preventDefault()
  document.body.classList.remove('over')
  if (!e.dataTransfer) return
  fromDrop(e.dataTransfer.items).then(take, (error) => {
    console.error(error)
    start([{ at: '讀取', message: '這個瀏覽器讀不到拖進來的資料夾，請改按「選資料夾」' }])
  })
})

if (served && new URLSearchParams(location.search).has('look')) {
  // `popleaf.mjs look` calls this, then moves time and the viewpoint by itself.
  Object.assign(window, {
    openStill: async () => {
      const w = await load(await fetched())
      if (Array.isArray(w)) throw new Error(w.map((i) => `${i.at}：${i.message}`).join('\n'))
      await play(w, 'stage', true)
    },
  })
} else if (served) {
  void fetched().then(open).then(follow, (e) => (console.error(e), start()))
} else {
  start()
}

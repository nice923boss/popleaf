/** Everything on top of the picture: finder, captions, buttons, results. */
import type { ScanSet } from '../../../shared/types/public.ts'
import { foundName, type Scope } from '../api.ts'
import { h, icon, toast } from '../dom.ts'
import { CameraError, inAppBrowser, isIOS, type CameraProblem } from '../track/camera.ts'
import { canRecord, deliver, MAX_SECONDS, type Recording, type Shot } from './capture.ts'
import { Engine, type Entry } from './engine.ts'
import { Hint } from './hint.ts'
import type { Story } from './host.ts'
import { copy, share } from './share.ts'

const TIPS = ['靠近一點，讓圖片占畫面一半以上', '有反光的話，換個角度試試', '把圖片攤平，四個角都露出來']
const DARK = 42
/** How long to go on about a sticker that is out of view, in ms. */
const NEAR = 20_000

const PROBLEMS: Record<CameraProblem, () => [string, string]> = {
  denied: () => ['相機權限沒有開', isIOS() ? '點網址列旁的選單，選「網站設定」，把「相機」改成「允許」，再回來按一次。' : '點網址列左邊的圖示，選「權限」，把「相機」改成「允許」，再回來按一次。'],
  missing: () => ['這台裝置沒有相機', '請用手機或平板開啟這個網址。'],
  busy: () => ['相機正在被使用', '關掉其他正在用相機的 App 或分頁，再按一次。'],
  unsupported: () => ['這個瀏覽器不能開相機', '請更新系統，或改用 Safari、Chrome 開啟。'],
  embedded: () => ['請換瀏覽器開啟', `目前是在 App 裡面開的網頁，不能用相機。點右上角選單，選「用 ${isIOS() ? 'Safari' : 'Chrome'} 開啟」。`],
}

export class Player {
  readonly engine: Engine
  readonly root: HTMLElement
  private canvas = h('canvas', { class: 'view' })
  private finder = h('div', { class: 'finder' })
  private tip = h('p', { class: 'tip', role: 'status' })
  private strip = h('p', { class: 'caption', 'aria-live': 'polite' })
  private loader = h('div', { class: 'loader', role: 'progressbar' }, h('i'), h('span'))
  private dots = h('div', { class: 'dots', 'aria-hidden': 'true' })
  private nextButton = h('button', { class: 'next', 'aria-label': '下一段', onclick: () => this.engine.next() }, icon('next'))
  private modeButton = h('button', { class: 'key blue', onclick: () => this.toggle() })
  private videoButton = h('button', { class: 'key orange', onclick: () => void this.film() })
  private soundButton = h('button', { class: 'round', onclick: () => this.mute() })
  private timer = h('div', { class: 'timer', role: 'timer' })
  private hint: Hint
  private shots: Shot[] = []
  private recording?: Recording
  private searching = performance.now()
  private everSeen = false
  private luma = 128
  private ticking = 0
  private busy = false
  /** Names of works found while hunting, by key. */
  private names = new Map<string, string>()

  constructor(private set: ScanSet, private scope: Scope, private leave: () => void) {
    this.root = h('section', { class: 'player', 'data-mode': 'idle', 'aria-label': 'AR 播放' },
      this.canvas, this.finder, h('div', { class: 'flash' }),
      h('header', { class: 'top' },
        h('div', { class: 'tools' },
          h('button', { class: 'round', 'aria-label': '從頭開始', onclick: () => this.restart() }, icon('restart')),
          this.soundButton),
        this.dots,
        h('button', { class: 'done', onclick: () => this.engine.finish() }, '完成')),
      this.timer,
      h('div', { class: 'low' }, this.loader, this.tip, this.strip,
        h('div', { class: 'dock' },
          this.modeButton,
          h('button', { class: 'key green', 'aria-label': '拍照', onclick: () => void this.snap() }, icon('photo')),
          canRecord() && this.videoButton),
        this.nextButton),
    )
    if (scope.preview) this.root.append(h('div', { class: 'draft' }, '預覽'))
    document.body.append(this.root)
    this.engine = new Engine(this.canvas, set, {
      sight: (e) => this.sight(e),
      caption: (t) => this.caption(t),
      story: (s) => this.story(s),
      finish: () => this.ending(),
      loading: (n) => this.loading(n),
      sticker: (at) => this.root.dataset.sight === 'true' || this.hint.show(at),
      luma: (v) => (this.luma += (v - this.luma) * 0.1),
      problem: (m) => toast(m, 6000),
    })
    this.hint = new Hint(this.engine.sound)
    this.finder.after(this.hint.root)
    this.root.addEventListener('pointerdown', () => this.engine.sound.unlock(), { passive: true })
    this.taps()
    this.drawSound()
    this.drawVideo()
    this.ticking = window.setInterval(() => this.tick(), 400)
  }

  /** Visitors are looking for pictures they know nothing about, so nothing may give them away. */
  private get hunt() {
    return this.set.works.every((w) => !w.about)
  }

  /** Starts loading while the visitor is still reading the introduction. */
  warmUp() {
    const { depot, entries } = this.engine
    this.engine.loadTracker().catch(() => {})
    // The scene waits until its files came through the line, unless its picture shows up first.
    if (entries.length === 1) depot.ahead().then(() => this.engine.current ?? this.engine.prepare(entries[0])).catch(() => {})
  }

  // --- modes --------------------------------------------------------------

  async openCamera() {
    if (this.busy) return
    this.busy = true
    this.show('camera')
    this.everSeen = false
    this.searching = performance.now()
    this.drawFinder()
    try {
      await this.engine.startCamera()
      this.searching = performance.now()
    } catch (e) {
      const problem = e instanceof CameraError ? e.problem : undefined
      const [title, text] = problem ? PROBLEMS[problem]() : ['相機沒有開成功', e instanceof Error ? e.message : '請再試一次。']
      this.cameraProblem(title, text)
    } finally {
      this.busy = false
    }
  }

  async openStage(entry?: Entry) {
    if (this.busy) return
    this.busy = true
    this.show('stage')
    await this.engine.startStage(entry).finally(() => (this.busy = false))
  }

  private toggle() {
    if (this.engine.mode === 'stage') void this.openCamera()
    else void this.openStage()
  }

  private show(mode: 'camera' | 'stage') {
    document.documentElement.classList.add('playing')
    this.root.dataset.mode = mode
    this.root.dataset.sight = String(mode === 'stage')
    const [name, label] = mode === 'camera' ? ['cube', '不用相機，看立體預覽'] : ['scan', '開啟相機']
    this.modeButton.replaceChildren(icon(name))
    this.modeButton.setAttribute('aria-label', label)
    this.modeButton.title = label
    this.drawMode()
  }

  /** The stage would show a scene nobody has found yet. */
  private drawMode() {
    this.modeButton.hidden = this.hunt && !this.engine.current
  }

  close() {
    clearInterval(this.ticking)
    this.hint.dispose()
    this.engine.dispose()
    this.root.remove()
    document.documentElement.classList.remove('playing')
    this.leave()
  }

  private cameraProblem(title: string, text: string) {
    const again = () => (sheet.remove(), void this.openCamera())
    const stage = () => (sheet.remove(), void this.openStage())
    const sheet = this.sheet('problem', h('h2', {}, title), h('p', {}, text),
      h('div', { class: 'actions' },
        h('button', { class: 'big', onclick: again }, icon('scan'), '再試一次'),
        !this.hunt && h('button', { class: 'plain', onclick: stage }, icon('cube'), '看立體預覽'),
        inAppBrowser() && h('button', { class: 'plain', onclick: () => void copy(location.href) }, icon('link'), '複製網址')))
  }

  // --- finding the picture ------------------------------------------------

  private drawFinder() {
    const { entries } = this.engine
    const one = entries.length === 1 && !this.hunt ? entries[0].target : undefined
    const frame = h('div', { class: 'frame', style: `--aspect:${one?.aspect ?? 1.2}` }, h('i'), h('i'), h('i'), h('i'),
      one?.thumb ? h('img', { src: one.thumb, alt: '' }) : null)
    this.finder.replaceChildren(frame, h('h2', {}, `對準${one?.label ?? (this.hunt ? '你找到的圖片' : '圖片')}`))
  }

  private sight(entry: Entry | null) {
    this.root.dataset.sight = String(!!entry)
    if (entry) {
      this.hint.hide()
      this.root.classList.remove('near')
      if (!this.everSeen && this.engine.mode === 'camera' && navigator.userActivation?.hasBeenActive) navigator.vibrate?.(25)
      this.everSeen = true
      this.tip.textContent = ''
      this.drawMode()
      this.learn(entry.work.key)
    } else {
      this.searching = performance.now()
    }
  }

  private learn(key: string) {
    if (!this.hunt || this.names.has(key)) return
    this.names.set(key, '')
    foundName(key).then((f) => this.names.set(key, f.title), () => this.names.delete(key))
  }

  /** Advice changes with how long the search has taken and how dark it is. */
  private tick() {
    this.drawTimer()
    if (this.engine.mode !== 'camera' || this.root.dataset.sight === 'true') return
    const waited = (performance.now() - this.searching) / 1000
    const lost = this.everSeen && waited < 6
    this.root.classList.toggle('lost', lost)
    const near = performance.now() - this.hint.seenAt < NEAR
    this.root.classList.toggle('near', this.hint.on)
    const tip = this.hint.on ? ''
      : this.engine.onPassed ? '這張找到了，到別的地方看看'
      : near ? '剛剛看到提示貼紙，答案就在附近'
      : lost ? '把鏡頭移回圖片，故事會接著演'
      : this.engine.last && this.luma < DARK ? '這裡太暗了，開個燈試試'
      : waited > 5 ? TIPS[Math.floor((waited - 5) / 5) % TIPS.length] : ''
    if (this.tip.textContent !== tip) this.tip.textContent = tip
  }

  private loading(share: number | null) {
    this.loader.classList.toggle('on', share !== null)
    if (share === null) return
    const percent = Math.round(share * 100)
    this.loader.style.setProperty('--share', String(share))
    this.loader.setAttribute('aria-valuenow', String(percent))
    ;(this.loader.lastChild as HTMLElement).textContent = percent > 0 && percent < 99 ? `載入故事 ${percent}%` : '故事準備中'
  }

  // --- story --------------------------------------------------------------

  private caption(text: string | null) {
    this.strip.classList.remove('in')
    if (!text) return
    void this.strip.offsetWidth
    this.strip.textContent = text
    this.strip.classList.add('in')
  }

  private story(s: Story) {
    const many = s.chapters > 1
    if (this.dots.childElementCount !== (many ? s.chapters : 0)) {
      this.dots.replaceChildren(...Array.from({ length: many ? s.chapters : 0 }, () => h('i')))
    }
    ;[...this.dots.children].forEach((d, i) => (d.className = i < s.chapter ? 'past' : i === s.chapter ? 'now' : ''))
    this.nextButton.classList.toggle('on', s.chapters > 0)
    this.nextButton.classList.toggle('ready', s.ready)
    const last = s.chapter + 1 >= s.chapters
    this.nextButton.replaceChildren(icon(last ? 'check' : 'next'))
    this.nextButton.setAttribute('aria-label', last ? '看完了' : '下一段')
  }

  private restart() {
    this.dots.replaceChildren()
    void this.engine.restart()
  }

  private taps() {
    let from: { x: number; y: number; at: number } | null = null
    this.canvas.addEventListener('pointerdown', (e) => (from = { x: e.clientX, y: e.clientY, at: e.timeStamp }))
    this.canvas.addEventListener('pointerup', (e) => {
      const f = from
      from = null
      if (f && Math.hypot(e.clientX - f.x, e.clientY - f.y) < 12 && e.timeStamp - f.at < 500) this.engine.tap(e.clientX, e.clientY)
    })
  }

  private mute() {
    this.engine.sound.setMuted(!this.engine.sound.muted)
    this.drawSound()
  }

  private drawSound() {
    const { muted } = this.engine.sound
    this.soundButton.replaceChildren(icon(muted ? 'mute' : 'sound'))
    this.soundButton.setAttribute('aria-label', muted ? '開啟聲音' : '關閉聲音')
  }

  // --- pictures -----------------------------------------------------------

  private async snap() {
    this.root.classList.remove('snap')
    void this.root.offsetWidth
    this.root.classList.add('snap')
    const shot = await this.engine.photo().catch(() => null)
    if (!shot) return toast('照片沒有拍成，請再按一次')
    this.shots = [...this.shots, shot]
    this.showShot(shot)
  }

  private async film() {
    if (this.recording) {
      const r = this.recording
      this.recording = undefined
      this.drawVideo()
      const shot = await r.finish(this.fileName)
      this.shots = [...this.shots, shot]
      this.showShot(shot)
      return
    }
    try {
      this.recording = this.engine.record()
    } catch (e) {
      console.error(e)
      toast('這個瀏覽器不能錄影，可以改用手機的螢幕錄影')
    }
    this.drawVideo()
  }

  private get fileName() {
    return this.engine.current?.work.about?.slug ?? 'popleaf'
  }

  private drawVideo() {
    this.root.classList.toggle('filming', !!this.recording)
    this.videoButton.replaceChildren(icon(this.recording ? 'stop' : 'video'))
    this.videoButton.setAttribute('aria-label', this.recording ? '停止錄影' : '錄影')
    this.drawTimer()
  }

  private drawTimer() {
    const s = this.recording?.seconds
    if (s === undefined) return
    this.timer.textContent = `0:${String(Math.min(59, Math.floor(s))).padStart(2, '0')}`
    if (s >= MAX_SECONDS) void this.film()
  }

  private media(s: Shot) {
    return s.kind === 'photo' ? h('img', { src: s.url, alt: '剛拍的照片' }) : h('video', { src: s.url, controls: true, playsinline: true, loop: true, autoplay: true })
  }

  private showShot(shot: Shot) {
    const sheet = this.sheet('shot', this.media(shot),
      h('div', { class: 'actions' },
        h('button', { class: 'big', onclick: () => void deliver(shot, this.set.title) }, icon('save'), navigator.maxTouchPoints > 0 ? '儲存或分享' : '儲存'),
        h('button', { class: 'plain', onclick: () => sheet.remove() }, shot.kind === 'photo' ? '繼續拍' : '回到故事')))
  }

  // --- sheets -------------------------------------------------------------

  private sheet(kind: string, ...content: (Node | string | false)[]): HTMLElement {
    this.root.querySelector(`.sheet.${kind}`)?.remove()
    const sheet = h('div', { class: `sheet ${kind}`, role: 'dialog', 'aria-modal': 'true' }, h('div', { class: 'leaf' }, ...content))
    this.root.append(sheet)
    sheet.querySelector<HTMLElement>('button')?.focus({ preventScroll: true })
    return sheet
  }

  private ending() {
    if (this.recording) void this.film()
    const work = this.engine.current?.work
    const close = () => sheet.remove()
    const again = () => (close(), this.restart())
    const onward = () => (close(), this.moveOn())
    const gallery = this.shots.length > 0 && h('div', { class: 'gallery' },
      ...this.shots.map((s) => h('button', { 'aria-label': s.kind === 'photo' ? '看照片' : '看影片', onclick: () => this.showShot(s) },
        s.kind === 'photo' ? h('img', { src: s.url, alt: '' }) : h('video', { src: `${s.url}#t=0.1`, muted: true, playsinline: true }))))
    const leave = h('button', { class: 'plain', onclick: () => this.close() }, icon('back'), '離開')
    const actions = !work ? [h('button', { class: 'big', onclick: close }, icon('scan'), '繼續找圖片'), leave]
      : this.hunt ? [h('button', { class: 'big', onclick: onward }, icon('scan'), '繼續找'), h('button', { class: 'plain', onclick: again }, icon('restart'), '再看一次'), leave]
      : [h('button', { class: 'big', onclick: again }, icon('restart'), '再看一次'), leave,
          !this.scope.preview && h('button', { class: 'plain', onclick: () => void share(this.set.title) }, icon('share'), '分享')]
    const sheet = this.sheet('ending',
      h('h2', {}, (work && (work.about?.title || this.names.get(work.key))) || (work ? '找到了' : this.set.title)),
      gallery || h('p', {}, work ? '故事到這裡。' : '還沒掃到圖片。'),
      h('div', { class: 'actions' }, ...actions))
  }

  private moveOn() {
    this.engine.moveOn()
    this.everSeen = false
    this.searching = performance.now()
    this.dots.replaceChildren()
    this.nextButton.classList.remove('on', 'ready')
    if (this.engine.mode === 'stage') void this.openCamera()
    else this.drawMode()
  }
}

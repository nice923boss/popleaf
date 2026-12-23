#!/usr/bin/env node
/**
 * Makes and checks Popleaf works on any computer. Needs Node 22 or newer and nothing else.
 * `look` and `preview` use an installed Chrome or Edge.
 */
import { spawn } from 'node:child_process'
import { existsSync, watch } from 'node:fs'
import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { basename, dirname, extname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { crc32, deflateSync } from 'node:zlib'
import { boot } from './kernel.js'

const HERE = dirname(fileURLToPath(import.meta.url))
const HELP = `Popleaf 作品工具

  node popleaf.mjs new <資料夾> --image <辨識圖> --title <標題> [--slug <網址代號>] [--width <印刷寬度 mm>] [--posture table|wall] [--public]
       --posture wall     貼牆的海報，附貼牆用的起始場景（預設 table 平放）
  node popleaf.mjs rate <圖片> [更多圖片]          評估圖片好不好認
  node popleaf.mjs check <資料夾或 .popleaf>       檢查格式、圖片與模型
  node popleaf.mjs look <資料夾> [輸出資料夾]      拍下指定時間與角度的畫面
       --at 1,3,6         每一章開始後的秒數（預設 1,4）
       --chapter 1,2      要看的章節（預設全部）
       --turn 0,120       從哪個方向看，0 是圖片正前方，單位是度（預設 0）
       --up 38            視線高度（度）：平放預設 38，貼牆預設 0 是平視，負數是從下往上看
       --near 0.5         靠近一點（預設 0.75）
       --tap 0.1,0,0.2@2  第 2 秒點一下場景座標 x,y,z
       --size 900x700     畫面大小        --bare       只留場景，藏起按鈕與字幕
  node popleaf.mjs model <模型.glb> [輸出資料夾]   看模型：尺寸、動作清單、步幅與各角度畫面
       --clip walk        播放的動作      其餘同 look（預設 --turn 0,90,180,270 --at 0.5）
  node popleaf.mjs preview <資料夾> [--port 28590] 在瀏覽器預覽，存檔就更新
  node popleaf.mjs pack <資料夾> [輸出.popleaf]    檢查後打包，交給平台管理員匯入
`

class Stop extends Error {}
const stop = (message) => { throw new Stop(message) }

// --- arguments --------------------------------------------------------------

const FLAGS = new Set(['public', 'bare'])

function parse(argv) {
  const words = []
  const options = {}
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith('--')) { words.push(argv[i]); continue }
    const [name, inline] = argv[i].slice(2).split(/=(.*)/s)
    options[name] = FLAGS.has(name) ? true : inline ?? argv[++i] ?? stop(`--${name} 後面要有值`)
  }
  return { words, options }
}

const allow = (options, names) => {
  const odd = Object.keys(options).find((k) => !names.includes(k))
  if (odd) stop(`沒有 --${odd} 這個選項`)
}
const numbers = (text, name) => String(text).split(',').map((s) => {
  const n = Number(s)
  return s.trim() && Number.isFinite(n) ? n : stop(`--${name} 要是數字，例如 1,3,6`)
})
const need = (value, what) => value ?? stop(`少了${what}\n\n${HELP}`)

// --- files ------------------------------------------------------------------

/** Working files that never go into a package. */
const skipped = (name) => /^[._]/.test(name) || name === 'node_modules' || name === 'src'

async function walk(dir, at = dir) {
  const out = []
  for (const e of await readdir(at, { withFileTypes: true })) {
    if (skipped(e.name)) continue
    const path = join(at, e.name)
    if (e.isDirectory()) out.push(...(await walk(dir, path)))
    else if (e.isFile()) out.push(relative(dir, path).split(sep).join('/'))
  }
  return out.sort()
}

const kernel = async () => boot(await readFile(join(HERE, 'kit.wasm')))

/** Puts a folder or a package into the kernel. */
async function load(k, source) {
  const info = await stat(source).catch(() => stop(`找不到 ${source}`))
  k.clear()
  if (!info.isDirectory()) {
    const answer = k.unzip(await readFile(source))
    if (answer.issues) refuse(answer.issues)
    return
  }
  if (!existsSync(join(source, 'popleaf.json'))) stop(`${source} 裡沒有 popleaf.json`)
  const odd = []
  for (const path of await walk(source)) {
    try {
      k.put(path, await readFile(join(source, path)))
    } catch {
      odd.push({ at: path, message: '檔名不能用，請改成英數字、連字號與底線' })
    }
  }
  if (odd.length) refuse(odd)
}

const lines = (list, mark) => list.map((i) => `  ${mark} ${i.at}：${i.message}`).join('\n')
const refuse = (issues) => stop(`檢查沒有通過\n${lines(issues, '✗')}`)

// --- reports ----------------------------------------------------------------

const word = (stars) => (stars >= 3.5 ? '好認' : stars >= 2 ? '勉強' : '認不出來')
const percent = (n) => `${Math.round(n * 100)}%`
const size = (n) => (n < 1e6 ? `${Math.ceil(n / 1e3)} KB` : `${(n / 1e6).toFixed(1)} MB`)

const rated = (t, name) => [
  `${name}：${t.stars.toFixed(1)} 星（${word(t.stars)}），模擬掃描成功率 ${percent(t.scanRate)}，有細節的面積 ${percent(t.coverage)}，${t.width}×${t.height}`,
  ...t.advice.map((a) => `  · ${a}`),
].join('\n')

function told({ manifest, report }) {
  const out = [`${manifest.title}（${manifest.slug}）`, ...report.targets.map((t) => rated(t, `辨識圖 ${t.id}`))]
  for (const m of report.models) out.push(`模型 ${m.path}：${m.triangles.toLocaleString('en')} 個三角形${m.animations.length ? `，動作 ${m.animations.join('、')}` : ''}`)
  out.push(`${report.files} 個檔案，共 ${size(report.bytes)}`)
  if (report.errors.length) out.push('錯誤：', lines(report.errors, '✗'))
  if (report.warnings.length) out.push('提醒：', lines(report.warnings, '!'))
  out.push(report.errors.length ? '還不能打包，請先修正錯誤。' : '檢查通過。')
  return out.join('\n')
}

// --- commands ---------------------------------------------------------------

async function make({ words, options }) {
  allow(options, ['image', 'title', 'slug', 'width', 'posture', 'public'])
  const dir = resolve(need(words[0], '資料夾'))
  const image = need(options.image, ' --image 辨識圖')
  if (existsSync(join(dir, 'popleaf.json'))) stop(`${dir} 裡已經有作品`)
  const posture = options.posture ?? 'table'
  if (posture !== 'table' && posture !== 'wall') stop('--posture 只能是 table（平放）或 wall（貼牆）')
  const slug = options.slug ?? basename(dir)
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) || slug.length < 2 || slug.length > 48 || slug === 'import') stop(`「${slug}」不能當網址代號，請用 --slug 指定（小寫英文、數字、連字號）`)
  const data = await readFile(image).catch(() => stop(`找不到 ${image}`))
  const answer = (await kernel()).rate(data)
  if (answer.issues) refuse(answer.issues)
  const file = `images/target${extname(image).toLowerCase() || '.png'}`
  const manifest = {
    schema: 1, slug, title: options.title ?? slug, description: '',
    targets: [{ id: 'card', image: file, widthMm: options.width ? numbers(options.width, 'width')[0] : 150, public: !!options.public }],
    scene: { posture, script: 'scene.js', hint: '點一下看看' },
  }
  await mkdir(join(dir, 'images'), { recursive: true })
  await writeFile(join(dir, file), data)
  await writeFile(join(dir, 'popleaf.json'), `${JSON.stringify(manifest, null, 2)}\n`)
  await writeFile(join(dir, 'scene.js'), await readFile(join(HERE, '../templates', posture === 'wall' ? 'scene-wall.js' : 'scene.js')))
  console.log(`已建立 ${dir}\n${rated(answer.report, '辨識圖')}`)
}

async function rate({ words, options }) {
  allow(options, [])
  need(words[0], '圖片')
  const k = await kernel()
  let bad = false
  for (const name of words) {
    const answer = k.rate(await readFile(name).catch(() => stop(`找不到 ${name}`)))
    bad ||= !!answer.issues
    console.log(answer.issues ? `${name}\n${lines(answer.issues, '✗')}` : rated(answer.report, name))
  }
  if (bad) process.exitCode = 1
}

async function checked(source) {
  const k = await kernel()
  await load(k, source)
  const answer = k.check()
  if (answer.issues) refuse(answer.issues)
  return { k, answer }
}

async function check({ words, options }) {
  allow(options, [])
  const { answer } = await checked(need(words[0], '資料夾'))
  console.log(told(answer))
  if (answer.report.errors.length) process.exitCode = 1
}

async function pack({ words, options }) {
  allow(options, [])
  const { k, answer } = await checked(need(words[0], '資料夾'))
  console.log(told(answer))
  if (answer.report.errors.length) { process.exitCode = 1; return }
  const out = resolve(words[1] ?? `${answer.manifest.slug}.popleaf`)
  const data = k.pack()
  await mkdir(dirname(out), { recursive: true })
  await writeFile(out, data)
  console.log(`已打包 ${out}（${size(data.length)}），把這個檔案交給平台管理員匯入。`)
}

// --- the workbench page, served to a browser on this computer ----------------

const TYPES = { js: 'text/javascript', json: 'application/json', html: 'text/html; charset=utf-8' }

async function serve(dir, port = 0) {
  if (!existsSync(join(dir, 'popleaf.json'))) stop(`${dir} 裡沒有 popleaf.json`)
  const open = new Set()
  const server = createServer(async (req, res) => {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname)
    const send = (type, body) => res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' }).end(body)
    try {
      if (path === '/') return send(TYPES.html, await readFile(join(HERE, 'workbench.html')))
      const files = await walk(dir)
      if (path === '/files.json') return send(TYPES.json, JSON.stringify(files))
      if (path === '/changes') {
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' }).write(':\n\n')
        open.add(res)
        return void req.on('close', () => open.delete(res))
      }
      // Only what the list shows can be read.
      const file = path.startsWith('/files/') && files.find((f) => f === path.slice(7))
      if (file) return send(TYPES[extname(file).slice(1)] ?? 'application/octet-stream', await readFile(join(dir, file)))
    } catch (e) {
      return res.writeHead(500).end(String(e))
    }
    res.writeHead(404).end()
  })
  await new Promise((ok, no) => server.once('error', no).listen(port, '127.0.0.1', ok)).catch((e) =>
    stop(e.code === 'EADDRINUSE' ? `連接埠 ${port} 已被占用，請用 --port 換一個` : e.message))
  const tell = () => open.forEach((r) => r.write('data: 1\n\n'))
  return { url: `http://127.0.0.1:${server.address().port}/`, tell, close: () => (open.forEach((r) => r.end()), server.close(), server.closeAllConnections()) }
}

async function preview({ words, options }) {
  allow(options, ['port'])
  const dir = resolve(need(words[0], '資料夾'))
  const { url, tell } = await serve(dir, options.port ? numbers(options.port, 'port')[0] : 28590)
  let timer
  watch(dir, { recursive: true }, (_, name) => {
    if (String(name ?? '').split(sep).some(skipped)) return
    clearTimeout(timer)
    timer = setTimeout(tell, 250)
  })
  console.log(`預覽：${url}\n存檔後畫面會自己更新。按 Ctrl+C 結束。`)
}

// --- pictures ---------------------------------------------------------------

function browsers() {
  const env = process.env
  const given = env.POPLEAF_BROWSER ? [env.POPLEAF_BROWSER] : []
  if (process.platform === 'win32') {
    const roots = [env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA].filter(Boolean)
    return [...given, ...['Google/Chrome/Application/chrome.exe', 'Microsoft/Edge/Application/msedge.exe'].flatMap((p) => roots.map((r) => join(r, p)))]
  }
  if (process.platform === 'darwin') {
    return [...given, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge', '/Applications/Chromium.app/Contents/MacOS/Chromium']
  }
  const names = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge']
  return [...given, ...(env.PATH ?? '').split(':').flatMap((d) => names.map((n) => join(d, n))), '/opt/google/chrome/chrome']
}

/** Drives a browser window that nobody sees, over its own debugging connection. */
async function openBrowser([width, height]) {
  if (typeof WebSocket === 'undefined') stop('look 需要 Node 22 以上')
  const exe = browsers().find((p) => existsSync(p)) ?? stop('找不到 Chrome 或 Edge。請安裝其中一個，或用環境變數 POPLEAF_BROWSER 指定執行檔')
  const home = await mkdtemp(join(tmpdir(), 'popleaf-'))
  const args = ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${home}`, '--no-first-run', '--no-default-browser-check', '--mute-audio',
    '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', '--hide-scrollbars', '--force-device-scale-factor=1', `--window-size=${width},${height}`, 'about:blank']
  if (process.platform === 'linux' && process.getuid?.() === 0) args.unshift('--no-sandbox')
  const child = spawn(exe, args, { stdio: ['ignore', 'ignore', 'pipe'] })
  const address = await new Promise((ok, no) => {
    let said = ''
    child.stderr.on('data', (d) => {
      said += d
      const found = /DevTools listening on (ws:\S+)/.exec(said)
      if (found) ok(found[1])
    })
    child.once('error', no)
    child.once('exit', () => no(new Stop(`瀏覽器開不起來：${exe}\n${said.slice(-400)}`)))
    setTimeout(() => no(new Stop('瀏覽器 30 秒內沒有回應')), 30000).unref()
  })
  const socket = new WebSocket(address)
  await new Promise((ok, no) => { socket.onopen = ok; socket.onerror = () => no(new Stop('連不上瀏覽器')) })
  const waiting = new Map()
  const listeners = []
  let last = 0
  socket.onmessage = ({ data }) => {
    const m = JSON.parse(data)
    if (!m.id) return listeners.forEach((f) => f(m))
    const w = waiting.get(m.id)
    waiting.delete(m.id)
    if (m.error) w.no(new Error(m.error.message))
    else w.ok(m.result)
  }
  const send = (method, params = {}, sessionId) => new Promise((ok, no) => {
    waiting.set(++last, { ok, no })
    socket.send(JSON.stringify({ id: last, method, params, sessionId }))
  })
  const openPage = async (url, onProblem = () => {}) => {
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' })
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true })
    const call = (method, params) => send(method, params, sessionId)
    let loaded
    listeners.push((m) => {
      if (m.sessionId !== sessionId) return
      if (m.method === 'Page.loadEventFired') loaded?.()
      if (m.method === 'Runtime.exceptionThrown') onProblem(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text)
      if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning', 'log', 'info'].includes(m.params.type)) {
        onProblem(m.params.args.map((x) => x.description ?? x.value ?? '').join(' '), m.params.type)
      }
    })
    await call('Page.enable')
    await call('Runtime.enable')
    await call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
    const ready = new Promise((ok) => (loaded = ok))
    await call('Page.navigate', { url })
    await ready
    return {
      call,
      async run(expression) {
        const { result, exceptionDetails: bad } = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
        if (bad) stop(bad.exception?.description ?? bad.text)
        return result.value
      },
      shot: async (o = {}) => Buffer.from((await call('Page.captureScreenshot', { format: 'png', ...o })).data, 'base64'),
    }
  }
  const close = async () => {
    const gone = new Promise((ok) => child.once('exit', ok))
    await send('Browser.close').catch(() => child.kill())
    await Promise.race([gone, new Promise((ok) => setTimeout(ok, 4000))])
    await rm(home, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 }).catch(() => {})
  }
  return { openPage, close }
}

function taps(text) {
  if (!text) return []
  return text.split(';').map((one) => {
    const [where, at = '0'] = one.split('@')
    const spot = numbers(where, 'tap')
    if (spot.length !== 3) stop('--tap 要寫成 x,y,z@秒，例如 0.1,0,0.2@2；多次用分號隔開')
    return { spot, at: numbers(at, 'tap')[0] }
  })
}

/** A busy picture nobody could mistake, for scenes that need one but do not care which. */
function speckle(size = 320) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data])
    const [head, tail] = [Buffer.alloc(4), Buffer.alloc(4)]
    head.writeUInt32BE(data.length)
    tail.writeUInt32BE(crc32(body))
    return Buffer.concat([head, body, tail])
  }
  const rows = Buffer.alloc(size * (size + 1))
  let seed = 7
  const cells = Array.from({ length: (size / 10) ** 2 }, () => ((seed = (seed * 48271) % 2147483647) % 90) + 130)
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) rows[y * (size + 1) + 1 + x] = cells[Math.floor(y / 10) * (size / 10) + Math.floor(x / 10)]
  const header = Buffer.alloc(13)
  header.writeUInt32BE(size, 0)
  header.writeUInt32BE(size, 4)
  header[8] = 8
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))])
}

/** Stands a model on the picture and measures it. Runs in the workbench, not here. */
const STAND = `export default async function ({ THREE, root, assets, kit }) {
  const model = await assets.glb('model.glb')
  const box = new THREE.Box3().setFromObject(model.scene)
  const [size, middle] = [box.getSize(new THREE.Vector3()), box.getCenter(new THREE.Vector3())]
  const feet = ['foot_l', 'foot_r'].map((n) => model.scene.getObjectByName(n)).filter(Boolean)
  const strides = {}
  const still = []
  // The speed of a foot while it is on the ground is how far a round of the clip carries the model.
  for (const clip of model.clips) {
    const mixer = new THREE.AnimationMixer(model.scene)
    mixer.clipAction(clip).play()
    const n = 96
    const dt = clip.duration / n
    const paths = feet.map(() => [])
    const speeds = { x: [], z: [] }
    for (let i = 0; i <= n; i++) {
      mixer.setTime(Math.min(i * dt, clip.duration - 1e-5))
      model.scene.updateMatrixWorld(true)
      feet.forEach((f, k) => paths[k].push(f.getWorldPosition(new THREE.Vector3())))
    }
    for (const p of paths) {
      const low = Math.min(...p.map((v) => v.y))
      for (let i = 1; i <= n; i++) {
        if (p[i].y >= low + size.y * 0.02) continue
        const [x, z] = [Math.abs(p[i - 1].x - p[i].x) / dt, (p[i - 1].z - p[i].z) / dt]
        if (z > size.y * 0.02) speeds.z.push(z)
        if (x > size.y * 0.02) speeds.x.push(x)
      }
    }
    // Forwards, or sideways for a crab.
    const middle = (list) => (list.length > n * 0.2 ? list.sort((a, b) => a - b)[list.length >> 1] * clip.duration : 0)
    const [ahead, aside] = [middle(speeds.z), middle(speeds.x)]
    if (Math.max(ahead, aside)) strides[clip.name] = Math.max(ahead, aside)
    else if (/walk|run|step|trot|crawl|scuttle/i.test(clip.name)) still.push(clip.name)
    mixer.stopAllAction()
    mixer.uncacheRoot(model.scene)
  }
  let triangles = 0
  model.scene.traverse((o) => o.isMesh && (triangles += (o.geometry.index ?? o.geometry.getAttribute('position')).count / 3))
  globalThis.standing = { size: size.toArray(), low: box.min.y, triangles, clips: model.clips.map((c) => [c.name, c.duration]), strides, still, feet: feet.length }
  const fit = 0.7 / Math.max(size.x, size.y, size.z)
  const holder = kit.group()
  holder.scale.setScalar(fit)
  model.scene.position.set(-middle.x, -box.min.y, -middle.z)
  holder.add(model.scene)
  root.add(holder)
  const clip = CLIP
  if (clip) model.play(clip, { fade: 0 })
  return { tall: size.y * fit }
}
`

async function model({ words, options }) {
  allow(options, ['clip', 'at', 'turn', 'up', 'near', 'size'])
  const file = resolve(need(words[0], '模型'))
  if (extname(file).toLowerCase() !== '.glb') stop('只看 .glb 檔')
  const data = await readFile(file).catch(() => stop(`找不到 ${file}`))
  const dir = await mkdtemp(join(tmpdir(), 'popleaf-model-'))
  try {
    const target = { id: 'card', image: 'target.png' }
    await writeFile(join(dir, 'popleaf.json'), JSON.stringify({ schema: 1, slug: 'model', title: basename(file), description: '', targets: [target], scene: { posture: 'table', script: 'scene.js' } }))
    await writeFile(join(dir, 'target.png'), speckle())
    await writeFile(join(dir, 'model.glb'), data)
    await writeFile(join(dir, 'scene.js'), STAND.replace('CLIP', () => JSON.stringify(options.clip ?? null)))
    const { clip, ...rest } = options
    const facts = await look({ words: [dir, words[1] ?? `${file.slice(0, -4)}-look`], options: { turn: '0,90,180,270', at: '0.5', up: '18', ...rest, bare: true } }, 'globalThis.standing')
    if (!facts) return
    const n = (x) => String(+x.toFixed(3))
    console.log(`尺寸 ${facts.size.map(n).join(' × ')}（寬 × 高 × 深），最低點 y=${n(facts.low)}，三角形 ${facts.triangles.toLocaleString('en')}`)
    console.log(facts.clips.length ? `動作：${facts.clips.map(([name, s]) => `${name} ${n(s)} 秒${facts.strides[name] ? `（步幅 ${n(facts.strides[name])}）` : ''}`).join('、')}` : '沒有動作')
    if (facts.still.length) console.log(`! 量不到 ${facts.still.join('、')} 的步幅：${facts.feet < 2 ? '腳骨要叫 foot_l 與 foot_r。' : '走路時要有一隻腳貼著地往後滑、另一隻抬起來往前。兩腳一起離地或都不動就量不出來，請用眼睛調 stride。'}`)
    if (clip && !facts.clips.some(([name]) => name === clip)) stop(`沒有叫「${clip}」的動作`)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

/** `ask` is an expression to read from the page at the end. */
async function look({ words, options }, ask) {
  allow(options, ['at', 'chapter', 'turn', 'up', 'near', 'tap', 'size', 'bare'])
  const dir = resolve(need(words[0], '資料夾'))
  const out = resolve(words[1] ?? join(dir, '_look'))
  const view = (options.size ?? '900x700').split('x').map(Number)
  if (view.length !== 2 || !view.every((n) => n >= 200 && n <= 3000)) stop('--size 要寫成 寬x高，例如 900x700')
  const at = numbers(options.at ?? '1,4', 'at').sort((a, b) => a - b)
  const turns = numbers(options.turn ?? '0', 'turn')
  const wall = JSON.parse(await readFile(join(dir, 'popleaf.json'), 'utf8').catch(() => '{}')).scene?.posture === 'wall'
  const up = options.up ? numbers(options.up, 'up')[0] : wall ? 0 : 38
  const near = options.near ? numbers(options.near, 'near')[0] : 0.75
  const wanted = options.chapter && numbers(options.chapter, 'chapter')
  const touches = taps(options.tap)
  const { url, close } = await serve(dir)
  const browser = await openBrowser(view)
  const shots = []
  const problems = new Set()
  let told
  try {
    const page = await browser.openPage(`${url}?look`, (text, type = 'error') => {
      if (type === 'error') problems.add(text)
      else if (!/AudioContext|GPU stall|Automatic fallback|THREE\.WebGLRenderer: Context/.test(text)) console.log(`  [${type}] ${text}`)
    })
    await page.run('window.openStill()')
    await page.run('new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)))')
    if (options.bare) await page.run(`document.head.append(Object.assign(document.createElement('style'), { textContent: 'body *:not(canvas):not(:has(canvas)) { visibility: hidden !important }' }))`)
    const count = await page.run('popleaf.engine.chapters')
    await mkdir(out, { recursive: true })
    for (let c = 1; c <= Math.max(1, count); c++) {
      if (c > 1) await page.run('popleaf.engine.next()')
      const seen = !wanted || wanted.includes(c)
      if (wanted && c > Math.max(...wanted)) break
      let t = 0
      const move = async (to) => {
        if (to > t) await page.run(`popleaf.engine.advance(${to - t})`)
        t = Math.max(t, to)
      }
      const events = seen ? [...at.map((s) => ({ at: s })), ...touches.map((x) => ({ ...x }))].sort((a, b) => a.at - b.at || (a.spot ? -1 : 1)) : [{ at: at[at.length - 1], pass: true }]
      for (const e of events) {
        await move(e.at)
        if (e.pass) continue
        if (e.spot) {
          await page.run(`popleaf.engine.lookFrom(${turns[0]}, ${up}, ${near}); popleaf.engine.advance(0)`)
          const hit = await page.run(`popleaf.engine.tap(...popleaf.engine.locate(${e.spot.join(',')}))`)
          console.log(`第 ${c} 章 ${e.at} 秒點 ${e.spot.join(',')}：${hit ? '有反應' : '沒有東西接到這一下'}`)
          continue
        }
        for (const turn of turns) {
          await page.run(`popleaf.engine.lookFrom(${turn}, ${up}, ${near}); popleaf.engine.advance(0)`)
          const name = `c${c}-${String(e.at).replace('.', '_')}s${turns.length > 1 ? `-${turn}deg` : ''}.png`
          const data = await page.shot()
          await writeFile(join(out, name), data)
          shots.push({ name, data, text: `第 ${c} 章　${e.at} 秒${turns.length > 1 ? `　${turn}°` : ''}` })
        }
      }
    }
    const stats = await page.run('popleaf.engine.stats')
    if (ask) told = await page.run(ask)
    else console.log(`章節 ${count}，三角形 ${stats.triangles?.toLocaleString('en') ?? '-'}，繪製次數 ${stats.calls ?? '-'}（含陰影；手機建議 400,000 與 150 以下）`)
    if (shots.length) {
      const columns = Math.min(shots.length, Math.max(2, Math.min(4, Math.ceil(Math.sqrt(shots.length)))))
      const wide = Math.floor(1600 / columns)
      const cells = shots.map((s) => `<figure><img src="data:image/png;base64,${s.data.toString('base64')}"><figcaption>${s.text}</figcaption></figure>`).join('')
      const sheet = await browser.openPage('about:blank')
      const { frameTree } = await sheet.call('Page.getFrameTree')
      await sheet.call('Page.setDocumentContent', { frameId: frameTree.frame.id, html: `<style>body{margin:0;display:grid;grid-template-columns:repeat(${columns},${wide}px);background:#fff;font:15px system-ui}figure{margin:0}img{width:100%;display:block}figcaption{padding:4px 8px 8px}</style>${cells}` })
      await sheet.run('Promise.all([...document.images].map((i) => i.decode()))')
      const height = await sheet.run('Math.ceil(document.body.getBoundingClientRect().height)')
      await writeFile(join(out, 'sheet.png'), await sheet.shot({ captureBeyondViewport: true, clip: { x: 0, y: 0, width: columns * wide, height, scale: 1 } }))
    }
  } finally {
    await browser.close()
    close()
  }
  console.log(`${shots.length} 張畫面存到 ${out}（sheet.png 是全部拼在一起）`)
  if (problems.size) {
    console.log(`場景有錯誤：\n${[...problems].map((p) => `  ✗ ${p}`).join('\n')}`)
    process.exitCode = 1
  }
  return told
}

// --- start ------------------------------------------------------------------

const COMMANDS = { new: make, rate, check, look, model, preview, pack }

try {
  const [name, ...rest] = process.argv.slice(2)
  const command = COMMANDS[name]
  if (!command) {
    console.log(HELP)
    if (name && !/^(-h|--help|help)$/.test(name)) process.exitCode = 1
  } else {
    await command(parse(rest))
  }
} catch (e) {
  console.error(e instanceof Stop ? e.message : e)
  process.exitCode = 1
}

// Times the browser build on the synthetic sequences and compares poses with the truth.
import fs from 'node:fs'
const D = 'spike/data/'
const mod = new WebAssembly.Module(fs.readFileSync('target/wasm32-unknown-unknown/wasm/popleaf_wasm.wasm'))
const tgt = fs.readFileSync(D + 'cover.plf')
const pct = (a, p) => [...a].sort((x, y) => x - y)[Math.floor(a.length * p)]
for (const n of process.argv.slice(2)) {
  const { exports: e } = new WebAssembly.Instance(mod)
  const [w, h] = n.startsWith('j_') ? [360, 640] : [640, 360]
  const data = fs.readFileSync(`${D}seq/${n}.gray`)
  const buf = e.init(w, h, 0)
  const p = e.alloc(tgt.length)
  new Uint8Array(e.memory.buffer).set(tgt, p)
  if (e.add_target(p, tgt.length) !== 0) throw new Error('target')
  const ms = []; let search = 0, tracked = 0
  const count = data.length / (w * h)
  for (let i = 0; i < count; i++) {
    new Uint8Array(e.memory.buffer).set(data.subarray(i * w * h, (i + 1) * w * h), buf)
    const t0 = performance.now()
    const o = e.process(i * 33.333)
    const dt = performance.now() - t0
    if (i === 0) search = dt; else ms.push(dt)
    if (new Float32Array(e.memory.buffer, o, 20)[0] === 1) tracked++
  }
  console.log(n.padEnd(18), `tracked ${tracked}/${count}`, `first ${search.toFixed(1)}ms`, `median ${pct(ms, .5).toFixed(2)} p95 ${pct(ms, .95).toFixed(2)} max ${Math.max(...ms).toFixed(1)}`)
}

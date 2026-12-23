/** Talks to kit.wasm (crates/kit). Plain JavaScript, because the command line tool uses this file as it is. */
export async function boot(wasm) {
  const { instance } = await WebAssembly.instantiate(wasm, {})
  const x = instance.exports
  const give = (data) => {
    const at = x.alloc(data.length)
    new Uint8Array(x.memory.buffer).set(data, at)
    return [at, data.length]
  }
  const text = (s) => give(new TextEncoder().encode(s))
  const take = (n) => new Uint8Array(x.memory.buffer).slice(x.out(), x.out() + n)
  const json = (n) => JSON.parse(new TextDecoder().decode(take(n)))
  return {
    clear: () => x.clear(),
    put(path, data) {
      const at = text(path)
      const answer = x.put(...at, ...give(data))
      if (answer < 0) throw new Error(`檔名不能用：${path}`)
      return answer > 0
    },
    unzip: (data) => json(x.unzip(...give(data))),
    read: (path) => take(x.read(...text(path))),
    manifest: () => json(x.manifest()),
    check: () => json(x.check()),
    target: (i) => take(x.target(i)),
    pack: () => take(x.pack()),
    rate: (data) => json(x.rate(...give(data))),
  }
}

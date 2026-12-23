/** Runs the checks beside the page, so that it stays responsive while pictures are being rated. */
import wasmUrl from './kit.wasm?url'
import { boot, type Kernel } from './kernel.js'

type Ask = { id: number; name: keyof Kernel; args: unknown[] }

const ctx = self as unknown as DedicatedWorkerGlobalScope
const kernel = fetch(wasmUrl).then((r) => r.arrayBuffer()).then(boot)

ctx.onmessage = async ({ data }: MessageEvent<Ask>) => {
  try {
    const call = (await kernel)[data.name] as (...args: unknown[]) => unknown
    ctx.postMessage({ id: data.id, value: call(...data.args) })
  } catch (e) {
    ctx.postMessage({ id: data.id, error: e instanceof Error ? e.message : String(e) })
  }
}

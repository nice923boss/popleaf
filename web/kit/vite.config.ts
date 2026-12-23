import { defineConfig, type Plugin } from 'vite'

/** One HTML file that works from a double click: no server, no files next to it. */
const inlineTracker: Plugin = {
  name: 'inline-tracker',
  enforce: 'pre',
  transform(code, id) {
    if (!id.endsWith('/track/tracker.ts')) return
    const swapped = code.replace(/new Worker\(new URL\([^)]*\),\s*\{[^}]*\}\)/, 'new InlineWorker()')
    if (swapped === code) throw new Error('tracker.ts no longer starts its worker the way this plugin expects')
    return { code: `import InlineWorker from './worker.ts?worker&inline'\n${swapped}`, map: null }
  },
}

const single: Plugin = {
  name: 'single-file',
  enforce: 'post',
  generateBundle(_, bundle) {
    const page = Object.values(bundle).find((f) => f.fileName.endsWith('.html'))
    if (page?.type !== 'asset') return
    let html = String(page.source)
    const swap = (find: RegExp, by: string) => {
      if (!find.test(html)) throw new Error(`not in the page: ${find}`)
      html = html.replace(find, () => by)
    }
    for (const [name, f] of Object.entries(bundle)) {
      if (f === page) continue
      const at = f.fileName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      if (f.type === 'chunk') {
        const code = f.code.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--')
        swap(new RegExp(`<script[^>]*src="[^"]*${at}"[^>]*></script>`), '')
        html = html.replace('</body>', () => `<script type="module">${code}</script>\n</body>`)
      } else if (f.fileName.endsWith('.css')) {
        swap(new RegExp(`<link[^>]*href="[^"]*${at}"[^>]*>`), `<style>${f.source}</style>`)
      } else {
        throw new Error(`${f.fileName} would stay outside of the page`)
      }
      delete bundle[name]
    }
    page.source = html
  },
}

export default defineConfig({
  base: './',
  plugins: [inlineTracker, single],
  build: {
    target: ['es2022', 'safari16.4', 'chrome107'],
    assetsInlineLimit: 1 << 27,
    chunkSizeWarningLimit: 20_000,
    cssCodeSplit: false,
    modulePreload: false,
    rolldownOptions: { output: { codeSplitting: false } },
  },
  // A page opened from disk may start plain workers only.
  worker: { format: 'iife' },
})

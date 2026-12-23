import { defineConfig } from 'vite'

/** Cloudflare keeps files at its edge by extension and .wasm is not on its list, while .bin is. */
const assetFileNames = (a: { names: string[] }) => `assets/[name]-[hash]${a.names.some((n) => n.endsWith('.wasm')) ? '.bin' : '[extname]'}`

const server = 'http://127.0.0.1:28560'

export default defineConfig({
  build: { target: ['es2022', 'safari16.4', 'chrome107'], assetsInlineLimit: 2048, chunkSizeWarningLimit: 900, rolldownOptions: { output: { assetFileNames } } },
  worker: { format: 'es', rolldownOptions: { output: { assetFileNames } } },
  server: { port: 28570, strictPort: true, proxy: { '/api': server, '/f': server, '/d': server, '/qr.svg': server } },
})

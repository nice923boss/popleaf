import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const server = 'http://127.0.0.1:28561'

export default defineConfig({
  plugins: [react()],
  build: { target: 'es2022', assetsInlineLimit: 2048 },
  // The studio only accepts requests that come from its own address.
  server: { port: 28571, strictPort: true, proxy: { '/api': { target: server, headers: { origin: server } } } },
})

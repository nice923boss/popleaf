// Builds the tracking engine and the package checks and puts them where Vite picks them up.
import { execFileSync } from 'node:child_process'
import { copyFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const args = ['build', '-p', 'popleaf-wasm', '-p', 'popleaf-kit', '--profile', 'wasm', '--target', 'wasm32-unknown-unknown']
execFileSync('cargo', args, { cwd: root, stdio: 'inherit' })
const built = join(root, 'target/wasm32-unknown-unknown/wasm')
copyFileSync(join(built, 'popleaf_wasm.wasm'), join(root, 'web/scan/src/track/popleaf.wasm'))
copyFileSync(join(built, 'popleaf_kit.wasm'), join(root, 'web/kit/src/kit.wasm'))

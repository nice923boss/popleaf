// Regenerates the TypeScript types of the API from the Rust structs.
import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
if (!process.argv.includes('--tidy')) {
  execFileSync('cargo', ['test', '-p', 'popleaf-tracker', '-p', 'popleaf-package', '-p', 'popleaf-server', '--lib', 'export_bindings'], { cwd: root, stdio: 'inherit' })
}
const dir = join(root, 'web/shared/types')
for (const name of readdirSync(dir)) {
  const file = join(dir, name)
  // ts-rs also imports a file from itself when an import extension is set.
  const lines = readFileSync(file, 'utf8').split('\n').filter((l) => !(l.startsWith('import ') && l.includes(`"./${name}"`)))
  writeFileSync(file, lines.join('\n'))
}

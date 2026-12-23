// Puts together what other people need to make works: a prompt, a skill and the workbench.
// Run after `vite build` in web/kit. Output goes to web/kit/dist, which the server embeds.
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { crc32, deflateRawSync } from 'node:zlib'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const at = (...p) => join(ROOT, ...p)
const text = (...p) => readFileSync(at(...p), 'utf8').replaceAll('\r\n', '\n')
const dist = (name) => at('web/kit/dist', name)

if (existsSync(dist('index.html'))) renameSync(dist('index.html'), dist('popleaf-workbench.html'))

// --- prompt -------------------------------------------------------------------

const CHAPTERS = ['format', 'picture', 'scene', 'kit', 'models', 'quality']
const inline = (md) => md
  .replace(/^(#+) /gm, '#$1 ') // one level down, below the prompt's own title
  .replace(/\[([^\]]+)\]\([\w/.-]+\.md\)/g, '「$1」')
  .replace(/^1\. \*\*鍛造管線\*\*.*\n/m, '1. **鍛造管線**：另一份 SKILL 才有，這裡略過。\n')
// Inside code blocks a leading "#" is a comment, not a heading.
const demote = (md) => md.split(/(```[\s\S]*?```)/).map((part, i) => (i % 2 ? part : inline(part))).join('')
const example = `## 完整範例 scene.js\n\n可以直接執行的作品，改成你的故事。\n\n\`\`\`js\n${text('kit/template/scene.js').trim()}\n\`\`\``
const prompt = [text('kit/guide/prompt.md'), ...CHAPTERS.map((c) => demote(text(`kit/guide/references/${c}.md`))), example].map((s) => s.trim()).join('\n\n---\n\n') + '\n'
writeFileSync(dist('popleaf-prompt.txt'), '\ufeff' + prompt) // Notepad and older editors need the mark to pick UTF-8

// --- skill --------------------------------------------------------------------

const files = {
  'SKILL.md': text('kit/guide/SKILL.md'),
  'templates/scene.js': text('kit/template/scene.js'),
  'templates/scene-wall.js': text('kit/template/scene-wall.js'),
  'tools/package.json': '{ "type": "module" }\n',
  'tools/popleaf.mjs': text('kit/tools/popleaf.mjs'),
  'tools/kernel.js': text('web/kit/src/kernel.js'),
  'tools/kit.wasm': readFileSync(at('web/kit/src/kit.wasm')),
  'tools/workbench.html': readFileSync(dist('popleaf-workbench.html')),
  'forge/example/frog.py': text('tools/forge/example/frog.py'),
  ...Object.fromEntries(readdirSync(at('kit/guide/references')).map((f) => [`references/${f}`, text('kit/guide/references', f)])),
  ...Object.fromEntries(['make', 'forge', 'sdf', 'paint', 'rig', 'glb'].map((f) => [`forge/${f}.py`, text(`tools/forge/${f}.py`)])),
}

function zip(entries) {
  const locals = []
  const central = []
  let offset = 0
  for (const [path, content] of Object.entries(entries)) {
    const name = Buffer.from(path)
    const data = Buffer.from(content)
    const packed = deflateRawSync(data, { level: 9 })
    const head = Buffer.alloc(26)
    head.writeUInt16LE(20, 0)
    head.writeUInt16LE(0x800, 2) // names are UTF-8
    head.writeUInt16LE(8, 4)
    head.writeUInt16LE(0x5c21, 8) // a fixed date (2026-01-01), so the same input gives the same file
    head.writeUInt32LE(crc32(data), 10)
    head.writeUInt32LE(packed.length, 14)
    head.writeUInt32LE(data.length, 18)
    head.writeUInt16LE(name.length, 22)
    locals.push(Buffer.from('PK\x03\x04'), head, name, packed)
    const tail = Buffer.alloc(14)
    tail.writeUInt32LE(offset, 10)
    central.push(Buffer.from('PK\x01\x02\x14\x00'), head, tail, name)
    offset += 30 + name.length + packed.length
  }
  const index = Buffer.concat(central)
  const end = Buffer.alloc(18)
  const count = Object.keys(entries).length
  end.writeUInt16LE(count, 4)
  end.writeUInt16LE(count, 6)
  end.writeUInt32LE(index.length, 8)
  end.writeUInt32LE(offset, 12)
  return Buffer.concat([...locals, index, Buffer.from('PK\x05\x06'), end])
}

const skill = zip(Object.fromEntries(Object.entries(files).map(([p, c]) => [`popleaf-maker/${p}`, c])))
writeFileSync(dist('popleaf-skill.zip'), skill)

// The same skill, unpacked for Claude Code working in this folder.
const here = at('.claude/skills/popleaf-maker')
rmSync(here, { recursive: true, force: true })
for (const [path, content] of Object.entries(files)) {
  mkdirSync(dirname(join(here, path)), { recursive: true })
  writeFileSync(join(here, path), content)
}

console.log(`prompt ${prompt.length} chars, skill ${(skill.length / 1e6).toFixed(1)} MB (${Object.keys(files).length} files)`)

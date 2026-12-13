import path from 'node:path'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const OUT_FILE = path.join(ROOT, 'resources', 'mcp', 'server.mjs')

fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true })

await build({
  entryPoints: [path.join(ROOT, 'mcp', 'server.ts')],
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'esm',
  outfile: OUT_FILE,
  banner: {
    js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);",
  },
  logLevel: 'info',
})

console.log(`[mcp] Bundle gerado em ${OUT_FILE}`)

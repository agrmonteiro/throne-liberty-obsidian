#!/usr/bin/env node
/**
 * Publica atualizações de dados (Núcleos de Habilidade, Catálogo e 36 Presets BiS)
 * via OTA diretamente no repositório público `agrmonteiro/tier2-command-lab-releases`
 * em `data/manifest.json` e `data/hot-data-bundle.json` — SEM precisar rebuildar o .exe!
 *
 * Uso:
 *   npm run publish-data -- "Calibracao Garras Sanguinarias + Explorar Fraqueza"
 *   npm run publish-data -- --dry-run
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const REPO = 'agrmonteiro/tier2-command-lab-releases'

const args = process.argv.slice(2)
const dryRun = args.includes('--dry-run')
const note = args.filter((a) => !a.startsWith('--')).join(' ').trim() || 'Atualização de dados de Núcleos e Presets BiS'

const now = new Date()
const pad = (n) => String(n).padStart(2, '0')
const version = `${now.getUTCFullYear()}.${pad(now.getUTCMonth() + 1)}.${pad(now.getUTCDate())}-${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}`

async function exportBundle() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tier2-hotdata-'))
  const entry = path.join(tmpDir, 'export.ts')
  const outfile = path.join(tmpDir, 'export.mjs')

  fs.writeFileSync(
    entry,
    `export { SKILL_CORE_EFFECTS } from '${path.join(ROOT, 'src/engine/skillCoreEffects.ts').replace(/\\/g, '/')}'\n` +
    `export { SKILL_CORES_CATALOG } from '${path.join(ROOT, 'src/engine/skillCoresCatalog.ts').replace(/\\/g, '/')}'\n` +
    `export { BIS_PRESETS } from '${path.join(ROOT, 'src/engine/arsenalOptimizer.ts').replace(/\\/g, '/')}'\n` +
    `export { COMMUNITY_BUILDS } from '${path.join(ROOT, 'src/engine/hotData.ts').replace(/\\/g, '/')}'\n`,
    'utf-8',
  )

  await build({
    entryPoints: [entry],
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile,
    logLevel: 'silent',
  })

  const mod = await import(pathToFileURL(outfile).href)
  const bundle = {
    version,
    updatedAt: now.toISOString(),
    note,
    skillCoreEffects: mod.SKILL_CORE_EFFECTS,
    skillCoresCatalog: mod.SKILL_CORES_CATALOG,
    bisPresets: mod.BIS_PRESETS,
    communityBuilds: mod.COMMUNITY_BUILDS,
  }
  const manifest = {
    version,
    updatedAt: now.toISOString(),
    note,
    counts: {
      skillCoreEffects: Object.keys(mod.SKILL_CORE_EFFECTS).length,
      skillCoresCatalog: mod.SKILL_CORES_CATALOG.length,
      bisPresets: mod.BIS_PRESETS.length,
      communityBuilds: mod.COMMUNITY_BUILDS.length,
    },
  }

  fs.rmSync(tmpDir, { recursive: true, force: true })
  return { manifest, bundle }
}

function ghPutFile(repoPath, contentStr, commitMsg) {
  let sha = ''
  try {
    const existing = execFileSync(
      'gh',
      ['api', `repos/${REPO}/contents/${repoPath}`, '--jq', '.sha'],
      { encoding: 'utf-8', stdio: ['ignore', 'pipe', 'ignore'] },
    ).trim()
    if (existing && !existing.includes('Not Found')) sha = existing
  } catch { /* arquivo ainda não existe */ }

  const payload = {
    message: commitMsg,
    content: Buffer.from(contentStr, 'utf-8').toString('base64'),
    ...(sha ? { sha } : {}),
  }

  const tmpPayload = path.join(os.tmpdir(), `gh-put-${Date.now()}.json`)
  fs.writeFileSync(tmpPayload, JSON.stringify(payload), 'utf-8')
  try {
    execFileSync(
      'gh',
      ['api', '--method', 'PUT', `repos/${REPO}/contents/${repoPath}`, '--input', tmpPayload],
      { stdio: 'pipe' },
    )
  } finally {
    fs.rmSync(tmpPayload, { force: true })
  }
}

const { manifest, bundle } = await exportBundle()
const bundleJson = JSON.stringify(bundle)
const manifestJson = JSON.stringify(manifest, null, 2)

console.log(`[hot-data] Versão: ${version}`)
console.log(`[hot-data] Contagens: ${manifest.counts.skillCoreEffects} efeitos · ${manifest.counts.skillCoresCatalog} núcleos · ${manifest.counts.bisPresets} presets BiS · ${manifest.counts.communityBuilds} builds comunidade`)
console.log(`[hot-data] Tamanho do bundle: ${(Buffer.byteLength(bundleJson) / 1024).toFixed(1)} KB`)

if (dryRun) {
  console.log('[hot-data] --dry-run ativo: nenhum arquivo enviado ao GitHub.')
  process.exit(0)
}

console.log(`[hot-data] Publicando em ${REPO}/data/...`)
ghPutFile('data/hot-data-bundle.json', bundleJson, `data(${version}): ${note}`)
ghPutFile('data/manifest.json', manifestJson, `data(${version}): update manifest`)
console.log(`✅ Hot-Data OTA publicado! Todos os clientes receberão em segundos (v${version}).`)

import fs from 'node:fs'
import path from 'node:path'

const HOT_DATA_BASE_URL = 'https://raw.githubusercontent.com/agrmonteiro/tier2-command-lab-releases/main/data'
const CACHE_FILENAME = 'hot-data-cache.json'

export interface HotDataManifest {
  version: string
  updatedAt?: string
  note?: string
}

export interface HotDataSyncResult {
  ok: boolean
  updated: boolean
  version: string | null
  note?: string
  bundle: Record<string, unknown> | null
  error?: string
}

export function getHotDataCachePath(dataDir: string): string {
  return path.join(dataDir, CACHE_FILENAME)
}

export function readCachedHotData(dataDir: string): Record<string, unknown> | null {
  try {
    const filePath = getHotDataCachePath(dataDir)
    if (!fs.existsSync(filePath)) return null
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as Record<string, unknown>
    return raw && typeof raw.version === 'string' ? raw : null
  } catch {
    return null
  }
}

export async function syncHotDataFromRemote(dataDir: string): Promise<HotDataSyncResult> {
  const cached = readCachedHotData(dataDir)
  const cachedVersion = typeof cached?.version === 'string' ? cached.version : null

  try {
    const manifestResp = await fetch(`${HOT_DATA_BASE_URL}/manifest.json?t=${Date.now()}`, {
      signal: AbortSignal.timeout(4500),
      headers: { 'Cache-Control': 'no-cache' },
    })
    if (!manifestResp.ok) {
      return { ok: false, updated: false, version: cachedVersion, bundle: cached, error: `HTTP ${manifestResp.status}` }
    }
    const manifest = (await manifestResp.json()) as HotDataManifest
    if (!manifest?.version) {
      return { ok: false, updated: false, version: cachedVersion, bundle: cached, error: 'Manifest inválido' }
    }

    if (cachedVersion === manifest.version && cached) {
      return { ok: true, updated: false, version: cachedVersion, note: manifest.note, bundle: cached }
    }

    const bundleResp = await fetch(`${HOT_DATA_BASE_URL}/hot-data-bundle.json?v=${encodeURIComponent(manifest.version)}`, {
      signal: AbortSignal.timeout(8000),
      headers: { 'Cache-Control': 'no-cache' },
    })
    if (!bundleResp.ok) {
      return { ok: false, updated: false, version: cachedVersion, bundle: cached, error: `Bundle HTTP ${bundleResp.status}` }
    }
    const bundle = (await bundleResp.json()) as Record<string, unknown>
    if (!bundle || typeof bundle.version !== 'string') {
      return { ok: false, updated: false, version: cachedVersion, bundle: cached, error: 'Bundle inválido' }
    }

    fs.mkdirSync(dataDir, { recursive: true })
    const targetPath = getHotDataCachePath(dataDir)
    const tmpPath = `${targetPath}.tmp`
    fs.writeFileSync(tmpPath, JSON.stringify(bundle), 'utf-8')
    fs.renameSync(tmpPath, targetPath)

    return {
      ok: true,
      updated: true,
      version: bundle.version,
      note: typeof bundle.note === 'string' ? bundle.note : manifest.note,
      bundle,
    }
  } catch (err: unknown) {
    return {
      ok: false,
      updated: false,
      version: cachedVersion,
      bundle: cached,
      error: err instanceof Error ? err.message : String(err),
    }
  }
}

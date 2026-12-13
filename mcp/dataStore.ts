import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import type { Build, CharacterProfile } from '../src/engine/types'

export function resolveDataDir(): string {
  if (process.env.TIER2_DATA_DIR && fs.existsSync(process.env.TIER2_DATA_DIR)) {
    return process.env.TIER2_DATA_DIR
  }
  const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming')
  const candidates = [
    path.join(appData, 'tier2-command-lab', 'data'),
    path.join(appData, 'Tier2 Command Lab', 'data'),
    path.join(appData, 'throne-liberty', 'data'),
  ]
  for (const dir of candidates) {
    if (fs.existsSync(dir)) return dir
  }
  return candidates[0]
}

export function readJsonFile<T = unknown>(filename: string, fallback: T): T {
  const full = path.join(resolveDataDir(), filename)
  try {
    if (!fs.existsSync(full)) return fallback
    return JSON.parse(fs.readFileSync(full, 'utf-8')) as T
  } catch {
    return fallback
  }
}

export function writeJsonFile(filename: string, data: unknown): void {
  const dir = resolveDataDir()
  fs.mkdirSync(dir, { recursive: true })
  const full = path.join(dir, filename)
  const tmp = `${full}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf-8')
  fs.renameSync(tmp, full)
}

export interface StoredCharactersState {
  characters: Record<string, CharacterProfile>
  activeCharacterId: string | null
}

export function loadCharactersState(): StoredCharactersState {
  const raw = readJsonFile<any>('characters.json', null)
  if (!raw) return { characters: {}, activeCharacterId: null }
  if (raw.characters && typeof raw.characters === 'object') {
    const chars = raw.characters as Record<string, CharacterProfile>
    const active = raw.activeCharacterId && chars[raw.activeCharacterId]
      ? raw.activeCharacterId
      : Object.keys(chars)[0] ?? null
    return { characters: chars, activeCharacterId: active }
  }
  // Formato legado: mapa direto id -> CharacterProfile
  if (typeof raw === 'object' && !Array.isArray(raw)) {
    const chars = raw as Record<string, CharacterProfile>
    return { characters: chars, activeCharacterId: Object.keys(chars)[0] ?? null }
  }
  return { characters: {}, activeCharacterId: null }
}

export function resolveCharacter(characterIdOrName?: string): CharacterProfile | null {
  const { characters, activeCharacterId } = loadCharactersState()
  const list = Object.values(characters)
  if (!list.length) return null
  if (!characterIdOrName) {
    return (activeCharacterId && characters[activeCharacterId]) || list[0]
  }
  if (characters[characterIdOrName]) return characters[characterIdOrName]
  const q = characterIdOrName.toLowerCase().trim()
  return list.find(c => c.name.toLowerCase() === q)
    ?? list.find(c => c.name.toLowerCase().includes(q))
    ?? null
}

export interface StoredBuildsState {
  builds: Record<string, Build>
  activeBuildId: string | null
}

export function loadBuildsState(): StoredBuildsState {
  const raw = readJsonFile<any>('builds.json', null)
  if (!raw) return { builds: {}, activeBuildId: null }
  if (raw.builds && typeof raw.builds === 'object' && !Array.isArray(raw.builds)) {
    const map = raw.builds as Record<string, Build>
    const active = raw.activeBuildId && map[raw.activeBuildId]
      ? raw.activeBuildId
      : Object.keys(map)[0] ?? null
    return { builds: map, activeBuildId: active }
  }
  if (Array.isArray(raw)) {
    const map: Record<string, Build> = {}
    for (const b of raw) {
      if (b && typeof b.id === 'string') map[b.id] = b as Build
    }
    return { builds: map, activeBuildId: Object.keys(map)[0] ?? null }
  }
  if (typeof raw === 'object') {
    const map = raw as Record<string, Build>
    return { builds: map, activeBuildId: Object.keys(map)[0] ?? null }
  }
  return { builds: {}, activeBuildId: null }
}

export function saveBuildsState(state: StoredBuildsState): void {
  const raw = readJsonFile<any>('builds.json', null)
  if (raw && typeof raw === 'object' && !Array.isArray(raw) && raw.builds) {
    writeJsonFile('builds.json', { ...raw, builds: state.builds, activeBuildId: state.activeBuildId })
  } else {
    writeJsonFile('builds.json', { builds: state.builds, activeBuildId: state.activeBuildId })
  }
}

export function resolveBuild(buildIdOrName?: string): Build | null {
  const { builds, activeBuildId } = loadBuildsState()
  const list = Object.values(builds)
  if (!list.length) return null
  if (!buildIdOrName) {
    return (activeBuildId && builds[activeBuildId]) || list[0]
  }
  if (builds[buildIdOrName]) return builds[buildIdOrName]
  const q = buildIdOrName.toLowerCase().trim()
  return list.find(b => b.name.toLowerCase() === q)
    ?? list.find(b => b.name.toLowerCase().includes(q))
    ?? null
}

/**
 * Hot-Data OTA registry applier.
 * Permite atualizar núcleos de habilidade, catálogo de núcleos e presets BiS
 * em tempo real (sem recompilar o .exe) tanto na UI quanto no servidor MCP.
 */
import { SKILL_CORE_EFFECTS, type SkillCoreEffectDef } from './skillCoreEffects'
import { SKILL_CORES_CATALOG, SKILL_CORE_BY_ID, type SkillCoreEntry } from './skillCoresCatalog'
import { BIS_PRESETS, type BisPreset } from './arsenalOptimizer'
import rawCommunityBuilds from '../data/communityBuilds.json'
import type { BuildSkillCores } from './types'

export interface CommunitySharedBuild {
  id: string
  title: string
  author: string
  guild?: string
  weaponMain: string
  weaponOff: string
  mode: 'pve' | 'pvp'
  patch?: string
  summary: string
  skillCores: BuildSkillCores
  activeSkillIds: string[]
  passiveSkillIds: string[]
  selectedSpecIds: string[]
  createdAt: string
  verified?: boolean
}

export const COMMUNITY_BUILDS: CommunitySharedBuild[] = Array.isArray(rawCommunityBuilds)
  ? (rawCommunityBuilds as CommunitySharedBuild[]).map((b) => ({ ...b }))
  : []

export interface HotDataBundle {
  version: string
  updatedAt?: string
  note?: string
  skillCoreEffects?: Record<string, SkillCoreEffectDef>
  skillCoresCatalog?: SkillCoreEntry[]
  bisPresets?: BisPreset[]
  communityBuilds?: CommunitySharedBuild[]
}

export interface HotDataApplySummary {
  version: string
  updatedEffects: number
  updatedCores: number
  updatedPresets: number
  updatedCommunityBuilds: number
}

let activeHotDataVersion: string | null = null

export function getActiveHotDataVersion(): string | null {
  return activeHotDataVersion
}

export function applyHotDataBundle(bundle: HotDataBundle | null | undefined): HotDataApplySummary | null {
  if (!bundle || typeof bundle !== 'object' || !bundle.version) return null

  let updatedEffects = 0
  if (bundle.skillCoreEffects && typeof bundle.skillCoreEffects === 'object') {
    for (const [id, def] of Object.entries(bundle.skillCoreEffects)) {
      if (!id || !def || typeof def !== 'object') continue
      SKILL_CORE_EFFECTS[id] = { ...def, id }
      updatedEffects += 1
    }
  }

  let updatedCores = 0
  if (Array.isArray(bundle.skillCoresCatalog)) {
    for (const entry of bundle.skillCoresCatalog) {
      if (!entry?.id || !entry.namePt) continue
      const existingIdx = SKILL_CORES_CATALOG.findIndex((c) => c.id === entry.id)
      if (existingIdx >= 0) {
        SKILL_CORES_CATALOG[existingIdx] = entry
      } else {
        SKILL_CORES_CATALOG.push(entry)
      }
      SKILL_CORE_BY_ID.set(entry.id, entry)
      updatedCores += 1
    }
  }

  let updatedPresets = 0
  if (Array.isArray(bundle.bisPresets)) {
    for (const preset of bundle.bisPresets) {
      if (!preset?.id || !preset.name) continue
      const existingIdx = BIS_PRESETS.findIndex((p) => p.id === preset.id)
      if (existingIdx >= 0) {
        BIS_PRESETS[existingIdx] = preset
      } else {
        BIS_PRESETS.push(preset)
      }
      updatedPresets += 1
    }
  }

  let updatedCommunityBuilds = 0
  if (Array.isArray(bundle.communityBuilds)) {
    for (const cb of bundle.communityBuilds) {
      if (!cb?.id || !cb.title || !cb.weaponMain) continue
      const existingIdx = COMMUNITY_BUILDS.findIndex((x) => x.id === cb.id)
      if (existingIdx >= 0) {
        COMMUNITY_BUILDS[existingIdx] = cb
      } else {
        COMMUNITY_BUILDS.push(cb)
      }
      updatedCommunityBuilds += 1
    }
  }

  activeHotDataVersion = bundle.version
  return {
    version: bundle.version,
    updatedEffects,
    updatedCores,
    updatedPresets,
    updatedCommunityBuilds,
  }
}

import { create } from 'zustand'
import type { BuildMap, CharacterArtifactPreset, CharacterBaseLayer, CharacterCombatProfile, CharacterMap, CharacterMasteryPreset, CharacterProfile, CharacterRunePreset, CharacterSkillCoreSet, OwnedEquipmentMeta } from '../engine/types'
import { EQUIPMENT_BY_UID } from '../engine/equipmentCatalog'

const FILE = 'characters.json'

function newCharId(): string {
  return `char_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
}

async function readCharacters(): Promise<CharacterMap> {
  try {
    const data = await window.dataAPI.read(FILE)
    return (data as CharacterMap) ?? {}
  } catch {
    return {}
  }
}

async function writeCharacters(chars: CharacterMap): Promise<void> {
  await window.dataAPI.write(FILE, chars)
}

interface CharactersState {
  characters: CharacterMap
  activeCharacterId: string | null
  loading: boolean

  loadFromDisk: (existingBuilds?: BuildMap) => Promise<void>
  createCharacter: (name: string, server?: string) => Promise<CharacterProfile>
  updateCharacter: (char: CharacterProfile) => Promise<void>
  deleteCharacter: (id: string) => Promise<void>
  setActiveCharacter: (id: string | null) => void
  addOwnedItem: (charId: string, uid: number, meta?: Partial<OwnedEquipmentMeta>) => Promise<void>
  removeOwnedItem: (charId: string, uid: number) => Promise<void>
  updateOwnedItemMeta: (charId: string, uid: number, patch: Partial<OwnedEquipmentMeta>) => Promise<void>
  updateBaseLayer: (charId: string, baseLayer: CharacterBaseLayer) => Promise<void>
  saveMasteryPreset: (charId: string, preset: CharacterMasteryPreset) => Promise<void>
  deleteMasteryPreset: (charId: string, presetId: string) => Promise<void>
  setActiveMasteryPreset: (charId: string, presetId: string | undefined) => Promise<void>
  saveArtifactPreset: (charId: string, preset: CharacterArtifactPreset) => Promise<void>
  deleteArtifactPreset: (charId: string, presetId: string) => Promise<void>
  setActiveArtifactPreset: (charId: string, presetId: string | undefined) => Promise<void>
  saveRunePreset: (charId: string, preset: CharacterRunePreset) => Promise<void>
  deleteRunePreset: (charId: string, presetId: string) => Promise<void>
  setActiveRunePreset: (charId: string, presetId: string | undefined) => Promise<void>
  setSkillCoreSets: (charId: string, sets: CharacterSkillCoreSet[]) => Promise<void>
  saveCombatProfile: (charId: string, profile: CharacterCombatProfile) => Promise<void>
  deleteCombatProfile: (charId: string, profileId: string) => Promise<void>
  setActiveCombatProfile: (charId: string, profileId: string | undefined) => Promise<void>
  syncFromOverlay: (charId: string) => Promise<{ added: number; total: number; opcodes: string[] }>
  importItemsFromBuilds: (charId: string, builds: BuildMap) => Promise<number>
}

export const useCharacters = create<CharactersState>((set, get) => ({
  characters: {},
  activeCharacterId: null,
  loading: false,

  loadFromDisk: async (existingBuilds) => {
    set({ loading: true })
    let chars = await readCharacters()
    const ids = Object.keys(chars)
    if (ids.length === 0) {
      // Cria automaticamente um personagem inicial usando o nome detectado nas builds ou "Meu Personagem"
      const detectedName = existingBuilds
        ? Object.values(existingBuilds).find((b) => b.characterSnapshot?.playerName)?.characterSnapshot?.playerName
        : undefined
      const now = new Date().toISOString()
      const initial: CharacterProfile = {
        id: 'char_primary',
        name: detectedName || 'Meu Personagem',
        notes: 'Personagem principal',
        createdAt: now,
        updatedAt: now,
        ownedEquipment: {},
      }
      chars = { [initial.id]: initial }
      await writeCharacters(chars)
    }
    const nextIds = Object.keys(chars)
    set({
      characters: chars,
      activeCharacterId: get().activeCharacterId && chars[get().activeCharacterId!] ? get().activeCharacterId : nextIds[0] ?? null,
      loading: false,
    })
  },

  createCharacter: async (name, server = '') => {
    const now = new Date().toISOString()
    const profile: CharacterProfile = {
      id: newCharId(),
      name: name.trim() || 'Novo Personagem',
      server: server.trim() || undefined,
      createdAt: now,
      updatedAt: now,
      ownedEquipment: {},
    }
    const next = { ...get().characters, [profile.id]: profile }
    await writeCharacters(next)
    set({ characters: next, activeCharacterId: profile.id })
    return profile
  },

  updateCharacter: async (char) => {
    const updated: CharacterProfile = { ...char, updatedAt: new Date().toISOString() }
    const next = { ...get().characters, [updated.id]: updated }
    await writeCharacters(next)
    set({ characters: next })
  },

  deleteCharacter: async (id) => {
    const next = { ...get().characters }
    delete next[id]
    await writeCharacters(next)
    const remaining = Object.keys(next)
    set({
      characters: next,
      activeCharacterId: get().activeCharacterId === id ? (remaining[0] ?? null) : get().activeCharacterId,
    })
  },

  setActiveCharacter: (id) => set({ activeCharacterId: id }),

  addOwnedItem: async (charId, uid, meta) => {
    const char = get().characters[charId]
    if (!char || !EQUIPMENT_BY_UID.has(uid)) return
    const existing = char.ownedEquipment[uid]
    const entry: OwnedEquipmentMeta = {
      uid,
      source: existing?.source ?? meta?.source ?? 'manual',
      addedAt: existing?.addedAt ?? new Date().toISOString(),
      extraStats: meta?.extraStats ?? existing?.extraStats,
      skillCoreId: meta?.skillCoreId ?? existing?.skillCoreId,
      notes: meta?.notes ?? existing?.notes,
    }
    await get().updateCharacter({
      ...char,
      ownedEquipment: { ...char.ownedEquipment, [uid]: entry },
    })
  },

  removeOwnedItem: async (charId, uid) => {
    const char = get().characters[charId]
    if (!char || !char.ownedEquipment[uid]) return
    const nextOwned = { ...char.ownedEquipment }
    delete nextOwned[uid]
    await get().updateCharacter({ ...char, ownedEquipment: nextOwned })
  },

  updateOwnedItemMeta: async (charId, uid, patch) => {
    const char = get().characters[charId]
    if (!char) return
    const prev = char.ownedEquipment[uid] ?? { uid, source: 'manual' as const, addedAt: new Date().toISOString() }
    const merged: OwnedEquipmentMeta = { ...prev, ...patch, uid }
    await get().updateCharacter({
      ...char,
      ownedEquipment: { ...char.ownedEquipment, [uid]: merged },
    })
  },

  updateBaseLayer: async (charId, baseLayer) => {
    const char = get().characters[charId]
    if (!char) return
    await get().updateCharacter({
      ...char,
      baseLayer,
    })
  },

  saveMasteryPreset: async (charId, preset) => {
    const char = get().characters[charId]
    if (!char) return
    const prev = char.masteryPresets ?? []
    const exists = prev.some((p) => p.id === preset.id)
    const nextList = exists ? prev.map((p) => (p.id === preset.id ? preset : p)) : [...prev, preset]
    await get().updateCharacter({
      ...char,
      masteryPresets: nextList,
      activeMasteryPresetId: preset.id,
    })
  },

  deleteMasteryPreset: async (charId, presetId) => {
    const char = get().characters[charId]
    if (!char) return
    const nextList = (char.masteryPresets ?? []).filter((p) => p.id !== presetId)
    await get().updateCharacter({
      ...char,
      masteryPresets: nextList,
      activeMasteryPresetId: char.activeMasteryPresetId === presetId ? nextList[0]?.id : char.activeMasteryPresetId,
    })
  },

  setActiveMasteryPreset: async (charId, presetId) => {
    const char = get().characters[charId]
    if (!char) return
    await get().updateCharacter({
      ...char,
      activeMasteryPresetId: presetId,
    })
  },

  saveArtifactPreset: async (charId, preset) => {
    const char = get().characters[charId]
    if (!char) return
    const prev = char.artifactPresets ?? []
    const exists = prev.some((p) => p.id === preset.id)
    const nextList = exists ? prev.map((p) => (p.id === preset.id ? preset : p)) : [...prev, preset]
    await get().updateCharacter({
      ...char,
      artifactPresets: nextList,
      activeArtifactPresetId: preset.id,
    })
  },

  deleteArtifactPreset: async (charId, presetId) => {
    const char = get().characters[charId]
    if (!char) return
    const nextList = (char.artifactPresets ?? []).filter((p) => p.id !== presetId)
    await get().updateCharacter({
      ...char,
      artifactPresets: nextList,
      activeArtifactPresetId: char.activeArtifactPresetId === presetId ? nextList[0]?.id : char.activeArtifactPresetId,
    })
  },

  setActiveArtifactPreset: async (charId, presetId) => {
    const char = get().characters[charId]
    if (!char) return
    await get().updateCharacter({
      ...char,
      activeArtifactPresetId: presetId,
    })
  },

  saveRunePreset: async (charId, preset) => {
    const char = get().characters[charId]
    if (!char) return
    const prev = char.runePresets ?? []
    const exists = prev.some((p) => p.id === preset.id)
    const nextList = exists ? prev.map((p) => (p.id === preset.id ? preset : p)) : [...prev, preset]
    await get().updateCharacter({
      ...char,
      runePresets: nextList,
      activeRunePresetId: preset.id,
    })
  },

  deleteRunePreset: async (charId, presetId) => {
    const char = get().characters[charId]
    if (!char) return
    const nextList = (char.runePresets ?? []).filter((p) => p.id !== presetId)
    await get().updateCharacter({
      ...char,
      runePresets: nextList,
      activeRunePresetId: char.activeRunePresetId === presetId ? nextList[0]?.id : char.activeRunePresetId,
    })
  },

  setActiveRunePreset: async (charId, presetId) => {
    const char = get().characters[charId]
    if (!char) return
    await get().updateCharacter({
      ...char,
      activeRunePresetId: presetId,
    })
  },

  setSkillCoreSets: async (charId, sets) => {
    const char = get().characters[charId]
    if (!char) return
    await get().updateCharacter({
      ...char,
      skillCoreSets: sets,
    })
  },

  saveCombatProfile: async (charId, profile) => {
    const char = get().characters[charId]
    if (!char) return
    const prev = char.combatProfiles ?? []
    const exists = prev.some((p) => p.id === profile.id)
    const nextList = exists ? prev.map((p) => (p.id === profile.id ? profile : p)) : [...prev, profile]
    await get().updateCharacter({
      ...char,
      combatProfiles: nextList,
      activeCombatProfileId: char.activeCombatProfileId ?? profile.id,
    })
  },

  deleteCombatProfile: async (charId, profileId) => {
    const char = get().characters[charId]
    if (!char) return
    const nextList = (char.combatProfiles ?? []).filter((p) => p.id !== profileId)
    await get().updateCharacter({
      ...char,
      combatProfiles: nextList,
      activeCombatProfileId: char.activeCombatProfileId === profileId ? nextList[0]?.id : char.activeCombatProfileId,
    })
  },

  setActiveCombatProfile: async (charId, profileId) => {
    const char = get().characters[charId]
    if (!char) return
    const profile = (char.combatProfiles ?? []).find((p) => p.id === profileId)
    await get().updateCharacter({
      ...char,
      activeCombatProfileId: profileId,
      activeMasteryPresetId: profile?.masteryPresetId ?? char.activeMasteryPresetId,
      activeArtifactPresetId: profile?.artifactPresetId ?? char.activeArtifactPresetId,
      activeRunePresetId: profile?.runePresetId ?? char.activeRunePresetId,
    })
  },

  syncFromOverlay: async (charId) => {
    const char = get().characters[charId]
    if (!char) return { added: 0, total: 0, opcodes: [] }

    // Fonte autoritativa: itemDetails decodificado exclusivamente de 0x12347f79 (Equipado + Bolsa + Armazém).
    // Isso evita poluição de pacotes de outros jogadores, leilão, litografia ou coleções.
    const presetsSnap = await window.overlayAPI?.characterPresets?.()
    const detailValues = Object.values(presetsSnap?.itemDetails ?? {})
    const authoritativeUids: number[] = []
    let isAuthoritative = false

    if (detailValues.length > 0) {
      isAuthoritative = true
      for (const d of detailValues) {
        if (typeof d.uid === 'number' && EQUIPMENT_BY_UID.has(d.uid)) {
          authoritativeUids.push(d.uid)
        }
      }
    } else {
      const snap = await window.overlayAPI?.ownedEquipment?.()
      if (!snap || !Array.isArray(snap.itemUids)) {
        return { added: 0, total: Object.keys(char.ownedEquipment).length, opcodes: [] }
      }
      for (const uid of snap.itemUids) {
        if (EQUIPMENT_BY_UID.has(uid)) authoritativeUids.push(uid)
      }
    }

    const authSet = new Set(authoritativeUids)
    const nextOwned: typeof char.ownedEquipment = {}
    const now = new Date().toISOString()
    let added = 0
    let removed = 0

    // Mantém itens manuais/de builds, e apenas itens 'overlay' que continuam presentes no login oficial
    for (const [k, meta] of Object.entries(char.ownedEquipment)) {
      const uid = Number(k)
      if (isAuthoritative && meta.source === 'overlay' && !authSet.has(uid)) {
        removed += 1
        continue
      }
      nextOwned[uid] = meta
    }

    for (const uid of authoritativeUids) {
      if (!nextOwned[uid]) {
        nextOwned[uid] = { uid, source: 'overlay', addedAt: now }
        added += 1
      }
    }

    if (added > 0 || removed > 0) {
      await get().updateCharacter({ ...char, ownedEquipment: nextOwned })
    }
    return {
      added,
      total: Object.keys(nextOwned).length,
      opcodes: isAuthoritative ? ['0x12347f79'] : [],
    }
  },

  importItemsFromBuilds: async (charId, builds) => {
    const char = get().characters[charId]
    if (!char) return 0
    const nextOwned = { ...char.ownedEquipment }
    const now = new Date().toISOString()
    let added = 0
    for (const b of Object.values(builds)) {
      if (b.characterId && b.characterId !== charId) continue
      for (const [slotKey, uid] of Object.entries(b.equippedSlots ?? {})) {
        if (!EQUIPMENT_BY_UID.has(uid)) continue
        const extra = b.slotExtraStats?.[slotKey]
        if (!nextOwned[uid]) {
          nextOwned[uid] = {
            uid,
            source: 'build',
            addedAt: now,
            extraStats: extra && extra.length > 0 ? extra : undefined,
          }
          added += 1
        } else if (!nextOwned[uid].extraStats && extra && extra.length > 0) {
          nextOwned[uid] = { ...nextOwned[uid], extraStats: extra }
        }
      }
    }
    if (added > 0) {
      await get().updateCharacter({ ...char, ownedEquipment: nextOwned })
    }
    return added
  },
}))

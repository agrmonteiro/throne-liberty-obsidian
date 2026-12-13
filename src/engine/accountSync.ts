/**
 * Sincronização unificada em 1 clique a partir dos pacotes de login do jogo:
 *   - 0x12347f79: Personagem + Arsenal (Equipado + Bolsa + Armazém) + Traits + Rolls Heroicos + Conjuntos de Núcleos
 *   - 0x1234683a: Conjuntos de Equipamento + Atributos (59 pts) + 6 Artefatos + Sockets de Runas
 *   - 0x12341e6b: Conjuntos de Maestria de Armas
 *
 * Cria ou seleciona automaticamente o personagem pelo `playerName` do login
 * (nunca mistura dados de personagens diferentes) e monta a árvore de
 * Configurações de Combate espelhando a estrutura do jogo.
 */
import { useCharacters } from '../store/useCharacters'
import { useBuilds } from '../store/useBuilds'
import { EQUIPMENT_BY_UID, WEAPON_CATEGORY_LABELS_PT } from './equipmentCatalog'
import { MASTERY_WEAPONS_LIST, computeMasteryStatsFromTree } from './masteryCatalog'
import { aggregateMasteryWeapons } from './masteryOcr'
import { aggregateRuneSlots } from './runeCatalog'
import { EMPTY_BASE_DEFENSIVE, EMPTY_BASE_OFFENSIVE } from './characterLayers'
import { evaluateEquipmentBuild } from './arsenalOptimizer'
import type { Build, OwnedEquipmentMeta, SlotExtraStat } from './types'

const HEROIC_SYM_TO_KEY: Record<string, string> = {
  kSTR: 'attrSTR',
  kDEX: 'attrDEX',
  kINT: 'attrWIS',
  kPER: 'attrPER',
  kCON: 'attrCON',
  kAttackSpeedModifier: 'attackSpeedPct',
  kSkillCooldownModifier: 'cdrPct',
  kSkillPowerAmplification: 'skillDmgBoost',
  kDamageReductionPenetration: 'bonusDmg',
  kCriticalDamageDealtModifier: 'critDmgPct',
  kDoubleDamageDealtModifier: 'heavyAttackDmgComp',
  kAllCriticalAttack: 'critHitChance',
  kMeleeCriticalAttack: 'critHitChance',
  kRangeCriticalAttack: 'critHitChance',
  kMagicCriticalAttack: 'critHitChance',
  kBossAllCriticalAttack: 'bossCritChance',
  kAllDoubleAttack: 'heavyAttackChance',
  kMeleeDoubleAttack: 'heavyAttackChance',
  kRangeDoubleAttack: 'heavyAttackChance',
  kMagicDoubleAttack: 'heavyAttackChance',
  kBossAllDoubleAttack: 'bossHeavyChance',
  kHpMax: 'maxHealth',
  kDamageReduction: 'damageReduction',
  kSkillPowerResistance: 'skillDamageResist',
  kAllEvasion: 'allEvasion',
  kMeleeEvasion: 'meleeEvasion',
  kRangeEvasion: 'rangedEvasion',
  kMagicEvasion: 'magicEvasion',
  kAllCriticalDefense: 'allEndurance',
  kMeleeCriticalDefense: 'meleeEndurance',
  kRangeCriticalDefense: 'rangedEndurance',
  kMagicCriticalDefense: 'magicEndurance',
  kAllDoubleDefense: 'heavyEvasion',
  kMeleeDoubleDefense: 'heavyEvasion',
  kRangeDoubleDefense: 'heavyEvasion',
  kMagicDoubleDefense: 'heavyEvasion',
}

export interface AccountSyncSummary {
  characterId: string
  characterName: string
  createdNew: boolean
  arsenalTotal: number
  arsenalAdded: number
  enrichedItems: number
  masteryCount: number
  runeCount: number
  artifactCount: number
  equipSetsCount: number
  combatProfilesCount: number
  skillCoreSetsCount: number
}

function computeEquipSetWeaponCombo(equippedSlots: Record<string, number>): { weaponCombo: string } {
  const mainItem = equippedSlots.weaponMain ? EQUIPMENT_BY_UID.get(equippedSlots.weaponMain) : null
  const offItem = equippedSlots.weaponOff ? EQUIPMENT_BY_UID.get(equippedSlots.weaponOff) : null
  const mainCat = mainItem?.category ?? mainItem?.weaponCategory ?? ''
  const offCat = offItem?.category ?? offItem?.weaponCategory ?? ''
  const parts = [
    mainCat ? (WEAPON_CATEGORY_LABELS_PT[mainCat] ?? mainCat) : '',
    offCat ? (WEAPON_CATEGORY_LABELS_PT[offCat] ?? offCat) : '',
  ].filter(Boolean)
  return {
    weaponCombo: parts.length > 0 ? parts.join(' / ') : 'Conjunto do Jogo',
  }
}

export async function syncAccountFromLogin(): Promise<AccountSyncSummary | null> {
  const charStore = useCharacters.getState()
  const buildStore = useBuilds.getState()

  const snap = await window.overlayAPI?.characterPresets?.().catch(() => null)
  const detectedName = snap?.playerName?.trim() || snap?.liveName?.trim() || ''
  const hasLoginData = Object.keys(snap?.itemDetails ?? {}).length > 0

  // Sem nome nem pacote de login: não sincroniza em cima de um personagem placeholder.
  if (!detectedName && !hasLoginData) return null

  let targetChar = charStore.activeCharacterId
    ? charStore.characters[charStore.activeCharacterId] ?? Object.values(charStore.characters)[0] ?? null
    : Object.values(charStore.characters)[0] ?? null
  let createdNew = false

  if (detectedName) {
    const all = Object.values(useCharacters.getState().characters)
    const existing = all.find((c) => c.name.trim().toLowerCase() === detectedName.toLowerCase())
    if (existing) {
      targetChar = existing
      charStore.setActiveCharacter(existing.id)
    } else {
      // Reaproveita o personagem placeholder vazio criado no primeiro uso (ex.: "Meu Personagem"/legado)
      const placeholder = all.find(
        (c) => c.id === 'char_primary' && Object.keys(c.ownedEquipment ?? {}).length === 0,
      )
      if (placeholder) {
        await charStore.updateCharacter({ ...placeholder, name: detectedName })
        targetChar = useCharacters.getState().characters[placeholder.id] ?? placeholder
        charStore.setActiveCharacter(placeholder.id)
      } else {
        targetChar = await charStore.createCharacter(detectedName)
        createdNew = true
      }
    }
  }

  if (!targetChar) return null

  // 1. Arsenal autoritativo (Equipado + Bolsa + Armazém)
  const res = await useCharacters.getState().syncFromOverlay(targetChar.id)

  let enrichedItems = 0
  let masteryCount = 0
  let runeCount = 0
  let artifactCount = 0
  let equipSetsCount = 0
  let combatProfilesCount = 0
  let skillCoreSetsCount = 0

  if (snap) {
    // 2. Enriquecer Arsenal com Traits reais + Rolls Heroicos (0x12347f79)
    for (const detail of Object.values(snap.itemDetails ?? {})) {
      const item = EQUIPMENT_BY_UID.get(detail.uid)
      if (!item) continue
      const patch: Partial<OwnedEquipmentMeta> = {}
      if (detail.traits?.length) patch.traits = detail.traits.slice(0, 3)
      if (detail.uniqueTrait) patch.uniqueTrait = detail.uniqueTrait
      if (detail.extraStatSymbols?.length && item.randomStatOptions?.length) {
        const matched: SlotExtraStat[] = []
        for (const sym of detail.extraStatSymbols) {
          const appKey = HEROIC_SYM_TO_KEY[sym]
          if (!appKey) continue
          const opt = item.randomStatOptions.find((o) => o.stat === appKey)
          if (opt) matched.push({ stat: opt.stat, value: opt.value })
        }
        if (matched.length > 0) patch.extraStats = matched
      }
      if (Object.keys(patch).length > 0) {
        await useCharacters.getState().updateOwnedItemMeta(targetChar.id, detail.uid, patch)
        enrichedItems += 1
      }
    }

    // 3. Conjuntos de Núcleos de Habilidade (0x12347f79 f181)
    if (Array.isArray(snap.skillCoreSets) && snap.skillCoreSets.length > 0) {
      await useCharacters.getState().setSkillCoreSets(targetChar.id, snap.skillCoreSets)
      skillCoreSetsCount = snap.skillCoreSets.length
    }

    // 4. Conjuntos de Maestria de Armas (0x12341e6b)
    const nodeToWeapon = new Map<number, (typeof MASTERY_WEAPONS_LIST)[number]>()
    for (const mw of MASTERY_WEAPONS_LIST) {
      for (const n of mw.nodes) nodeToWeapon.set(n.nodeNumber, mw)
    }
    const savedMasteryIds: string[] = []
    for (const raw of snap.masteryPresets ?? []) {
      const weapons = []
      for (const nodeMap of Object.values(raw.weapons ?? {})) {
        const entries = Object.entries(nodeMap)
          .map(([k, v]) => [Number(k), Number(v)] as const)
          .filter(([n, l]) => Number.isFinite(n) && l > 0)
        if (entries.length === 0) continue
        const weapon = nodeToWeapon.get(entries[0][0])
        if (!weapon) continue
        const levels: Record<number, number> = {}
        for (const [n, l] of entries) levels[n] = l
        const calc = computeMasteryStatsFromTree(weapon, levels)
        weapons.push({
          weaponKey: weapon.key,
          weaponName: weapon.namePt,
          nodeLevels: levels,
          appliedEffects: calc.appliedEffects,
          specialNodes: [],
        })
      }
      if (weapons.length === 0) continue
      const agg = aggregateMasteryWeapons(weapons)
      const unifiedNodes = Array.isArray(raw.unifiedNodes) ? raw.unifiedNodes.filter((n) => Number.isFinite(n) && n > 0) : []
      // 30007 = WM_Common_PotentialAbility ("Potencial"): +1 em Força, Destreza, Sabedoria, Percepção e Fortaleza
      const attrsWithUnified = { ...agg.attrs }
      if (unifiedNodes.includes(30007)) {
        attrsWithUnified.STR += 1
        attrsWithUnified.DEX += 1
        attrsWithUnified.WIS += 1
        attrsWithUnified.PER += 1
        attrsWithUnified.CON += 1
      }
      const presetId = `mast_net_${raw.id}`
      await useCharacters.getState().saveMasteryPreset(targetChar.id, {
        id: presetId,
        name: `${targetChar.name} · ${raw.name || `Preset ${raw.id}`} (Jogo)`,
        unifiedNodes,
        weapons,
        attrs: attrsWithUnified,
        offensive: agg.offensive,
        defensive: agg.defensive,
        updatedAt: new Date().toISOString(),
        notes: unifiedNodes.includes(30007)
          ? 'Sincronizado do login (0x12341e6b) · Maestria Geral: Potencial (+1 em todos os atributos)'
          : 'Sincronizado do login (0x12341e6b)',
      })
      savedMasteryIds.push(presetId)
      masteryCount += 1
    }

    // 5. Conjuntos de Equipamento + Artefatos + Runas (0x1234683a — agrupamento único igual ao jogo!)
    const freshChar = useCharacters.getState().characters[targetChar.id] ?? targetChar
    const defaultMasteryId = freshChar.activeMasteryPresetId ?? savedMasteryIds[0]
    const existingProfilesById = new Map((freshChar.combatProfiles ?? []).map((p) => [p.id, p]))
    const existingArtifactsById = new Map((freshChar.artifactPresets ?? []).map((p) => [p.id, p]))

    for (const bp of snap.buildPresets ?? []) {
      const equipSlots = bp.equippedSlots ?? {}
      const equipCount = Object.keys(equipSlots).length
      const artSlots = bp.artifactSlots ?? {}
      const artCount = Object.keys(artSlots).length

      // 5a. Runas do conjunto
      const rawSlots = bp.runeSlots ?? {}
      const cleanSlots: Record<string, Array<{ color: 'Attack' | 'Defense' | 'Assist'; statSymbol: string; level: number; instanceId?: string }>> = {}
      let validRunes = 0
      for (const [skey, list] of Object.entries(rawSlots)) {
        cleanSlots[skey] = list.slice(0, 3).map((r) => {
          if (r.statSymbol) validRunes += 1
          return {
            color: r.color,
            statSymbol: r.statSymbol || '',
            level: r.level || 80,
            instanceId: r.instanceId ?? undefined,
          }
        })
      }
      let runePresetId: string | undefined
      if (validRunes > 0) {
        const agg = aggregateRuneSlots(cleanSlots)
        runePresetId = `rune_net_${bp.index}`
        await useCharacters.getState().saveRunePreset(targetChar.id, {
          id: runePresetId,
          name: `${targetChar.name} · ${bp.name} (Jogo)`,
          slots: cleanSlots,
          attrs: agg.attrs,
          offensive: agg.offensive,
          defensive: agg.defensive,
          updatedAt: new Date().toISOString(),
          notes: `Sincronizado do login (${agg.totalRunes} runas, ${agg.activeSynergies} sinergias)`,
        })
        runeCount += 1
      }

      // 5b. Artefatos do conjunto (acoplados ao mesmo Conjunto de Equipamento)
      let artifactPresetId: string | undefined
      if (artCount > 0) {
        artifactPresetId = `art_net_${bp.index}`
        const prevArt = existingArtifactsById.get(artifactPresetId)
        await useCharacters.getState().saveArtifactPreset(targetChar.id, {
          id: artifactPresetId,
          name: `${targetChar.name} · ${bp.name} (${artCount}/6 Artefatos)`,
          setName: prevArt?.setName ?? `${artCount}/6 Artefatos (Login)`,
          artifactStats: prevArt?.artifactStats ?? {},
          setBonuses: prevArt?.setBonuses ?? {},
          stoneSkills: prevArt?.stoneSkills ?? [],
          attrs: prevArt?.attrs ?? { STR: 0, DEX: 0, WIS: 0, PER: 0, CON: 0 },
          offensive: prevArt?.offensive ?? { ...EMPTY_BASE_OFFENSIVE },
          defensive: prevArt?.defensive ?? { ...EMPTY_BASE_DEFENSIVE },
          updatedAt: new Date().toISOString(),
          notes: `Conjunto acoplado a "${bp.name}" · UIDs: ${Object.values(artSlots).join(', ')}`,
        })
        artifactCount += 1
      }

      // 5c. Conjunto de Equipamento como Build do Personagem (usando o motor único evaluateEquipmentBuild)
      let buildId: string | undefined
      if (equipCount > 0) {
        buildId = `build_net_${targetChar.id}_${bp.index}`
        const slotExtraStats: Record<string, SlotExtraStat[]> = {}
        const charNow = useCharacters.getState().characters[targetChar.id] ?? freshChar
        const ownedNow = charNow.ownedEquipment ?? {}
        for (const [skey, uid] of Object.entries(equipSlots)) {
          const meta = ownedNow[uid]
          if (meta?.extraStats && meta.extraStats.length > 0) slotExtraStats[skey] = meta.extraStats
        }
        const { weaponCombo } = computeEquipSetWeaponCombo(equipSlots)
        const activeMast = (charNow.masteryPresets ?? []).find((m) => m.id === (existingProfilesById.get(`cp_net_${bp.index}`)?.masteryPresetId ?? defaultMasteryId)) ?? null
        const activeArt = (charNow.artifactPresets ?? []).find((a) => a.id === artifactPresetId) ?? null
        const activeRune = (charNow.runePresets ?? []).find((r) => r.id === runePresetId) ?? null
        const evaluated = evaluateEquipmentBuild(equipSlots, {
          ownedEquipment: ownedNow,
          baseLayer: charNow.baseLayer ?? null,
          masteryPreset: activeMast,
          artifactPreset: activeArt,
          runePreset: activeRune,
        })
        const existingBuild = buildStore.builds[buildId]
        const buildObj: Build = {
          ...(existingBuild ?? {}),
          id: buildId,
          characterId: targetChar.id,
          name: `${bp.name} (${targetChar.name})`,
          weaponCombo,
          notes: [
            `Conjunto do login (${equipCount} peças${artCount ? `, ${artCount}/6 artefatos` : ''})`,
            ...evaluated.activeBonuses,
          ].join(' | '),
          importedAt: new Date().toISOString(),
          stats: existingBuild?.characterSnapshot ? existingBuild.stats : evaluated.stats,
          equippedSlots: equipSlots,
          slotExtraStats,
          rawAttributes: {
            Strength: { total: evaluated.attrs.STR, display: String(evaluated.attrs.STR) },
            Dexterity: { total: evaluated.attrs.DEX, display: String(evaluated.attrs.DEX) },
            Wisdom: { total: evaluated.attrs.WIS, display: String(evaluated.attrs.WIS) },
            Perception: { total: evaluated.attrs.PER, display: String(evaluated.attrs.PER) },
            Fortitude: { total: evaluated.attrs.CON, display: String(evaluated.attrs.CON) },
          },
        }
        await buildStore.saveBuild(buildObj)
        equipSetsCount += 1
      }

      // 5d. Perfil de Configurações de Combate com o nome exato do jogo!
      if (equipCount > 0 || validRunes > 0 || artCount > 0) {
        const profileId = `cp_net_${bp.index}`
        const prevProfile = existingProfilesById.get(profileId)
        await useCharacters.getState().saveCombatProfile(targetChar.id, {
          id: profileId,
          name: prevProfile?.name || bp.name,
          buildId: buildId ?? prevProfile?.buildId,
          artifactPresetId: artifactPresetId ?? prevProfile?.artifactPresetId,
          runePresetId: runePresetId ?? prevProfile?.runePresetId,
          masteryPresetId: prevProfile?.masteryPresetId ?? defaultMasteryId,
          skillCoreSetId: prevProfile?.skillCoreSetId ?? snap.skillCoreSets?.[0]?.id,
          skillCores: prevProfile?.skillCores,
          updatedAt: new Date().toISOString(),
        })
        combatProfilesCount += 1
      }
    }
  }

  return {
    characterId: targetChar.id,
    characterName: targetChar.name,
    createdNew,
    arsenalTotal: res.total,
    arsenalAdded: res.added,
    enrichedItems,
    masteryCount,
    runeCount,
    artifactCount,
    equipSetsCount,
    combatProfilesCount,
    skillCoreSetsCount,
  }
}

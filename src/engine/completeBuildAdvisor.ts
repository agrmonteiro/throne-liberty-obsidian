/**
 * Tier2 Command Lab — Otimizador de Build Completa (5 Camadas)
 *
 * Complementa a otimização das 15 peças de equipamento com recomendações oficiais
 * (100% baseadas nos catálogos dataminados) para:
 *   1. Equipamentos: Efeitos Heroicos + Ressonância de Trait
 *   2. Skills & Rotação: 12 Ativas + 8 Passivas + 100 pts de Especialização (via rotationArchitect)
 *   3. Maestrias: Top nós prioritários das 2 armas + comparação com o preset importado do char
 *   4. Runas & Sinergias: Melhor sinergia oficial (kAA) por slot + total de stats ganhos
 *   5. Artefatos & Consumíveis: Set 4p + 2p + Comidas oficiais + projeção total de stats
 */

import rawRuneCatalog from '../data/runeCatalog.json'
import rawMasteryCatalog from '../data/masteryCatalog.json'
import rawConsumables from '../data/consumablesCatalog.json'
import { EQUIPMENT_BY_UID, type GearSlotKey } from './equipmentCatalog'
import type { ArsenalOptimizeResult, BisPriorityWeights } from './arsenalOptimizer'
import { simulateTimeline60s } from './rotationProfile'
import { simulateApl60s, simulateAplMonteCarlo } from './v3/aplCombatSim'
import {
  evaluatePassiveSkillStats,
  getConsumablePresetV3,
  type ConsumablePresetV3,
  type PassiveStatGrant,
} from './v3/passivesAndConsumables'
import {
  analyzeRotationBar,
  buildRecommendedBar,
  type RecommendedBarResult,
  type RotationAnalysisResult,
} from './rotationArchitect'
import type {
  CharacterArtifactPreset,
  CharacterMasteryPreset,
  CharacterRunePreset,
} from './types'

export type BuildFocusArchetype = 'bonusDmg' | 'crit' | 'heavy' | 'pvpDef' | 'balanced'

export interface HeroicSlotAdvice {
  slotKey: GearSlotKey
  itemNamePt: string
  itemNameEn: string
  recommendedEffectsPt: string[]
  recommendedEffectsEn: string[]
  bonusDmgGain: number
}

export interface ResonanceAdvice {
  groupPt: string
  groupEn: string
  recommendedPt: string
  recommendedEn: string
  bonusDmgGain: number
}

export interface MasteryNodeAdvice {
  nodeNumber: number
  namePt: string
  nameEn: string
  category: string
  ring: number
  slotIndex: number
  quadrantPt: string
  quadrantEn: string
  positionLabelPt: string
  positionLabelEn: string
  statSummary: string
  alreadyActive: boolean
}

export interface WeaponMasteryAdvice {
  weaponCategory: string
  masteryKey: string
  weaponNamePt: string
  weaponNameEn: string
  nodes: MasteryNodeAdvice[]
}

export interface RuneSlotSynergyAdvice {
  slotLabelPt: string
  slotLabelEn: string
  category: string
  colors: string[]
  dpsGainPct: number
  stats: Array<{ labelPt: string; value: number; isPct: boolean; appKey: string | null; symbol: string }>
}

export interface ArtifactSetAdvice {
  set4Pt: string
  set4En: string
  set4EffectPt: string
  set4EffectEn: string
  set2Pt: string
  set2En: string
  set2EffectPt: string
  set2EffectEn: string
  bonusDmgGain: number
  currentPresetName?: string
}

export interface ConsumableAdvice {
  namePt: string
  nameEn: string
  categoryPt: string
  descPt: string
}

export interface CompleteBuildPlan {
  focus: BuildFocusArchetype
  focusLabelPt: string
  focusLabelEn: string
  heroicAdvice: HeroicSlotAdvice[]
  resonanceAdvice: ResonanceAdvice[]
  skillsBar: RecommendedBarResult
  skillsAnalysis: RotationAnalysisResult
  masteries: WeaponMasteryAdvice[]
  runeSynergies: RuneSlotSynergyAdvice[]
  runeTotals: Record<string, number>
  artifactAdvice: ArtifactSetAdvice
  consumables: ConsumableAdvice[]
  projectedBonusDmg: {
    fromGear: number
    fromHeroics: number
    fromRuneSynergies: number
    fromBossRuneSynergies: number
    fromResonance: number
    fromArtifacts: number
    totalFlat: number
    totalVsBoss: number
  }
  /** Projeção fechando o loop: 15 peças + Runas + Artefatos + Heroicos + Ressonância + Passivas + Comida na Engine v3 APL */
  projectedFullBuild: {
    gearOnlyDps: number
    fullBuildDps: number
    fullBuildP10: number
    fullBuildP90: number
    gainPct: number
    projectedCrit: number
    projectedCritDmgPct: number
    projectedHeavy: number
    projectedBonusDmg: number
    projectedAttackSpeedPct: number
    projectedCdrPct: number
    projectedOffHandPct: number
    passiveGrants: PassiveStatGrant[]
    consumableApplied: ConsumablePresetV3
    /** Contribuição de cada camada para o gráfico de barra empilhada horizontal */
    layerBreakdown: Array<{
      id: 'gear' | 'runes' | 'artifacts' | 'passives' | 'food'
      labelPt: string
      labelEn: string
      dpsDelta: number
      sharePct: number
      color: string
    }>
  }
}

// ─── Mapeamento de Categoria de Arma → Chave no masteryCatalog.json ─────────

const WEAPON_TO_MASTERY_KEY: Record<string, string> = {
  Gauntlet: 'Gauntlet',
  Dagger: 'Dagger',
  Sword2h: 'Greatsword',
  Sword: 'Sword',
  Bow: 'Longbow',
  Crossbow: 'Crossbow',
  Staff: 'Staff',
  Wand: 'Wand',
  Spear: 'Spear',
  Orb: 'Orb',
}

interface RawRuneSynergy {
  grade: string
  colors: string[]
  stats: Array<{ symbol: string; labelPt: string; isPct: boolean; appKey: string | null; scope: string | null; value: number }>
}

interface RawMasteryNode {
  nodeNumber: number
  id: string
  namePt: string
  nameEn: string
  category: string
  ring: number
  slotIndex: number
  maxLevel: number
  levels: Record<string, Array<{ symbol: string; labelPt: string; value: number; isPct: boolean }>>
}

const runeCatalog = rawRuneCatalog as {
  synergiesByCategory: Record<string, RawRuneSynergy[]>
}

const masteryCatalog = rawMasteryCatalog as {
  weapons: Record<string, { namePt: string; nameEn: string; nodes: RawMasteryNode[] }>
}

const consumablesCatalog = rawConsumables as {
  items: Array<{ uid: number; category: string; categoryPt: string; namePt: string; nameEn: string; descriptionPt?: string }>
}

// ─── Detecção de Foco Principal a partir dos Pesos do BiS ────────────────────

export function detectBuildFocus(weights: BisPriorityWeights): BuildFocusArchetype {
  const defWeight =
    (weights.meleeEvasion ?? 0) +
    (weights.rangedEvasion ?? 0) +
    (weights.magicEvasion ?? 0) +
    (weights.allEvasion ?? 0) +
    (weights.allEndurance ?? 0)
  if (defWeight >= 140) return 'pvpDef'
  if ((weights.bonusDmg ?? 0) >= 75 && (weights.bonusDmg ?? 0) >= (weights.critDmg ?? 0)) return 'bonusDmg'
  if ((weights.heavyChance ?? 0) + (weights.heavyDmg ?? 0) > (weights.critChance ?? 0) + (weights.critDmg ?? 0) + 20) return 'heavy'
  if ((weights.critChance ?? 0) + (weights.critDmg ?? 0) >= 85) return 'crit'
  return 'balanced'
}

function scoreStatForWeights(
  appKey: string | null,
  symbol: string,
  value: number,
  weights: BisPriorityWeights,
  attackType: 'melee' | 'ranged' | 'magic',
  focus: BuildFocusArchetype,
): number {
  const sym = (symbol || '').toLowerCase()
  // Filtra escopo incompatível (ex: Melee Crit em build Ranged)
  if (attackType === 'ranged' && (sym.includes('melee') || sym.includes('magic')) && !sym.includes('evasion') && !sym.includes('endurance')) return 0
  if (attackType === 'melee' && (sym.includes('range') || sym.includes('magic')) && !sym.includes('evasion') && !sym.includes('endurance')) return 0
  if (attackType === 'magic' && (sym.includes('melee') || sym.includes('range')) && !sym.includes('evasion') && !sym.includes('endurance')) return 0

  if (appKey === 'bonusDmg' || sym.includes('damagereductionpenetration') || sym.includes('bonusdamage') || sym.includes('boss_bonus_damage')) {
    return value * (focus === 'bonusDmg' ? 14 : 1 + (weights.bonusDmg ?? 0) / 18)
  }
  if (appKey === 'critHitChance' || appKey === 'bossCritChance') return value * (0.25 + (weights.critChance ?? 0) / 100)
  if (appKey === 'critDmgPct') return value * (4 + (weights.critDmg ?? 0) / 10)
  if (appKey === 'heavyAttackChance' || appKey === 'bossHeavyChance') return value * (0.3 + (weights.heavyChance ?? 0) / 80)
  if (appKey === 'heavyAttackDmgComp') return value * (4 + (weights.heavyDmg ?? 0) / 10)
  if (appKey === 'attackSpeedPct') return value * (3 + (weights.attackSpeed ?? 0) / 12)
  if (appKey === 'cdrPct') return value * (3 + (weights.cdr ?? 0) / 12)
  if (appKey === 'skillDmgBoost') return value * 0.45
  if (appKey === 'baseDmgBoth' || appKey === 'maxWeaponDmg') return value * 1.4
  if (appKey === 'attrDEX') return value * (1 + (weights.attrDEX ?? 0) / 20)
  if (appKey === 'attrWIS') return value * (1 + (weights.attrWIS ?? 0) / 20)
  if (appKey === 'attrSTR') return value * (1 + (weights.attrSTR ?? 0) / 20)
  if (appKey === 'attrPER') return value * (1 + (weights.attrPER ?? 0) / 20)
  if (sym.includes('evasion')) return value * ((weights.allEvasion ?? 0) + (weights.meleeEvasion ?? 0) + (weights.rangedEvasion ?? 0)) / 250
  if (sym.includes('endurance')) return value * ((weights.allEndurance ?? 0) + (weights.meleeEndurance ?? 0)) / 250
  if (sym.includes('maxhp') || sym.includes('maxhealth')) return value * 0.004
  if (sym.includes('manaregen') || sym.includes('hpregen') || sym.includes('maxmp')) return 0
  return 0
}

// ─── Gerador Principal do Plano Completo (5 Camadas) ─────────────────────────

export function generateCompleteBuildPlan(params: {
  result: ArsenalOptimizeResult
  weights: BisPriorityWeights
  attackType: 'melee' | 'ranged' | 'magic'
  weaponMain: string
  weaponOff: string
  masteryPreset?: CharacterMasteryPreset | null
  runePreset?: CharacterRunePreset | null
  artifactPreset?: CharacterArtifactPreset | null
  consumablePresetId?: string
}): CompleteBuildPlan {
  const { result, weights, attackType, weaponMain, weaponOff } = params
  const focus = detectBuildFocus(weights)

  const focusLabels: Record<BuildFocusArchetype, [string, string]> = {
    bonusDmg: ['Bônus de Dano + Multi-Hit', 'Bonus Damage + Multi-Hit'],
    crit: ['Crítico & Dano Crítico', 'Crit & Crit Damage'],
    heavy: ['Ataque Pesado & Burst', 'Heavy Attack & Burst'],
    pvpDef: ['PvP Defensivo (Evasão / Tolerância)', 'PvP Defensive (Evasion / Endurance)'],
    balanced: ['DPS Equilibrado PvE', 'Balanced PvE DPS'],
  }

  // 1. Efeitos Heroicos + Ressonância de Trait
  const heroicAdvice: HeroicSlotAdvice[] = []
  let heroicBonusDmgTotal = 0
  for (const [slotKey, uid] of Object.entries(result.equippedSlots) as Array<[GearSlotKey, number]>) {
    const it = EQUIPMENT_BY_UID.get(uid)
    if (!it || it.grade !== 'Heroico') continue
    const isWeapon = slotKey === 'weaponMain' || slotKey === 'weaponOff'
    let recPt: string[] = []
    let recEn: string[] = []
    let bdGain = 0
    if (isWeapon) {
      if (focus === 'bonusDmg') {
        recPt = ['Percepção +14 / Destreza +14', 'Acerto / Velocidade de Ataque', 'Núcleo de Arma ativo']
        recEn = ['Perception +14 / Dexterity +14', 'Hit Chance / Attack Speed', 'Active Weapon Skill Core']
      } else if (focus === 'heavy') {
        recPt = ['Ataque Pesado +160 / Força +14', 'Dano Crítico / Recarga (CDR)', 'Núcleo de Arma ativo']
        recEn = ['Heavy Attack +160 / Strength +14', 'Crit Damage / Cooldown Speed', 'Active Weapon Skill Core']
      } else {
        recPt = ['Destreza +14 / Sabedoria +14', 'Chance de Crítico +280 / Dano Crítico', 'Núcleo de Arma ativo']
        recEn = ['Dexterity +14 / Wisdom +14', 'Critical Hit +280 / Crit Damage', 'Active Weapon Skill Core']
      }
    } else {
      if (focus === 'bonusDmg') {
        recPt = ['Bônus de Dano +48', 'Destreza +8 / Percepção +8', 'Velocidade de Ataque ou Evasão']
        recEn = ['Bonus Damage +48', 'Dexterity +8 / Perception +8', 'Attack Speed or Evasion']
        bdGain = 48
      } else if (focus === 'pvpDef') {
        recPt = ['Evasão +160 / Tolerância +160', 'Redução de Dano ou Vida Máxima', 'Destreza / Percepção +8']
        recEn = ['Evasion +160 / Endurance +160', 'Damage Reduction or Max Health', 'Dexterity / Perception +8']
      } else if (focus === 'heavy') {
        recPt = ['Ataque Pesado +120', 'Força +8 / Destreza +8', 'Recarga (CDR) ou Dano de Habilidade']
        recEn = ['Heavy Attack +120', 'Strength +8 / Dexterity +8', 'CDR or Skill Damage Boost']
      } else {
        recPt = ['Chance de Crítico +160 / Dano Crítico', 'Destreza +8 / Sabedoria +8', 'Recarga (CDR) ou Vel. Ataque']
        recEn = ['Critical Hit +160 / Crit Damage', 'Dexterity +8 / Wisdom +8', 'CDR or Attack Speed']
      }
    }
    heroicBonusDmgTotal += bdGain
    heroicAdvice.push({
      slotKey,
      itemNamePt: it.namePt,
      itemNameEn: it.nameEn,
      recommendedEffectsPt: recPt,
      recommendedEffectsEn: recEn,
      bonusDmgGain: bdGain,
    })
  }

  const resonanceAdvice: ResonanceAdvice[] =
    focus === 'bonusDmg'
      ? [
          { groupPt: 'Broche', groupEn: 'Brooch', recommendedPt: 'Bônus de Dano +20', recommendedEn: 'Bonus Damage +20', bonusDmgGain: 20 },
          { groupPt: 'Armas (2 slots)', groupEn: 'Weapons (2 slots)', recommendedPt: 'Acerto +64 ou Chance de Enfraquecimento +64', recommendedEn: 'Hit Chance +64 or Weaken Chance +64', bonusDmgGain: 0 },
          { groupPt: 'Armaduras (5 slots)', groupEn: 'Armor (5 slots)', recommendedPt: 'Evasão Corpo a Corpo +128 ou Amplif. Habilidade', recommendedEn: 'Melee Evasion +128 or Skill Dmg Boost', bonusDmgGain: 0 },
          { groupPt: 'Acessórios (Colar/Anéis/Brinco)', groupEn: 'Accessories', recommendedPt: 'Chance de Enfraquecimento +64 / Vida Máx. +520', recommendedEn: 'Weaken Chance +64 / Max Health +520', bonusDmgGain: 0 },
        ]
      : [
          { groupPt: 'Armas (2 slots)', groupEn: 'Weapons (2 slots)', recommendedPt: 'Chance de Crítico +64 ou Ataque Pesado +64', recommendedEn: 'Critical Hit +64 or Heavy Attack +64', bonusDmgGain: 0 },
          { groupPt: 'Armaduras (5 slots)', groupEn: 'Armor (5 slots)', recommendedPt: 'Amplificação de Dano de Habilidade ou Evasão/Tolerância', recommendedEn: 'Skill Damage Boost or Evasion/Endurance', bonusDmgGain: 0 },
          { groupPt: 'Acessórios & Broche', groupEn: 'Accessories & Brooch', recommendedPt: 'Amplif. Dano Habilidade / Crítico / Vida Máx.', recommendedEn: 'Skill Dmg Boost / Crit / Max Health', bonusDmgGain: 0 },
        ]
  const resonanceBonusDmg = resonanceAdvice.reduce((acc, r) => acc + r.bonusDmgGain, 0)

  // 2. Skills & Rotação (usando CDR e Attack Speed reais desta combinação BiS!)
  const mode: 'pve' | 'pvp' = focus === 'pvpDef' ? 'pvp' : 'pve'
  const simCdr = Math.min(150, Math.round(result.stats.cdrPct ?? 40))
  const simAs = Math.min(150, Math.round(result.stats.attackSpeedPct ?? 25))
  const skillsBar = buildRecommendedBar(weaponMain, weaponOff, mode, result.skillCores, simCdr, simAs)
  const skillsAnalysis = analyzeRotationBar({
    activeSkillIds: skillsBar.activeSkillIds,
    passiveSkillIds: skillsBar.passiveSkillIds,
    selectedSpecIds: skillsBar.selectedSpecIds,
    skillCores: result.skillCores,
    cdrPct: simCdr,
    attackSpeedPct: simAs,
    weaponMain,
    weaponOff,
  })

  // 3. Maestrias prioritárias das 2 armas (comparando com o preset importado do personagem)
  const ownedMasteryNodes = new Set<number>()
  if (params.masteryPreset?.weapons) {
    for (const w of params.masteryPreset.weapons) {
      for (const n of w.nodes ?? []) {
        if ((n.level ?? 0) > 0) ownedMasteryNodes.add(n.nodeNumber)
      }
    }
  }

  const masteries: WeaponMasteryAdvice[] = []
  const formatMasteryPos = (ring: number, slotIndex: number, category: string) => {
    const quadMap: Record<string, [string, string]> = {
      kAttack: ['Ataque (Vermelho)', 'Attack (Red)'],
      kUtil: ['Suporte (Amarelo)', 'Support (Yellow)'],
      kDefense: ['Defesa (Azul)', 'Defense (Blue)'],
      kTactic: ['Tática (Roxo)', 'Tactics (Purple)'],
    }
    const [quadrantPt, quadrantEn] = quadMap[category] ?? ['Divisor (Losango)', 'Divider (Diamond)']
    if (ring === 4) {
      const cornersPt: Record<number, string> = { 1: 'Canto Sup. Dir. (NE)', 2: 'Canto Inf. Dir. (SE)', 3: 'Canto Inf. Esq. (SW)', 4: 'Canto Sup. Esq. (NW)' }
      const cornersEn: Record<number, string> = { 1: 'Top-Right Corner (NE)', 2: 'Bottom-Right Corner (SE)', 3: 'Bottom-Left Corner (SW)', 4: 'Top-Left Corner (NW)' }
      return {
        quadrantPt,
        quadrantEn,
        positionLabelPt: cornersPt[slotIndex] ?? 'Canto Heroico',
        positionLabelEn: cornersEn[slotIndex] ?? 'Heroic Corner',
      }
    }
    const clock = slotIndex === 12 ? '12h (Topo)' : slotIndex === 3 ? '3h (Dir.)' : slotIndex === 6 ? '6h (Base)' : slotIndex === 9 ? '9h (Esq.)' : `${slotIndex}h`
    const isDiamond = slotIndex % 3 === 0
    return {
      quadrantPt,
      quadrantEn,
      positionLabelPt: `Anel ${ring} · ${isDiamond ? 'Losango ' : ''}${clock}`,
      positionLabelEn: `Ring ${ring} · ${isDiamond ? 'Diamond ' : ''}${clock}`,
    }
  }

  for (const wCat of [weaponMain, weaponOff].filter(Boolean)) {
    const mKey = WEAPON_TO_MASTERY_KEY[wCat]
    const wData = mKey ? masteryCatalog.weapons[mKey] : null
    if (!wData) continue
    const scoredNodes = wData.nodes.map((node) => {
      const maxLvStats = node.levels[String(node.maxLevel)] ?? node.levels['1'] ?? []
      let score = 0
      for (const st of maxLvStats) {
        const sym = (st.symbol || '').toLowerCase()
        const lbl = (st.labelPt || '').toLowerCase()
        const isDefStat =
          lbl.includes('esquiva') ||
          lbl.includes('tolerância') ||
          lbl.includes('resistência') ||
          lbl.includes('defesa') ||
          lbl.includes('bloqueio') ||
          sym.includes('evasion') ||
          sym.includes('endurance') ||
          sym.includes('resist')

        if (st.value > 0) {
          score += scoreStatForWeights(null, st.symbol, st.value, weights, attackType, focus)
          if (!isDefStat) {
            if (lbl.includes('bônus de dano')) score += focus === 'bonusDmg' ? 280 : 90
            if (lbl.includes('dano crítico')) score += 95 + (weights.critDmg ?? 0) * 0.8
            if (lbl.includes('acerto crítico') || lbl.includes('chance de crítico')) score += 55 + (weights.critChance ?? 0) * 0.5
            if (lbl.includes('ataque pesado')) score += 75 + (weights.heavyChance ?? 0) * 0.7
            if (lbl.includes('velocidade de recarga') || lbl.includes('recarga')) score += 65 + (weights.cdr ?? 0) * 0.7
            if (lbl.includes('velocidade de ataque')) score += 75 + (weights.attackSpeed ?? 0) * 0.8
            if (lbl.includes('dano de habilidade') || lbl.includes('dano base') || lbl.includes('dano máximo')) score += 80
            if (lbl.includes('dano contra chefes') || lbl.includes('espécie')) score += 70
          } else if (focus === 'pvpDef') {
            score += 45
          }
        } else if (st.value < 0 && !isDefStat) {
          // Penaliza trade-offs que removem stats ofensivos úteis (ex: -Crit ou -Heavy)
          score -= 45
        }
      }
      if (focus !== 'pvpDef') {
        if (node.category === 'kAttack') score += 35
        else if (node.category === 'kTactic' || node.category === 'kUtil') score += 10
        else if (node.category === 'kDefense') score -= 25
      } else if (node.category === 'kDefense') {
        score += 35
      }
      if (node.ring === 4) score += 20
      const summary = maxLvStats
        .map((st) => `${st.labelPt} ${st.value >= 0 ? '+' : ''}${st.value}${st.isPct ? '%' : ''}`)
        .join(' · ')
      const pos = formatMasteryPos(node.ring, node.slotIndex, node.category)
      return {
        nodeNumber: node.nodeNumber,
        namePt: node.namePt,
        nameEn: node.nameEn,
        category: node.category,
        ring: node.ring,
        slotIndex: node.slotIndex,
        ...pos,
        statSummary: summary || node.namePt,
        alreadyActive: ownedMasteryNodes.has(node.nodeNumber),
        score,
      }
    })
    scoredNodes.sort((a, b) => b.score - a.score)
    masteries.push({
      weaponCategory: wCat,
      masteryKey: mKey,
      weaponNamePt: wData.namePt,
      weaponNameEn: wData.nameEn,
      nodes: scoredNodes.slice(0, 8).map(({ score: _s, ...rest }) => rest),
    })
  }

  // 4. Runas & Sinergias (escolhe a melhor sinergia oficial kAA por slot via simulação real de DPS)
  const RUNE_SLOTS: Array<{ cat: string; labelPt: string; labelEn: string }> = [
    { cat: 'Weapon', labelPt: 'Arma Principal', labelEn: 'Main Weapon' },
    { cat: 'Weapon', labelPt: 'Arma Secundária', labelEn: 'Off-Hand Weapon' },
    { cat: 'Bracelet', labelPt: 'Bracelete', labelEn: 'Bracelet' },
    { cat: 'Chest', labelPt: 'Peitoral', labelEn: 'Chest' },
    { cat: 'Necklace', labelPt: 'Colar', labelEn: 'Necklace' },
    { cat: 'Ring', labelPt: 'Anéis (×2)', labelEn: 'Rings (×2)' },
    { cat: 'Belt', labelPt: 'Cinto', labelEn: 'Belt' },
    { cat: 'Earring', labelPt: 'Brinco', labelEn: 'Earring' },
    { cat: 'Head', labelPt: 'Elmo', labelEn: 'Helmet' },
    { cat: 'Hands', labelPt: 'Luvas', labelEn: 'Gloves' },
    { cat: 'Legs', labelPt: 'Calça', labelEn: 'Legs' },
    { cat: 'Feet', labelPt: 'Botas', labelEn: 'Boots' },
    { cat: 'Cloak', labelPt: 'Capa', labelEn: 'Cloak' },
  ]

  const baseSimDps =
    simulateTimeline60s(result.stats, {
      weaponMain,
      weaponOff,
      skillCores: result.skillCores,
      attackType,
    }).dps || 1

  const evalSynergy = (syn: RawRuneSynergy) => {
    const nextStats = { ...result.stats }
    let tieBreak = 0
    let bdBonus = 0
    for (const st of syn.stats) {
      const v = st.value
      const low = st.labelPt.toLowerCase()
      const k = st.appKey
      if (k === 'bonusDmg' || low.includes('bônus de dano')) {
        nextStats.bonusDmg = (nextStats.bonusDmg ?? 0) + v
        if (focus === 'bonusDmg') bdBonus += v * 0.15
      } else if (k === 'attackSpeedPct') {
        nextStats.attackSpeedPct = Math.min(150, (nextStats.attackSpeedPct ?? 0) + v)
      } else if (k === 'cdrPct') {
        nextStats.cdrPct = Math.min(150, (nextStats.cdrPct ?? 0) + v)
      } else if (k === 'critHitChance') {
        nextStats.critHitChance = (nextStats.critHitChance ?? 0) + v
      } else if (k === 'critDmgPct') {
        nextStats.critDmgPct = (nextStats.critDmgPct ?? 0) + v
      } else if (k === 'heavyAttackChance') {
        nextStats.heavyAttackChance = (nextStats.heavyAttackChance ?? 0) + v
      } else if (k === 'heavyAttackDmgComp') {
        nextStats.heavyAttackDmgComp = (nextStats.heavyAttackDmgComp ?? 0) + v
      } else if (k === 'attrDEX') {
        nextStats.critHitChance = (nextStats.critHitChance ?? 0) + v * 5
        nextStats.maxWeaponDmg = (nextStats.maxWeaponDmg ?? 0) + v * 2
        nextStats.attackSpeedPct = Math.min(150, (nextStats.attackSpeedPct ?? 0) + v * 0.25)
      } else if (k === 'attrSTR') {
        nextStats.minWeaponDmg = (nextStats.minWeaponDmg ?? 0) + v * 1.5
        nextStats.maxWeaponDmg = (nextStats.maxWeaponDmg ?? 0) + v * 1.5
        nextStats.heavyAttackChance = (nextStats.heavyAttackChance ?? 0) + v * 15
        tieBreak += v * 0.02
      } else if (k === 'attrWIS') {
        nextStats.minWeaponDmg = (nextStats.minWeaponDmg ?? 0) + v * 1.5
        nextStats.maxWeaponDmg = (nextStats.maxWeaponDmg ?? 0) + v * 1.5
        nextStats.cdrPct = Math.min(150, (nextStats.cdrPct ?? 0) + v * 0.25)
      } else if (k === 'attrPER') {
        nextStats.minWeaponDmg = (nextStats.minWeaponDmg ?? 0) + v * 1.5
        nextStats.maxWeaponDmg = (nextStats.maxWeaponDmg ?? 0) + v * 1.5
        tieBreak += v * 0.03
      } else if (k === 'maxHealth') {
        tieBreak += focus === 'pvpDef' ? v * 0.002 : v * 0.0005
      } else if (k === 'damageReduction' || k === 'allEndurance' || k === 'heavyEvasion') {
        tieBreak += focus === 'pvpDef' ? v * 0.04 : v * 0.003
      } else if (low.includes('acerto') && !low.includes('crítico')) {
        tieBreak += focus === 'pvpDef' ? 0.25 : 0.08
      } else if (low.includes('velocidade de movimento')) {
        tieBreak += 0.12
      } else if (low.includes('resistência a dano')) {
        tieBreak += focus === 'pvpDef' ? 0.35 : 0.06
      }
    }
    const simDps = simulateTimeline60s(nextStats, {
      weaponMain,
      weaponOff,
      skillCores: result.skillCores,
      attackType,
    }).dps
    const dpsGainPct = ((simDps - baseSimDps) / baseSimDps) * 100
    // Score combina ganho real de DPS% da engine + bônus de foco + desempate limpo
    const score = (focus === 'pvpDef' ? dpsGainPct * 0.5 : dpsGainPct * 2.0) + bdBonus + tieBreak
    return { score, dpsGainPct }
  }

  const runeSynergies: RuneSlotSynergyAdvice[] = []
  const runeTotals: Record<string, number> = {}
  let runeBonusDmg = 0
  let runeBossBonusDmg = 0

  for (const sl of RUNE_SLOTS) {
    const list = runeCatalog.synergiesByCategory[sl.cat] ?? []
    const topGrade = list.filter((x) => x.grade === 'kAA')
    const pool = topGrade.length > 0 ? topGrade : list
    if (pool.length === 0) continue

    let best = pool[0]
    let bestEval = evalSynergy(pool[0])
    for (let i = 1; i < pool.length; i++) {
      const ev = evalSynergy(pool[i])
      if (ev.score > bestEval.score) {
        bestEval = ev
        best = pool[i]
      }
    }

    const mult = sl.cat === 'Ring' ? 2 : 1
    for (const st of best.stats) {
      const k = st.labelPt
      runeTotals[k] = Number(((runeTotals[k] ?? 0) + st.value * mult).toFixed(1))
      const low = st.labelPt.toLowerCase()
      if (low.includes('bônus de dano') && low.includes('chefe')) {
        runeBossBonusDmg += st.value * mult
      } else if (low.includes('bônus de dano') || st.appKey === 'bonusDmg') {
        runeBonusDmg += st.value * mult
      }
    }

    runeSynergies.push({
      slotLabelPt: sl.labelPt,
      slotLabelEn: sl.labelEn,
      category: sl.cat,
      colors: best.colors,
      dpsGainPct: Number((bestEval.dpsGainPct * mult).toFixed(2)),
      stats: best.stats.map((st) => ({
        labelPt: st.labelPt,
        value: st.value,
        isPct: st.isPct,
        appKey: st.appKey,
        symbol: st.symbol,
      })),
    })
  }

  // 5. Artefatos (4p + 2p) & Consumíveis oficiais
  const artifactAdvice: ArtifactSetAdvice =
    focus === 'bonusDmg'
      ? {
          set4Pt: 'Ser Imortal (4/6)',
          set4En: 'Deathless One (4/6)',
          set4EffectPt: '2p: +10% Penetração de Bloqueio · 4p: +24 Bônus de Dano (+16 nas peças = +40 BD)',
          set4EffectEn: '2pc: +10% Block Penetration · 4pc: +24 Bonus Damage (+16 piece stats = +40 BD)',
          set2Pt: 'Fera Abissal ou Protetor das Terras Selvagens (2/6)',
          set2En: 'Abyssal Beast or Wildlands Protector (2/6)',
          set2EffectPt: '2p: +100 Acerto (PvE) ou +100 Evasão (PvP)',
          set2EffectEn: '2pc: +100 Hit Chance (PvE) or +100 Evasion (PvP)',
          bonusDmgGain: 40,
          currentPresetName: params.artifactPreset?.name,
        }
      : focus === 'pvpDef'
        ? {
            set4Pt: 'Protetor das Terras Selvagens (4/6)',
            set4En: 'Wildlands Protector (4/6)',
            set4EffectPt: '2p: +100 Evasão · 4p: Sobrevivência e mitigação PvP',
            set4EffectEn: '2pc: +100 Evasion · 4pc: PvP survivability & mitigation',
            set2Pt: 'Fera Abissal (2/6)',
            set2En: 'Abyssal Beast (2/6)',
            set2EffectPt: '2p: +100 Acerto',
            set2EffectEn: '2pc: +100 Hit Chance',
            bonusDmgGain: 0,
            currentPresetName: params.artifactPreset?.name,
          }
        : {
            set4Pt: 'Fera do Caos / Caçador de Sombras (4/6)',
            set4En: 'Chaos Harbinger / Shadow Hunter (4/6)',
            set4EffectPt: 'Foco em Dano Crítico / Ataque Pesado e amplificação de burst PvE',
            set4EffectEn: 'Focused on Crit Damage / Heavy Attack and PvE burst scaling',
            set2Pt: 'Ser Imortal (2/6)',
            set2En: 'Deathless One (2/6)',
            set2EffectPt: '2p: +10% Penetração de Bloqueio',
            set2EffectEn: '2pc: +10% Block Penetration',
            bonusDmgGain: 0,
            currentPresetName: params.artifactPreset?.name,
          }

  const foodKeywords =
    focus === 'bonusDmg'
      ? /bônus de dano|escorpi|frutos do mar|banquete|cogumelo|bonus damage|scorpion|feast/i
      : focus === 'heavy'
        ? /ataque pesado|heavy|banquete|chefe|boss/i
        : /cr[ií]tic|banquete|chefe|boss|velocidade/i

  const consumables: ConsumableAdvice[] = consumablesCatalog.items
    .filter((it) => it.category === 'food' && foodKeywords.test(`${it.namePt} ${it.nameEn} ${it.descriptionPt ?? ''}`))
    .slice(0, 4)
    .map((it) => ({
      namePt: it.namePt,
      nameEn: it.nameEn,
      categoryPt: it.categoryPt,
      descPt: (it.descriptionPt ?? '').slice(0, 140),
    }))

  const fromGear = Math.round(result.stats.bonusDmg ?? 0)
  const totalFlat = fromGear + heroicBonusDmgTotal + runeBonusDmg + resonanceBonusDmg + artifactAdvice.bonusDmgGain
  const totalVsBoss = totalFlat + runeBossBonusDmg

  // 6. Loop Fechado: mede incrementalmente cada camada (Peças → +Runas → +Artefatos/Heroicos → +Passivas → +Comida)
  //    para exibir o DPS Final unificado e o gráfico de barra empilhada horizontal!
  const targetTypeV3 = focus === 'pvpDef' ? 'pvp' : 'dummy'
  const simOptsV3 = {
    weaponMain,
    weaponOff,
    skillCores: result.skillCores,
    targetType: targetTypeV3 as 'pvp' | 'dummy',
  }

  const baseCleanStats = {
    ...result.stats,
    dmgBuffPct: result.stats.dmgBuffPct === 120 ? 0 : (result.stats.dmgBuffPct ?? 0),
    monsterDmgBoostPct: result.stats.monsterDmgBoostPct === 120 ? 0 : (result.stats.monsterDmgBoostPct ?? 0),
  }
  const gearOnlySim = simulateApl60s(baseCleanStats, simOptsV3)

  const fullStats = { ...baseCleanStats }
  // Camada A: Runas & Sinergias recomendadas
  for (const rs of runeSynergies) {
    const mult = rs.category === 'Ring' ? 2 : 1
    for (const st of rs.stats) {
      const v = st.value * mult
      const low = st.labelPt.toLowerCase()
      const k = st.appKey
      if (k === 'bonusDmg' || low.includes('bônus de dano')) {
        fullStats.bonusDmg = (fullStats.bonusDmg ?? 0) + v
      } else if (k === 'attackSpeedPct') {
        fullStats.attackSpeedPct = Math.min(150, (fullStats.attackSpeedPct ?? 0) + v)
      } else if (k === 'cdrPct') {
        fullStats.cdrPct = Math.min(120, (fullStats.cdrPct ?? 0) + v)
      } else if (k === 'critHitChance') {
        fullStats.critHitChance = (fullStats.critHitChance ?? 0) + v
      } else if (k === 'critDmgPct') {
        fullStats.critDmgPct = (fullStats.critDmgPct ?? 0) + v
      } else if (k === 'heavyAttackChance') {
        fullStats.heavyAttackChance = (fullStats.heavyAttackChance ?? 0) + v
      } else if (k === 'heavyAttackDmgComp') {
        fullStats.heavyAttackDmgComp = (fullStats.heavyAttackDmgComp ?? 0) + v
      } else if (k === 'attrDEX') {
        fullStats.critHitChance = (fullStats.critHitChance ?? 0) + v * 5
        fullStats.maxWeaponDmg = (fullStats.maxWeaponDmg ?? 0) + v * 2
        fullStats.attackSpeedPct = Math.min(150, (fullStats.attackSpeedPct ?? 0) + v * 0.25)
      } else if (k === 'attrSTR') {
        fullStats.minWeaponDmg = (fullStats.minWeaponDmg ?? 0) + v * 1.5
        fullStats.maxWeaponDmg = (fullStats.maxWeaponDmg ?? 0) + v * 1.5
        fullStats.heavyAttackChance = (fullStats.heavyAttackChance ?? 0) + v * 15
      } else if (k === 'attrWIS') {
        fullStats.minWeaponDmg = (fullStats.minWeaponDmg ?? 0) + v * 1.5
        fullStats.maxWeaponDmg = (fullStats.maxWeaponDmg ?? 0) + v * 1.5
        fullStats.cdrPct = Math.min(120, (fullStats.cdrPct ?? 0) + v * 0.25)
      } else if (k === 'attrPER') {
        fullStats.minWeaponDmg = (fullStats.minWeaponDmg ?? 0) + v * 1.5
        fullStats.maxWeaponDmg = (fullStats.maxWeaponDmg ?? 0) + v * 1.5
      }
    }
  }
  const afterRunesDps = simulateApl60s(fullStats, simOptsV3).dps

  // Camada B: Efeitos Heroicos + Ressonância + Artefatos 4p
  fullStats.bonusDmg = (fullStats.bonusDmg ?? 0) + heroicBonusDmgTotal + resonanceBonusDmg + artifactAdvice.bonusDmgGain
  if (focus === 'crit' || focus === 'balanced') {
    fullStats.critDmgPct = (fullStats.critDmgPct ?? 0) + 8
    fullStats.critHitChance = (fullStats.critHitChance ?? 0) + 128
  } else if (focus === 'heavy') {
    fullStats.heavyAttackChance = (fullStats.heavyAttackChance ?? 0) + 128
    fullStats.heavyAttackDmgComp = (fullStats.heavyAttackDmgComp ?? 0) + 8
  }
  const afterArtifactsDps = simulateApl60s(fullStats, simOptsV3).dps

  // Camada C: 8 Habilidades Passivas da barra
  const { totalDeltas: passiveDeltas, grants: passiveGrants } = evaluatePassiveSkillStats(skillsBar.passiveSkillIds)
  const consumableApplied = getConsumablePresetV3(params.consumablePresetId)
  const applyExtraDeltas = (deltas: Partial<typeof fullStats>) => {
    for (const [k, v] of Object.entries(deltas)) {
      if (typeof v !== 'number' || v === 0) continue
      const sk = k as keyof typeof fullStats
      if (sk === 'attackSpeedPct') {
        fullStats.attackSpeedPct = Math.min(150, (fullStats.attackSpeedPct ?? 0) + v)
      } else if (sk === 'cdrPct') {
        fullStats.cdrPct = Math.min(120, (fullStats.cdrPct ?? 0) + v)
      } else if (sk === 'offHandChancePct') {
        fullStats.offHandChancePct = Math.min(100, (fullStats.offHandChancePct ?? 0) + v)
      } else if (sk in fullStats) {
        fullStats[sk] = Number((((fullStats[sk] as number) || 0) + v).toFixed(2))
      }
    }
  }
  applyExtraDeltas(passiveDeltas)
  const afterPassivesDps = simulateApl60s(fullStats, simOptsV3).dps

  // Camada D: Comida / Consumível
  applyExtraDeltas(consumableApplied.deltas)
  const fullBuildSim = simulateApl60s(fullStats, simOptsV3)
  const fullBuildMc = simulateAplMonteCarlo(fullStats, simOptsV3, 200)

  const gainPct = gearOnlySim.dps > 0 ? ((fullBuildSim.dps - gearOnlySim.dps) / gearOnlySim.dps) * 100 : 0
  // Se o resultado principal estiver ancorado em um Pull Real (Modo Híbrido), projeta na mesma régua do Pull!
  const anchorScale =
    result.timelineSim && result.timelineSim.dps > 0 && gearOnlySim.dps > 0
      ? result.timelineSim.dps / gearOnlySim.dps
      : 1

  const rawGear = Math.max(0, gearOnlySim.dps) * anchorScale
  const rawRunes = Math.max(0, afterRunesDps - gearOnlySim.dps) * anchorScale
  const rawArt = Math.max(0, afterArtifactsDps - afterRunesDps) * anchorScale
  const rawPass = Math.max(0, afterPassivesDps - afterArtifactsDps) * anchorScale
  const rawFood = Math.max(0, fullBuildSim.dps - afterPassivesDps) * anchorScale
  const totalStacked = Math.max(1, rawGear + rawRunes + rawArt + rawPass + rawFood)

  const layerBreakdown = [
    { id: 'gear' as const, labelPt: '15 Peças + Chassi', labelEn: '15 Gear + Base', dpsDelta: rawGear, sharePct: (rawGear / totalStacked) * 100, color: '#38bdf8' },
    { id: 'runes' as const, labelPt: 'Runas & Sinergias', labelEn: 'Runes & Synergies', dpsDelta: rawRunes, sharePct: (rawRunes / totalStacked) * 100, color: '#c084fc' },
    { id: 'artifacts' as const, labelPt: 'Artefatos & Heroicos', labelEn: 'Artifacts & Heroics', dpsDelta: rawArt, sharePct: (rawArt / totalStacked) * 100, color: '#f0cc55' },
    { id: 'passives' as const, labelPt: '8 Passivas', labelEn: '8 Passives', dpsDelta: rawPass, sharePct: (rawPass / totalStacked) * 100, color: '#3dd68c' },
    { id: 'food' as const, labelPt: 'Comida', labelEn: 'Food', dpsDelta: rawFood, sharePct: (rawFood / totalStacked) * 100, color: '#fb923c' },
  ].filter((l) => l.dpsDelta > 1)

  return {
    focus,
    focusLabelPt: focusLabels[focus][0],
    focusLabelEn: focusLabels[focus][1],
    heroicAdvice,
    resonanceAdvice,
    skillsBar,
    skillsAnalysis,
    masteries,
    runeSynergies,
    runeTotals,
    artifactAdvice,
    consumables,
    projectedBonusDmg: {
      fromGear,
      fromHeroics: heroicBonusDmgTotal,
      fromRuneSynergies: runeBonusDmg,
      fromBossRuneSynergies: runeBossBonusDmg,
      fromResonance: resonanceBonusDmg,
      fromArtifacts: artifactAdvice.bonusDmgGain,
      totalFlat,
      totalVsBoss,
    },
    projectedFullBuild: {
      gearOnlyDps: gearOnlySim.dps * anchorScale,
      fullBuildDps: fullBuildSim.dps * anchorScale,
      fullBuildP10: fullBuildMc.dpsP10 * anchorScale,
      fullBuildP90: fullBuildMc.dpsP90 * anchorScale,
      gainPct: Number(gainPct.toFixed(2)),
      projectedCrit: Math.round((fullStats.critHitChance ?? 0) + (fullStats.bossCritChance ?? 0)),
      projectedCritDmgPct: Number((fullStats.critDmgPct ?? 0).toFixed(1)),
      projectedHeavy: Math.round((fullStats.heavyAttackChance ?? 0) + (fullStats.bossHeavyChance ?? 0)),
      projectedBonusDmg: Math.round(fullStats.bonusDmg ?? 0),
      projectedAttackSpeedPct: Number((fullStats.attackSpeedPct ?? 0).toFixed(1)),
      projectedCdrPct: Number((fullStats.cdrPct ?? 0).toFixed(1)),
      projectedOffHandPct: Number((fullStats.offHandChancePct ?? 0).toFixed(1)),
      passiveGrants,
      consumableApplied,
      layerBreakdown,
    },
  }
}

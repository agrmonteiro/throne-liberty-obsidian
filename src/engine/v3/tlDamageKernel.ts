/**
 * Tier2 Command Lab — Engine v3: Kernel Físico Único (tlDamageKernel.ts)
 *
 * Fonte única da verdade física validada contra >50.000 eventos reais de combate:
 *  - pCrit   = max(0, (crit - end) / (crit - end + 1000))   [0 para DoTs puros]
 *  - pGlance = max(0, (end - crit) / (end - crit + 1000))   [0 para DoTs puros]
 *  - pHeavy  = max(0, (heavy - heavyEv) / (heavy - heavyEv + 1000)) [0 para DoTs]
 *  - Species Boost soma linearmente em min/max da arma
 *  - Skill Damage Boost é LINEAR: 1 + net/1000 (ou 1/(1+|net|/1000) se < 0)
 *  - Defesa: defMult = 1 - targetDef / (targetDef + 2500) [Dummy=500, Boss=1200, PvP=3000]
 *  - Heavy Multiplier: 2.0 + heavyAttackDmgComp / 100 (normalizando base 100 de live snapshots)
 *  - Bonus Damage: max(0, bonusDmg - targetDmgRed) * hits * (1 + ohChance) * E[Heavy]
 *
 * Também expõe o modelo analítico ultra-rápido M06 (pré-filtro do BiS em ~0,001 ms/eval).
 */

import type { BuildStats } from '../types'

export const TL_DR = 1000
export const TL_DEF_DR = 2500

export type TargetTypeV3 = 'dummy' | 'boss' | 'pvp'

export const TARGET_DEFENSE_DEFAULTS: Record<TargetTypeV3, number> = {
  dummy: 500,
  boss: 1200,
  pvp: 3000,
}

export interface TargetProfileV3 {
  type: TargetTypeV3
  defense: number
  endurance: number
  heavyEvasion: number
  skillDmgResist: number
  damageReduction: number
  evasion: number
}

export function defaultTargetProfile(type: TargetTypeV3 = 'dummy', overrideDefense?: number): TargetProfileV3 {
  return {
    type,
    defense: overrideDefense != null && overrideDefense >= 0 ? overrideDefense : TARGET_DEFENSE_DEFAULTS[type],
    endurance: type === 'pvp' ? 1400 : 0,
    heavyEvasion: type === 'pvp' ? 600 : 0,
    skillDmgResist: type === 'pvp' ? 300 : 0,
    damageReduction: type === 'pvp' ? 60 : 0,
    evasion: 0,
  }
}

export interface HitSpecV3 {
  skillPct: number
  skillFlat: number
  hits?: number
  canCrit?: boolean
  canHeavy?: boolean
  offhandEligible?: boolean
  extraMult?: number
}

export interface ExpectedHitBreakdown {
  expectedDamage: number
  pCrit: number
  pGlancing: number
  pHeavy: number
  hitMult: number
  directComponent: number
  bonusComponent: number
}

/**
 * Normaliza `kDoubleDamageDealtModifier` de live snapshots (onde a base 100 vem somada, ex.: 129.4 → 29.4%).
 */
export function normalizeHeavyDmgComp(raw: number, fromLiveSnapshot = false): number {
  if (!Number.isFinite(raw)) return 0
  if (fromLiveSnapshot && raw >= 95) return Math.max(0, raw - 100)
  return Math.max(0, raw)
}

export function effectiveCastSecV3(baseCastSec: number, attackSpeedPct: number, minCast = 0.22): number {
  const capped = Math.min(150, Math.max(0, attackSpeedPct || 0))
  return Math.max(minCast, baseCastSec / (1 + capped / 100))
}

export function effectiveCooldownSecV3(baseCdSec: number, cdrPct: number): number {
  if (baseCdSec <= 0) return 0
  const capped = Math.min(120, Math.max(0, cdrPct || 0))
  return baseCdSec / (1 + capped / 100)
}

export function calcHitExpected(
  stats: BuildStats,
  spec: HitSpecV3,
  target: TargetProfileV3 = defaultTargetProfile('dummy'),
): ExpectedHitBreakdown {
  const canCrit = spec.canCrit !== false
  const canHeavy = spec.canHeavy !== false
  const hits = Math.max(1, spec.hits ?? 1)
  const extraMult = spec.extraMult ?? 1.0

  const totalCrit = (stats.critHitChance || 0) + (stats.bossCritChance || 0)
  const totalHeavy = (stats.heavyAttackChance || 0) + (stats.bossHeavyChance || 0)

  const effCrit = totalCrit - target.endurance
  const pCrit = canCrit && effCrit > 0 ? effCrit / (effCrit + TL_DR) : 0
  const pGlancing = canCrit && effCrit < 0 ? (-effCrit) / (-effCrit + TL_DR) : 0
  const pNormal = Math.max(0, 1 - pCrit - pGlancing)

  const effHeavy = totalHeavy - target.heavyEvasion
  const pHeavy = canHeavy && effHeavy > 0 ? effHeavy / (effHeavy + TL_DR) : 0

  const hitDiff = target.evasion - (stats.hitChance || 0)
  const pMiss = target.evasion > 0 && hitDiff > 0 ? Math.min(0.95, hitDiff / (hitDiff + TL_DR)) : 0
  const hitMult = 1 - pMiss

  const speciesFlat = Math.max(0, stats.speciesDmgBoost || 0)
  const wMin = Math.max(0, (stats.minWeaponDmg || 0) + speciesFlat)
  const wMax = Math.max(wMin, (stats.maxWeaponDmg || 0) + speciesFlat)
  const wAvg = (wMin + wMax) / 2

  const pct = (spec.skillPct || 0) / 100
  const flat = spec.skillFlat || 0
  const bMin = wMin * pct + flat
  const bNorm = wAvg * pct + flat
  const bCrit = wMax * pct + flat

  const defMult = target.defense > 0 ? 1 - target.defense / (target.defense + TL_DEF_DR) : 1
  const netSdb = (stats.skillDmgBoost || 0) - target.skillDmgResist
  const sdbMult = netSdb >= 0 ? 1 + netSdb / TL_DR : 1 / (1 + Math.abs(netSdb) / TL_DR)
  // Ignora placeholders legados (120%) da calculadora 1-skill v1 presentes em builds antigas
  const rawMonster = (stats.monsterDmgBoostPct || 0) >= 120 ? (stats.monsterDmgBoostPct || 0) - 120 : Math.max(0, stats.monsterDmgBoostPct || 0)
  const rawDmgBuff = (stats.dmgBuffPct || 0) >= 120 ? (stats.dmgBuffPct || 0) - 120 : (stats.dmgBuffPct || 0)
  const monsterMult = target.type === 'pvp' ? 1 : 1 + rawMonster / 100
  const dmgBuff = 1 + rawDmgBuff / 100

  const critDmgMult = 1 + Math.max(0, stats.critDmgPct || 0) / 100
  const heavyMult = 2.0 + Math.max(0, stats.heavyAttackDmgComp || 0) / 100

  const ohChance = spec.offhandEligible
    ? Math.max(0, Math.min(1, (stats.offHandChancePct || 0) / 100))
    : 0
  const ohRatio = stats.offHandDmgRatio ?? 0.65
  const ohMult = 1 + ohChance * ohRatio

  const gMult = defMult * sdbMult * monsterMult * dmgBuff * extraMult * ohMult * hitMult
  const eBase = (pGlancing * bMin + pNormal * bNorm + pCrit * bCrit * critDmgMult) * gMult
  const eHeavyFactor = 1 - pHeavy + pHeavy * heavyMult

  const netBonus = Math.max(0, (stats.bonusDmg || 0) - target.damageReduction)
  const bonusComponent = netBonus * hits * (1 + ohChance) * eHeavyFactor * hitMult
  const directComponent = eBase * eHeavyFactor

  return {
    expectedDamage: directComponent + bonusComponent,
    pCrit,
    pGlancing,
    pHeavy,
    hitMult,
    directComponent,
    bonusComponent,
  }
}

/**
 * Amostragem estocástica real de 1 evento de dano (para Monte Carlo).
 */
export function sampleHitStochastic(
  stats: BuildStats,
  spec: HitSpecV3,
  target: TargetProfileV3,
  rng: () => number,
): number {
  const canCrit = spec.canCrit !== false
  const canHeavy = spec.canHeavy !== false
  const hits = Math.max(1, spec.hits ?? 1)
  const extraMult = spec.extraMult ?? 1.0

  const hitDiff = target.evasion - (stats.hitChance || 0)
  if (target.evasion > 0 && hitDiff > 0) {
    const pMiss = Math.min(0.95, hitDiff / (hitDiff + TL_DR))
    if (rng() < pMiss) return 0
  }

  const totalCrit = (stats.critHitChance || 0) + (stats.bossCritChance || 0)
  const totalHeavy = (stats.heavyAttackChance || 0) + (stats.bossHeavyChance || 0)
  const effCrit = totalCrit - target.endurance
  const pCrit = canCrit && effCrit > 0 ? effCrit / (effCrit + TL_DR) : 0
  const pGlancing = canCrit && effCrit < 0 ? (-effCrit) / (-effCrit + TL_DR) : 0
  const effHeavy = totalHeavy - target.heavyEvasion
  const pHeavy = canHeavy && effHeavy > 0 ? effHeavy / (effHeavy + TL_DR) : 0

  const speciesFlat = Math.max(0, stats.speciesDmgBoost || 0)
  const wMin = Math.max(0, (stats.minWeaponDmg || 0) + speciesFlat)
  const wMax = Math.max(wMin, (stats.maxWeaponDmg || 0) + speciesFlat)

  const defMult = target.defense > 0 ? 1 - target.defense / (target.defense + TL_DEF_DR) : 1
  const netSdb = (stats.skillDmgBoost || 0) - target.skillDmgResist
  const sdbMult = netSdb >= 0 ? 1 + netSdb / TL_DR : 1 / (1 + Math.abs(netSdb) / TL_DR)
  // Ignora placeholders legados (120%) da calculadora 1-skill v1 presentes em builds antigas
  const rawMonster = (stats.monsterDmgBoostPct || 0) >= 120 ? (stats.monsterDmgBoostPct || 0) - 120 : Math.max(0, stats.monsterDmgBoostPct || 0)
  const rawDmgBuff = (stats.dmgBuffPct || 0) >= 120 ? (stats.dmgBuffPct || 0) - 120 : (stats.dmgBuffPct || 0)
  const monsterMult = target.type === 'pvp' ? 1 : 1 + rawMonster / 100
  const dmgBuff = 1 + rawDmgBuff / 100
  const critDmgMult = 1 + Math.max(0, stats.critDmgPct || 0) / 100
  const heavyMult = 2.0 + Math.max(0, stats.heavyAttackDmgComp || 0) / 100

  const ohChance = spec.offhandEligible
    ? Math.max(0, Math.min(1, (stats.offHandChancePct || 0) / 100))
    : 0
  const ohRatio = stats.offHandDmgRatio ?? 0.65
  const netBonus = Math.max(0, (stats.bonusDmg || 0) - target.damageReduction)

  const pct = (spec.skillPct || 0) / 100
  const flat = spec.skillFlat || 0
  const gMult = defMult * sdbMult * monsterMult * dmgBuff * extraMult

  // Rola Crit/Heavy/Off-Hand para a skill (ou sub-hits agregados)
  const rCrit = rng()
  let weaponRoll: number
  let cMult = 1.0
  if (rCrit < pCrit) {
    weaponRoll = wMax
    cMult = critDmgMult
  } else if (rCrit < pCrit + pGlancing) {
    weaponRoll = wMin
  } else {
    weaponRoll = wMin + rng() * (wMax - wMin)
  }

  const hMult = rng() < pHeavy ? heavyMult : 1.0
  const ohTriggered = ohChance > 0 && rng() < ohChance
  const ohMult = ohTriggered ? 1 + ohRatio : 1.0
  const effectiveHits = ohTriggered ? hits * 2 : hits

  const base = (weaponRoll * pct + flat) * gMult * cMult * ohMult * hMult
  const bonus = netBonus * effectiveHits * hMult
  return base + bonus
}

// ─── Modelo Analítico Ultra-Rápido M06 (Pré-Filtro do Otimizador BiS) ────────

interface AnalyticalArchParams {
  pct: number
  flat: number
  baseRate: number
  hitsPerSec: number
  dotFrac: number
  offhand: boolean
  buffMult: number
}

const ARCH_M06_PARAMS: Record<string, AnalyticalArchParams> = {
  gauntlet_dagger: { pct: 740, flat: 550, baseRate: 4.3, hitsPerSec: 48.0, dotFrac: 0.13, offhand: true, buffMult: 1.65 },
  gauntlet_crossbow: { pct: 650, flat: 490, baseRate: 3.2, hitsPerSec: 34.0, dotFrac: 0.15, offhand: true, buffMult: 1.62 },
  gauntlet_bow: { pct: 760, flat: 560, baseRate: 2.6, hitsPerSec: 22.0, dotFrac: 0.12, offhand: true, buffMult: 1.60 },
  bow_wand: { pct: 740, flat: 560, baseRate: 1.35, hitsPerSec: 7.5, dotFrac: 0.25, offhand: false, buffMult: 1.55 },
  staff_wand: { pct: 820, flat: 620, baseRate: 1.65, hitsPerSec: 10.5, dotFrac: 0.28, offhand: false, buffMult: 1.70 },
  bow_crossbow: { pct: 560, flat: 420, baseRate: 2.3, hitsPerSec: 18.0, dotFrac: 0.12, offhand: true, buffMult: 1.50 },
  crossbow_dagger: { pct: 590, flat: 440, baseRate: 2.6, hitsPerSec: 22.0, dotFrac: 0.14, offhand: true, buffMult: 1.55 },
  crossbow_wand: { pct: 640, flat: 480, baseRate: 2.4, hitsPerSec: 24.0, dotFrac: 0.22, offhand: true, buffMult: 1.62 },
  bow_staff: { pct: 780, flat: 590, baseRate: 1.55, hitsPerSec: 9.5, dotFrac: 0.18, offhand: false, buffMult: 1.58 },
  bow_dagger: { pct: 720, flat: 540, baseRate: 1.7, hitsPerSec: 12.0, dotFrac: 0.14, offhand: true, buffMult: 1.55 },
  gs_bow: { pct: 840, flat: 620, baseRate: 1.65, hitsPerSec: 10.0, dotFrac: 0.08, offhand: false, buffMult: 1.56 },
  gs_dagger: { pct: 860, flat: 640, baseRate: 1.65, hitsPerSec: 13.0, dotFrac: 0.10, offhand: true, buffMult: 1.58 },
  spear_dagger: { pct: 760, flat: 560, baseRate: 2.1, hitsPerSec: 18.0, dotFrac: 0.14, offhand: true, buffMult: 1.58 },
  staff_dagger: { pct: 800, flat: 600, baseRate: 1.75, hitsPerSec: 14.0, dotFrac: 0.16, offhand: true, buffMult: 1.60 },
  sns_gs: { pct: 760, flat: 570, baseRate: 1.35, hitsPerSec: 7.5, dotFrac: 0.08, offhand: false, buffMult: 1.40 },
  default: { pct: 700, flat: 520, baseRate: 1.65, hitsPerSec: 11.0, dotFrac: 0.15, offhand: false, buffMult: 1.52 },
}

export function resolveArchetypeKeyV3(weaponMain?: string, weaponOff?: string): string {
  const pair = new Set([weaponMain || '', weaponOff || ''].filter(Boolean))
  if (pair.has('Gauntlet') && pair.has('Dagger')) return 'gauntlet_dagger'
  if (pair.has('Gauntlet') && pair.has('Crossbow')) return 'gauntlet_crossbow'
  if (pair.has('Gauntlet') && pair.has('Bow')) return 'gauntlet_bow'
  if (pair.has('Bow') && pair.has('Wand')) return 'bow_wand'
  if (pair.has('Staff') && pair.has('Wand')) return 'staff_wand'
  if (pair.has('Bow') && pair.has('Crossbow')) return 'bow_crossbow'
  if (pair.has('Crossbow') && pair.has('Dagger')) return 'crossbow_dagger'
  if (pair.has('Crossbow') && pair.has('Wand')) return 'crossbow_wand'
  if (pair.has('Bow') && pair.has('Staff')) return 'bow_staff'
  if (pair.has('Bow') && pair.has('Dagger')) return 'bow_dagger'
  if (pair.has('Sword2h') && pair.has('Bow')) return 'gs_bow'
  if (pair.has('Sword2h') && pair.has('Dagger')) return 'gs_dagger'
  if (pair.has('Spear') && pair.has('Dagger')) return 'spear_dagger'
  if (pair.has('Staff') && pair.has('Dagger')) return 'staff_dagger'
  if (pair.has('Sword') && pair.has('Sword2h')) return 'sns_gs'
  return 'default'
}

/**
 * M06 — Pré-filtro analítico ultra-rápido (~0,001 ms) com separação Direct vs DoT.
 * Validado no Grande Torneio com 82,2 pts (menor MAPE Global: 28,4%, 100% Sanidade).
 */
export function estimateDpsFastM06(
  stats: BuildStats,
  weaponMain?: string,
  weaponOff?: string,
  targetType: TargetTypeV3 = 'dummy',
): number {
  const arch = resolveArchetypeKeyV3(weaponMain, weaponOff)
  const p = ARCH_M06_PARAMS[arch] ?? ARCH_M06_PARAMS.default
  const target = defaultTargetProfile(targetType)

  const aspdM = Math.pow(1 + Math.min(150, Math.max(0, stats.attackSpeedPct || 0)) / 100, 0.65)
  const cdrM = Math.pow(1 + Math.min(120, Math.max(0, stats.cdrPct || 0)) / 100, 0.55)
  const rate = p.baseRate * (0.55 * aspdM + 0.45 * cdrM) * 1.18

  const dirHits = ((1 - p.dotFrac) * p.hitsPerSec) / Math.max(1, rate)
  const dotHits = (p.dotFrac * p.hitsPerSec) / Math.max(1, rate)

  const dirD = calcHitExpected(
    stats,
    {
      skillPct: p.pct,
      skillFlat: p.flat,
      hits: dirHits,
      canCrit: true,
      canHeavy: true,
      offhandEligible: p.offhand,
      extraMult: p.buffMult,
    },
    target,
  ).expectedDamage

  const dotD = calcHitExpected(
    stats,
    {
      skillPct: p.pct * 0.45,
      skillFlat: p.flat * 0.45,
      hits: dotHits,
      canCrit: false,
      canHeavy: false,
      offhandEligible: false,
      extraMult: p.buffMult,
    },
    target,
  ).expectedDamage

  return (dirD * (1 - p.dotFrac) + dotD * p.dotFrac) * rate
}

/**
 * Upgrade Analysis Engine — compara uma build candidata contra uma build base
 * para apoiar decisões de upgrade (DPS real com CDR/AS, dano por cast, 60s,
 * deltas de atributos e decomposição de impacto por stat).
 */

import {
  calcAverageDPS,
  calcModifiers,
  calcResult,
  calcTrueDps,
  critChanceFromStat,
  heavyChanceFromStat,
} from './calculator'
import type { Build, BuildStats, DamageResult } from './types'

export type ComparisonMetric = 'trueDps' | 'avgDamage' | 'totalDmg60s'

export interface StatDiffRow {
  key: keyof BuildStats
  label: string
  unit: '' | '%'
  before: number
  after: number
  delta: number
  /** Ganho/perda isolado estimado no DPS real ao aplicar apenas este stat sobre a base */
  isolatedTrueDpsPct: number
}

export interface UpgradeComparison {
  baseResult: DamageResult
  candidateResult: DamageResult
  effectiveStats: BuildStats
  equalizedContext: boolean
  contextMismatches: string[]
  trueDpsDelta: number
  trueDpsDeltaPct: number
  avgDamageDelta: number
  avgDamageDeltaPct: number
  dmg60sDelta: number
  dmg60sDeltaPct: number
  maxCritDelta: number
  maxCritDeltaPct: number
  verdict: 'upgrade' | 'neutral' | 'downgrade'
  statDiffs: StatDiffRow[]
  topGains: StatDiffRow[]
  topLosses: StatDiffRow[]
}

export const OFFENSIVE_STAT_META: Array<{
  key: keyof BuildStats
  label: string
  unit: '' | '%'
}> = [
  { key: 'minWeaponDmg',       label: 'Min Weapon Dmg',      unit: ''  },
  { key: 'maxWeaponDmg',       label: 'Max Weapon Dmg',      unit: ''  },
  { key: 'critHitChance',      label: 'Crit Hit Chance',     unit: ''  },
  { key: 'bossCritChance',     label: 'Boss Crit Chance',    unit: ''  },
  { key: 'heavyAttackChance',  label: 'Heavy Attack Chance', unit: ''  },
  { key: 'bossHeavyChance',    label: 'Boss Heavy Chance',   unit: ''  },
  { key: 'critDmgPct',         label: 'Crit Damage',         unit: '%' },
  { key: 'heavyAttackDmgComp', label: 'Heavy Dmg Compl.',    unit: '%' },
  { key: 'skillDmgBoost',      label: 'Skill Dmg Boost',     unit: ''  },
  { key: 'speciesDmgBoost',    label: 'Species Boost',       unit: ''  },
  { key: 'bonusDmg',           label: 'Bonus Damage',        unit: ''  },
  { key: 'cdrPct',             label: 'Cooldown Speed',      unit: '%' },
  { key: 'attackSpeedPct',     label: 'Attack Speed',        unit: '%' },
]

const CONTEXT_FIELDS: Array<{ key: keyof BuildStats; label: string }> = [
  { key: 'skillBaseDamagePct', label: 'Skill Base Dmg %' },
  { key: 'skillBonusBaseDmg',  label: 'Skill Bonus Dmg'  },
  { key: 'skillCooldown',      label: 'Cooldown Base'    },
  { key: 'skillCastTime',      label: 'Tempo de Cast'    },
  { key: 'monsterDmgBoostPct', label: 'Monster Dmg %'    },
  { key: 'dmgBuffPct',         label: 'Damage Buff %'    },
  { key: 'targetDefense',      label: 'Defesa do Alvo'   },
  { key: 'targetEvasion',      label: 'Esquiva do Alvo'  },
  { key: 'targetEndurance',    label: 'Endurance do Alvo' },
]

const EPSILON = 1e-6

function pctDelta(before: number, after: number): number {
  if (before <= 0) return after > 0 ? 100 : 0
  return ((after - before) / before) * 100
}

/** Detecta quais parâmetros de skill/buff/alvo diferem entre duas builds. */
export function findContextMismatches(base: BuildStats, candidate: BuildStats): string[] {
  const mismatches: string[] = []
  for (const field of CONTEXT_FIELDS) {
    if (Math.abs((base[field.key] ?? 0) - (candidate[field.key] ?? 0)) > EPSILON) {
      mismatches.push(field.label)
    }
  }
  return mismatches
}

/**
 * Retorna os stats da candidata com os parâmetros de skill/buff/alvo equalizados
 * pelos da build base, garantindo comparação justa entre equipamentos/builds.
 */
export function equalizeStatsContext(base: BuildStats, candidate: BuildStats): BuildStats {
  return {
    ...candidate,
    skillBaseDamagePct: base.skillBaseDamagePct,
    skillBonusBaseDmg:  base.skillBonusBaseDmg,
    skillCooldown:      base.skillCooldown,
    skillCastTime:      base.skillCastTime,
    monsterDmgBoostPct: base.monsterDmgBoostPct,
    dmgBuffPct:         base.dmgBuffPct,
    targetDefense:      base.targetDefense,
    targetEvasion:      base.targetEvasion,
    targetEndurance:    base.targetEndurance,
  }
}

/** Retorna chance efetiva de crítico (incluindo bônus vs boss e descontando endurance). */
export function effectiveCritChancePct(stats: BuildStats): number {
  const totalCrit = (stats.critHitChance ?? 0) + (stats.bossCritChance ?? 0)
  return critChanceFromStat(totalCrit, stats.targetEndurance ?? 0) * 100
}

/** Retorna chance efetiva de ataque pesado (incluindo bônus vs boss). */
export function effectiveHeavyChancePct(stats: BuildStats): number {
  const totalHeavy = (stats.heavyAttackChance ?? 0) + (stats.bossHeavyChance ?? 0)
  return heavyChanceFromStat(totalHeavy) * 100
}

/**
 * Compara uma build candidata contra uma build base, calculando:
 * - deltas de DPS real (com CDR e Attack Speed), Dano por Cast e Dano em 60s
 * - diferenças de cada stat ofensivo
 * - contribuição isolada de cada stat alterado no DPS real
 */
export function compareStatsForUpgrade(
  baseStats: BuildStats,
  candidateStats: BuildStats,
  options: { equalizeContext?: boolean } = {},
): UpgradeComparison {
  const equalizeContext = options.equalizeContext ?? false
  const contextMismatches = findContextMismatches(baseStats, candidateStats)
  const effectiveStats = equalizeContext
    ? equalizeStatsContext(baseStats, candidateStats)
    : candidateStats

  const baseAvg = calcAverageDPS(baseStats)
  const baseResult = calcResult(baseStats, baseAvg)
  const candidateResult = calcResult(effectiveStats, baseAvg)

  const baseTrueDps = calcTrueDps(baseStats)
  const candTrueDps = calcTrueDps(effectiveStats)
  const baseMaxCrit = calcModifiers(baseStats).maxCrit
  const candMaxCrit = calcModifiers(effectiveStats).maxCrit

  const trueDpsDelta = candTrueDps - baseTrueDps
  const trueDpsDeltaPct = pctDelta(baseTrueDps, candTrueDps)
  const avgDamageDelta = candidateResult.avgDamage - baseResult.avgDamage
  const avgDamageDeltaPct = pctDelta(baseResult.avgDamage, candidateResult.avgDamage)
  const dmg60sDelta = candidateResult.totalDmg60s - baseResult.totalDmg60s
  const dmg60sDeltaPct = pctDelta(baseResult.totalDmg60s, candidateResult.totalDmg60s)
  const maxCritDelta = candMaxCrit - baseMaxCrit
  const maxCritDeltaPct = pctDelta(baseMaxCrit, candMaxCrit)

  const statDiffs: StatDiffRow[] = []
  for (const meta of OFFENSIVE_STAT_META) {
    const before = baseStats[meta.key] ?? 0
    const after = effectiveStats[meta.key] ?? 0
    const delta = Number((after - before).toFixed(4))
    if (Math.abs(delta) <= EPSILON) continue

    const singleModified: BuildStats = { ...baseStats, [meta.key]: after }
    const singleTrueDps = calcTrueDps(singleModified)
    const isolatedTrueDpsPct = pctDelta(baseTrueDps, singleTrueDps)

    statDiffs.push({
      key: meta.key,
      label: meta.label,
      unit: meta.unit,
      before,
      after,
      delta,
      isolatedTrueDpsPct,
    })
  }

  const topGains = [...statDiffs]
    .filter((row) => row.isolatedTrueDpsPct > 0.01)
    .sort((a, b) => b.isolatedTrueDpsPct - a.isolatedTrueDpsPct)
    .slice(0, 3)

  const topLosses = [...statDiffs]
    .filter((row) => row.isolatedTrueDpsPct < -0.01)
    .sort((a, b) => a.isolatedTrueDpsPct - b.isolatedTrueDpsPct)
    .slice(0, 3)

  const verdict: UpgradeComparison['verdict'] =
    trueDpsDeltaPct > 0.15 ? 'upgrade' :
    trueDpsDeltaPct < -0.15 ? 'downgrade' :
    'neutral'

  return {
    baseResult,
    candidateResult,
    effectiveStats,
    equalizedContext: equalizeContext && contextMismatches.length > 0,
    contextMismatches,
    trueDpsDelta,
    trueDpsDeltaPct,
    avgDamageDelta,
    avgDamageDeltaPct,
    dmg60sDelta,
    dmg60sDeltaPct,
    maxCritDelta,
    maxCritDeltaPct,
    verdict,
    statDiffs,
    topGains,
    topLosses,
  }
}

export function compareBuildsForUpgrade(
  baseBuild: Build,
  candidateBuild: Build,
  options: { equalizeContext?: boolean } = {},
): UpgradeComparison {
  return compareStatsForUpgrade(baseBuild.stats, candidateBuild.stats, options)
}

export function metricValue(stats: BuildStats, metric: ComparisonMetric): number {
  const res = calcResult(stats, 0)
  if (metric === 'trueDps') return res.trueDps
  if (metric === 'totalDmg60s') return res.totalDmg60s
  return res.avgDamage
}

// ─── Simulador "E se?" (Peça A × Peça B sobre a Build Base) ────────────────────

export type StatDeltaMap = Partial<Record<keyof BuildStats, number>>

export interface SimulatedUpgrade {
  name: string
  deltas: StatDeltaMap
  stats: BuildStats
  comparison: UpgradeComparison
}

export interface HeadToHeadUpgrade {
  optionA: SimulatedUpgrade
  optionB: SimulatedUpgrade
  winner: 'A' | 'B' | 'tie'
  /** Diferença percentual do vencedor sobre o perdedor em DPS Real */
  marginTrueDpsPct: number
}

/** Aplica deltas (+/-) sobre os stats da Build Base, respeitando limites físicos dos atributos. */
export function applyStatDeltas(base: BuildStats, deltas: StatDeltaMap): BuildStats {
  const next: BuildStats = { ...base }
  for (const meta of OFFENSIVE_STAT_META) {
    const d = deltas[meta.key]
    if (d === undefined || !Number.isFinite(d) || d === 0) continue
    const raw = (base[meta.key] ?? 0) + d
    // heavyAttackDmgComp pode ser negativo (ex: -4.4%); os demais atributos ofensivos são >= 0
    next[meta.key] = meta.key === 'heavyAttackDmgComp' ? Number(raw.toFixed(4)) : Math.max(0, Number(raw.toFixed(4)))
  }
  return next
}

export function simulateUpgradeOption(
  base: BuildStats,
  name: string,
  deltas: StatDeltaMap,
): SimulatedUpgrade {
  const stats = applyStatDeltas(base, deltas)
  const comparison = compareStatsForUpgrade(base, stats, { equalizeContext: false })
  return { name, deltas, stats, comparison }
}

export function compareUpgradeOptions(
  base: BuildStats,
  optionA: { name: string; deltas: StatDeltaMap },
  optionB: { name: string; deltas: StatDeltaMap },
): HeadToHeadUpgrade {
  const simA = simulateUpgradeOption(base, optionA.name, optionA.deltas)
  const simB = simulateUpgradeOption(base, optionB.name, optionB.deltas)
  const dpsA = simA.comparison.candidateResult.trueDps
  const dpsB = simB.comparison.candidateResult.trueDps

  let winner: 'A' | 'B' | 'tie' = 'tie'
  let marginTrueDpsPct = 0
  if (dpsA > 0 || dpsB > 0) {
    const rel = dpsB > 0 ? ((dpsA - dpsB) / dpsB) * 100 : 100
    if (rel > 0.1) {
      winner = 'A'
      marginTrueDpsPct = rel
    } else if (rel < -0.1) {
      winner = 'B'
      marginTrueDpsPct = dpsA > 0 ? ((dpsB - dpsA) / dpsA) * 100 : 100
    }
  }

  return { optionA: simA, optionB: simB, winner, marginTrueDpsPct }
}

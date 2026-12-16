/**
 * Tier2 Command Lab — Engine v3: Otimizador BiS DPS-First + Pareto + 2-opt (bisParetoOptimizer.ts)
 *
 * Resolve os 2 defeitos estruturais do otimizador antigo:
 *  1. Elimina dupla contagem: em PvE, o objetivo é 100% DPS real (APL v3), com requisitos
 *     mínimos aplicados apenas como penalidade de barreira (zero inversão #1 vs #2!).
 *  2. Quebra ótimos locais de 1-opt via busca 2-opt de pares de armadura (para fechar
 *     bônus 2p/4p e realocar Heroico simultaneamente).
 *  3. Calcula gradientes marginais reais (∂DPS/∂stat) para guiar Runas, Maestrias e Heroicos.
 */

import type { BuildStats, SkillCoreSelection } from '../types'
import type { BisConstraints, BisPriorityWeights } from '../arsenalOptimizer'
import type { DefenseStats, GearSlotKey } from '../equipmentCatalog'
import { simulateApl60s, simulateAplMonteCarlo, type AplSimOptions, type MonteCarloSummary } from './aplCombatSim'
import { estimateDpsFastM06, type TargetTypeV3 } from './tlDamageKernel'

export interface MarginalGradientsV3 {
  baseDps: number
  per100CritPct: number
  per10CritDmgPct: number
  per100HeavyPct: number
  per10HeavyDmgPct: number
  per50BonusDmgPct: number
  per10AttackSpeedPct: number
  per10CdrPct: number
  per100SdbPct: number
  per50SpeciesPct: number
  per10DexPct: number
  per10StrPct: number
  per10WisPct: number
  per10PerPct: number
}

export interface ParetoPointV3<T> {
  labelPt: string
  dps: number
  defenseScore: number
  monteCarlo: MonteCarloSummary
  payload: T
}

export function computeDefenseScoreV3(def: DefenseStats, weights: BisPriorityWeights): number {
  return (
    (def.meleeEvasion || 0) * ((weights.meleeEvasion || 0) + (weights.allEvasion || 0)) * 0.15 +
    (def.rangedEvasion || 0) * ((weights.rangedEvasion || 0) + (weights.allEvasion || 0)) * 0.15 +
    (def.magicEvasion || 0) * ((weights.magicEvasion || 0) + (weights.allEvasion || 0)) * 0.15 +
    (def.meleeEndurance || 0) * ((weights.meleeEndurance || 0) + (weights.allEndurance || 0)) * 0.15 +
    (def.rangedEndurance || 0) * ((weights.rangedEndurance || 0) + (weights.allEndurance || 0)) * 0.15 +
    (def.magicEndurance || 0) * ((weights.magicEndurance || 0) + (weights.allEndurance || 0)) * 0.15 +
    (def.heavyEvasion || 0) * (weights.heavyEvasion || 0) * 0.22 +
    (def.damageReduction || 0) * (weights.damageReduction || 0) * 1.4 +
    (def.skillDamageResist || 0) * (weights.skillDamageResist || 0) * 0.28 +
    (def.maxHealth || 0) * (weights.maxHealth || 0) * 0.012
  )
}

export function hasActiveDefenseWeights(weights: BisPriorityWeights): boolean {
  return (
    (weights.meleeEvasion || 0) +
      (weights.rangedEvasion || 0) +
      (weights.magicEvasion || 0) +
      (weights.allEvasion || 0) +
      (weights.meleeEndurance || 0) +
      (weights.rangedEndurance || 0) +
      (weights.magicEndurance || 0) +
      (weights.allEndurance || 0) +
      (weights.heavyEvasion || 0) +
      (weights.damageReduction || 0) +
      (weights.skillDamageResist || 0) +
      (weights.maxHealth || 0) >
    0
  )
}

/**
 * Calcula penalidade de barreira (0 se todas as restrições obrigatórias forem atendidas).
 */
export function computeConstraintPenaltyV3(
  stats: BuildStats,
  attrs: Record<'STR' | 'DEX' | 'WIS' | 'PER' | 'CON', number>,
  blockOffhandPct: number,
  constraints: BisConstraints,
  baseDpsScale: number,
): { metAll: boolean; penalty: number } {
  let deficit = 0
  const critTot = (stats.critHitChance || 0) + (stats.bossCritChance || 0)
  const heavyTot = (stats.heavyAttackChance || 0) + (stats.bossHeavyChance || 0)

  if (constraints.minCrit && critTot < constraints.minCrit) {
    deficit += (constraints.minCrit - critTot) / Math.max(100, constraints.minCrit)
  }
  if (constraints.minHeavy && heavyTot < constraints.minHeavy) {
    deficit += (constraints.minHeavy - heavyTot) / Math.max(100, constraints.minHeavy)
  }
  if (constraints.minAttackSpeedPct && (stats.attackSpeedPct || 0) < constraints.minAttackSpeedPct) {
    deficit += (constraints.minAttackSpeedPct - (stats.attackSpeedPct || 0)) / 30
  }
  if (constraints.minCdrPct && (stats.cdrPct || 0) < constraints.minCdrPct) {
    deficit += (constraints.minCdrPct - (stats.cdrPct || 0)) / 30
  }
  if (constraints.minBlockOffhandPct && blockOffhandPct < constraints.minBlockOffhandPct) {
    deficit += (constraints.minBlockOffhandPct - blockOffhandPct) / 20
  }
  const attrChecks: Array<[keyof typeof attrs, number | undefined]> = [
    ['STR', constraints.minSTR],
    ['DEX', constraints.minDEX],
    ['WIS', constraints.minWIS],
    ['PER', constraints.minPER],
    ['CON', constraints.minCON],
  ]
  for (const [k, minVal] of attrChecks) {
    if (minVal && attrs[k] < minVal) {
      deficit += (minVal - attrs[k]) / 15
    }
  }

  if (deficit <= 0) return { metAll: true, penalty: 0 }
  return { metAll: false, penalty: baseDpsScale * (0.35 + deficit * 0.85) }
}

/**
 * Score DPS-First v3 (sem dupla contagem de Crit/Heavy/Bonus/AS/CDR em PvE!).
 *  - PvE puro: Score = DPS_APL - barreira de restrições.
 *  - PvP / Defensivo: Score = DPS_APL * pesoDps + DefenseScore - barreira.
 */
export function computeDpsFirstScoreV3(params: {
  dpsApl: number
  stats: BuildStats
  attrs: Record<'STR' | 'DEX' | 'WIS' | 'PER' | 'CON', number>
  blockOffhandPct: number
  defense: DefenseStats
  constraints: BisConstraints
  weights: BisPriorityWeights
  coresActiveBonus?: number
}): { score: number; metAll: boolean; defenseScore: number } {
  const { dpsApl, stats, attrs, blockOffhandPct, defense, constraints, weights } = params
  const { metAll, penalty } = computeConstraintPenaltyV3(
    stats,
    attrs,
    blockOffhandPct,
    constraints,
    Math.max(10000, dpsApl),
  )

  const defActive = hasActiveDefenseWeights(weights)
  const defenseScore = defActive ? computeDefenseScoreV3(defense, weights) : 0
  const coreBoost = params.coresActiveBonus ?? 0

  if (!defActive) {
    // PvE puro: DPS Real 100% livre de dupla contagem!
    return {
      score: dpsApl + coreBoost - penalty,
      metAll,
      defenseScore: 0,
    }
  }

  // PvP / Híbrido: combina DPS Real + Sobrevivência (escala proporcional ao DPS)
  const dpsWeightFactor = Math.max(0.15, (weights.dps ?? 80) / 100)
  return {
    score: dpsApl * dpsWeightFactor + defenseScore * (dpsApl / 15000) + coreBoost - penalty,
    metAll,
    defenseScore,
  }
}

/**
 * Pré-filtro ultra-rápido M06 (~0,001 ms) para podar candidatos antes da simulação APL completa.
 */
export function preFilterScoreM06(
  stats: BuildStats,
  weaponMain?: string,
  weaponOff?: string,
  targetType: TargetTypeV3 = 'dummy',
): number {
  return estimateDpsFastM06(stats, weaponMain, weaponOff, targetType)
}

/**
 * Calcula gradientes marginais reais (ΔDPS%) de cada atributo usando o simulador APL v3.
 * Tempo total: ~0,2 ms em V8/TS.
 */
export function computeStatMarginalGradientsV3(
  stats: BuildStats,
  options: AplSimOptions = {},
): MarginalGradientsV3 {
  const baseDps = simulateApl60s(stats, options).dps || 1
  const deltaPct = (patch: Partial<BuildStats>) => {
    const next = simulateApl60s({ ...stats, ...patch }, options).dps
    return ((next - baseDps) / baseDps) * 100
  }

  return {
    baseDps,
    per100CritPct: deltaPct({ critHitChance: (stats.critHitChance || 0) + 100 }),
    per10CritDmgPct: deltaPct({ critDmgPct: (stats.critDmgPct || 0) + 10 }),
    per100HeavyPct: deltaPct({ heavyAttackChance: (stats.heavyAttackChance || 0) + 100 }),
    per10HeavyDmgPct: deltaPct({ heavyAttackDmgComp: (stats.heavyAttackDmgComp || 0) + 10 }),
    per50BonusDmgPct: deltaPct({ bonusDmg: (stats.bonusDmg || 0) + 50 }),
    per10AttackSpeedPct: deltaPct({ attackSpeedPct: Math.min(150, (stats.attackSpeedPct || 0) + 10) }),
    per10CdrPct: deltaPct({ cdrPct: Math.min(120, (stats.cdrPct || 0) + 10) }),
    per100SdbPct: deltaPct({ skillDmgBoost: (stats.skillDmgBoost || 0) + 100 }),
    per50SpeciesPct: deltaPct({ speciesDmgBoost: (stats.speciesDmgBoost || 0) + 50 }),
    per10DexPct: deltaPct({
      critHitChance: (stats.critHitChance || 0) + 50,
      maxWeaponDmg: (stats.maxWeaponDmg || 0) + 20,
      attackSpeedPct: Math.min(150, (stats.attackSpeedPct || 0) + 2.5),
    }),
    per10StrPct: deltaPct({
      minWeaponDmg: (stats.minWeaponDmg || 0) + 15,
      maxWeaponDmg: (stats.maxWeaponDmg || 0) + 15,
      heavyAttackChance: (stats.heavyAttackChance || 0) + 150,
    }),
    per10WisPct: deltaPct({
      minWeaponDmg: (stats.minWeaponDmg || 0) + 15,
      maxWeaponDmg: (stats.maxWeaponDmg || 0) + 15,
      cdrPct: Math.min(120, (stats.cdrPct || 0) + 2.5),
    }),
    per10PerPct: deltaPct({
      minWeaponDmg: (stats.minWeaponDmg || 0) + 15,
      maxWeaponDmg: (stats.maxWeaponDmg || 0) + 15,
    }),
  }
}

export const ARMOR_2OPT_SLOTS: GearSlotKey[] = ['head', 'chest', 'hands', 'legs', 'feet']

/**
 * Busca 2-opt sobre pares de slots de armadura (ex.: trocar Elmo + Calça juntos para fechar
 * um conjunto 2p/4p ou realocar o Heroico sem cair em ótimo local).
 */
export function runArmor2OptPass<TResult extends { score: number; equippedSlots: Partial<Record<GearSlotKey, number>> }>(
  currentBest: TResult,
  topCandidatesBySlot: Partial<Record<GearSlotKey, number[]>>,
  evaluateSlots: (slots: Partial<Record<GearSlotKey, number>>) => TResult,
  maxPerSlot = 5,
): TResult {
  let best = currentBest

  for (let i = 0; i < ARMOR_2OPT_SLOTS.length; i++) {
    const s1 = ARMOR_2OPT_SLOTS[i]
    const cands1 = (topCandidatesBySlot[s1] ?? []).slice(0, maxPerSlot)
    if (cands1.length === 0) continue

    for (let j = i + 1; j < ARMOR_2OPT_SLOTS.length; j++) {
      const s2 = ARMOR_2OPT_SLOTS[j]
      const cands2 = (topCandidatesBySlot[s2] ?? []).slice(0, maxPerSlot)
      if (cands2.length === 0) continue

      for (const u1 of cands1) {
        for (const u2 of cands2) {
          if (u1 === best.equippedSlots[s1] && u2 === best.equippedSlots[s2]) continue
          const trialSlots = { ...best.equippedSlots, [s1]: u1, [s2]: u2 }
          const ev = evaluateSlots(trialSlots)
          if (ev.score > best.score + 1e-6) {
            best = ev
          }
        }
      }
    }
  }

  return best
}

/**
 * Gera a banda Monte Carlo (P10 / P50 / P90) para um resultado final de build.
 */
export function attachMonteCarloV3(
  stats: BuildStats,
  options: {
    weaponMain?: string
    weaponOff?: string
    skillCores?: SkillCoreSelection
    targetType?: TargetTypeV3
    envMultiplier?: number
  },
): MonteCarloSummary {
  return simulateAplMonteCarlo(stats, options, 200, 1337)
}

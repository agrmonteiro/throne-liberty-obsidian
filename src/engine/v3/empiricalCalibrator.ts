/**
 * Tier2 Command Lab — Engine v3: Calibrador Empírico Bayesiano (empiricalCalibrator.ts)
 *
 * Implementa M24 (Empirical Bayes Shrinkage k=3) validado no Grande Torneio:
 *  - Separa hits Direct vs Non-Crit DoT em pulls reais do Overlay (elimina Paradoxo de Simpson).
 *  - Estima α_env = (Σ(DPS_real / DPS_APL) + k * 1.0) / (n + k) por (arquétipo, alvo).
 *  - Clamp de segurança [0.55, 1.85] contra pulls corrompidos ou buffs extremos de evento.
 *  - ZERO dupla contagem: α_env entra apenas como multiplicador de ambiente no APL v3,
 *    preservando 100% da sensibilidade física dos stats (Crit, Heavy, BonusDmg, AS, CDR).
 */

import type { BuildStats, SkillCoreSelection } from '../types'
import { simulateApl60s } from './aplCombatSim'
import { resolveArchetypeKeyV3, type TargetTypeV3 } from './tlDamageKernel'

export interface PullSkillSampleV3 {
  name: string
  hits: number
  damage: number
  critical: number
  heavy: number
}

export interface PullObservationV3 {
  id: string
  archetypeKey: string
  targetType: TargetTypeV3
  targetName: string
  durationSec: number
  realDps: number
  stats: BuildStats
  skillCores?: SkillCoreSelection
  skills?: PullSkillSampleV3[]
}

export interface DirectVsDotDiagnosis {
  totalHits: number
  directHits: number
  dotHits: number
  dotHitSharePct: number
  directDamageSharePct: number
  dotDamageSharePct: number
  /** % Crit calculada SOMENTE sobre hits elegíveis (sem contaminação de DoT) */
  directCritPct: number
  /** % Heavy calculada SOMENTE sobre hits elegíveis (sem contaminação de DoT) */
  directHeavyPct: number
  /** % Crit agregada bruta (para comparação) */
  rawCritPct: number
  rawHeavyPct: number
}

export interface EmpiricalCalibrationResult {
  archetypeKey: string
  targetType: TargetTypeV3
  sampleCount: number
  priorWeightK: number
  alphaEnv: number
  confidencePct: number
  meanRatioRaw: number
}

/**
 * Separa hits Direct vs Non-Crit DoT (skills com 0 crits E 0 heavies) para diagnosticar
 * %Crit e %Heavy reais sem o Paradoxo de Simpson.
 */
export function analyzeDirectVsDotPull(skills: PullSkillSampleV3[]): DirectVsDotDiagnosis {
  let totalHits = 0
  let totalDamage = 0
  let rawCrits = 0
  let rawHeavies = 0

  let directHits = 0
  let directDamage = 0
  let directCrits = 0
  let directHeavies = 0
  let dotHits = 0
  let dotDamage = 0

  for (const sk of skills) {
    const hits = Math.max(0, sk.hits || 0)
    const dmg = Math.max(0, sk.damage || 0)
    const cr = Math.max(0, sk.critical || 0)
    const hv = Math.max(0, sk.heavy || 0)
    if (hits === 0) continue

    totalHits += hits
    totalDamage += dmg
    rawCrits += cr
    rawHeavies += hv

    const isPureDot = cr === 0 && hv === 0 && hits >= 5
    if (isPureDot) {
      dotHits += hits
      dotDamage += dmg
    } else {
      directHits += hits
      directDamage += dmg
      directCrits += cr
      directHeavies += hv
    }
  }

  return {
    totalHits,
    directHits,
    dotHits,
    dotHitSharePct: totalHits > 0 ? (dotHits / totalHits) * 100 : 0,
    directDamageSharePct: totalDamage > 0 ? (directDamage / totalDamage) * 100 : 0,
    dotDamageSharePct: totalDamage > 0 ? (dotDamage / totalDamage) * 100 : 0,
    directCritPct: directHits > 0 ? (directCrits / directHits) * 100 : 0,
    directHeavyPct: directHits > 0 ? (directHeavies / directHits) * 100 : 0,
    rawCritPct: totalHits > 0 ? (rawCrits / totalHits) * 100 : 0,
    rawHeavyPct: totalHits > 0 ? (rawHeavies / totalHits) * 100 : 0,
  }
}

/**
 * Estima o fator de ambiente α_env via Empirical Bayes Shrinkage (k = 3 por padrão)
 * para um par (weaponMain/weaponOff, targetType) a partir dos pulls reais gravados.
 */
export function calibrateEmpiricalBayes(params: {
  observations: PullObservationV3[]
  weaponMain?: string
  weaponOff?: string
  targetType: TargetTypeV3
  priorWeightK?: number
}): EmpiricalCalibrationResult {
  const k = params.priorWeightK ?? 3
  const arch = resolveArchetypeKeyV3(params.weaponMain, params.weaponOff)

  const matching = params.observations.filter(
    (o) =>
      o.archetypeKey === arch &&
      o.targetType === params.targetType &&
      o.durationSec >= 20 &&
      o.realDps > 0,
  )

  if (matching.length === 0) {
    return {
      archetypeKey: arch,
      targetType: params.targetType,
      sampleCount: 0,
      priorWeightK: k,
      alphaEnv: 1.0,
      confidencePct: 0,
      meanRatioRaw: 1.0,
    }
  }

  // Calcula razão real/previsto para cada pull (winsorizada em [0.45, 2.2] contra outliers)
  const ratios: number[] = []
  for (const obs of matching) {
    const pred = simulateApl60s(obs.stats, {
      weaponMain: params.weaponMain,
      weaponOff: params.weaponOff,
      skillCores: obs.skillCores,
      targetType: obs.targetType,
      envMultiplier: 1.0,
    }).dps
    if (pred > 0) {
      const r = Math.max(0.45, Math.min(2.2, obs.realDps / pred))
      ratios.push(r)
    }
  }

  const n = ratios.length
  if (n === 0) {
    return {
      archetypeKey: arch,
      targetType: params.targetType,
      sampleCount: 0,
      priorWeightK: k,
      alphaEnv: 1.0,
      confidencePct: 0,
      meanRatioRaw: 1.0,
    }
  }

  const sumRatios = ratios.reduce((acc, x) => acc + x, 0)
  const meanRatioRaw = sumRatios / n
  const alphaRaw = (sumRatios + k * 1.0) / (n + k)
  const alphaEnv = Math.max(0.55, Math.min(1.85, alphaRaw))
  const confidencePct = Math.round((n / (n + k)) * 100)

  return {
    archetypeKey: arch,
    targetType: params.targetType,
    sampleCount: n,
    priorWeightK: k,
    alphaEnv,
    confidencePct,
    meanRatioRaw,
  }
}

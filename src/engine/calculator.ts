/**
 * Tier2 Command Lab — Damage Engine v2 (Fórmulas Oficiais T&L Unificadas)
 *
 * Regras oficiais centralizadas (validadas contra TLContentStatLimit / T&L Math):
 *   1. Hit vs Evasion    : se Evasion > Hit → miss = (Evasion - Hit) / (Evasion - Hit + 1000)
 *   2. Crit vs Endurance : se Crit > Endurance → crit = (Crit - End) / (Crit - End + 1000)
 *                          se End > Crit → glancing = (End - Crit) / (End - Crit + 1000) [usa dano mín.]
 *   3. Heavy vs HeavyEv  : effHeavy = max(0, Heavy + BossHeavy - TargetHeavyEvasion)
 *                          heavy = effHeavy / (effHeavy + 1000)
 *   4. Species Boost     : soma +1 ao dano base (mín. e máx.) da arma (Bonus*AttackPower)
 *   5. Skill Dmg Boost   : LINEAR — net = SDB - TargetSDBResist → 1 + net/1000 (ou 1/(1+|net|/1000) se < 0)
 *   6. Off-Hand Attack   : multiplica dano da skill por (1 + offHandChance * offHandDmgRatio)
 *                          e adiciona hits extras ao Bonus Damage
 *   7. Bonus Damage      : max(0, bonusDmg - targetDamageReduction) × hitsPerCast × (1 + offHandChance),
 *                          multiplicado por Heavy Attack (2.0 + heavyAttackDmgComp/100) nos acertos Heavy
 *   8. Ciclo & True DPS  : avgDamage / (effectiveCastTime + effectiveCooldown)
 */

import type {
  BuildStats,
  DamageResult,
  SensitivityEntry,
  ElasticityPoint,
} from './types'
import { fmt, fmtPct, fmtDec, fmtStat } from './fmt'

const DR = 1000   // divisor padrão de diminishing returns (Crit, Heavy, Evasion, Glancing)
const DEF_DR = 2500

// ─── Core probability & multiplier formulas ───────────────────────────────────

/** Cast time efetivo após redução pelo Attack Speed (cap 150%) */
export function effectiveCastTime(baseCastTime: number, attackSpeedPct: number): number {
  const capped = Math.min(Math.max(0, attackSpeedPct), 150)
  return baseCastTime / (1 + capped / 100)
}

/** Cooldown efetivo após CDR com cap 120% */
export function effectiveCooldown(baseCooldown: number, cdrPct: number): number {
  const capped = Math.min(Math.max(0, cdrPct), 120)
  return baseCooldown / (1 + capped / 100)
}

export function critChanceFromStat(stat: number, endurance = 0): number {
  const effective = stat - endurance
  if (effective <= 0) return 0
  return effective / (effective + DR)   // [0, 1]
}

/** Quando Endurance do alvo supera Crit, parte dos acertos vira Glancing Hit (dano mínimo da arma). */
export function glancingChanceFromStat(stat: number, endurance = 0): number {
  const deficit = endurance - stat
  if (deficit <= 0) return 0
  return deficit / (deficit + DR)       // [0, 1]
}

export function heavyChanceFromStat(stat: number, targetHeavyEvasion = 0): number {
  const effective = stat - targetHeavyEvasion
  if (effective <= 0) return 0
  return effective / (effective + DR)
}

export function missChanceFromStat(hitChance: number, targetEvasion = 0): number {
  const diff = targetEvasion - hitChance
  if (diff <= 0) return 0
  return Math.min(0.95, diff / (diff + DR))
}

/** Skill Damage Boost oficial do T&L: escala LINEAR (+0,1% por ponto líquido). */
export function skillDmgBoostMult(sdb: number, targetSkillDmgResist = 0): number {
  const net = sdb - targetSkillDmgResist
  if (net >= 0) return 1 + net / DR
  return 1 / (1 + Math.abs(net) / DR)
}

// ─── Base skill damage (before multipliers) ───────────────────────────────────

function baseSkillDamage(weapon: number, stats: BuildStats): number {
  return (weapon * (stats.skillBaseDamagePct / 100)) + stats.skillBonusBaseDmg
}

function resolveCombatTerms(stats: BuildStats) {
  const totalCrit = stats.critHitChance + (stats.bossCritChance ?? 0)
  const totalHeavy = stats.heavyAttackChance + (stats.bossHeavyChance ?? 0)
  const targetEnd = stats.targetEndurance ?? 0
  const targetHeavyEv = stats.targetHeavyEvasion ?? 0
  const targetSdbRes = stats.targetSkillDmgResist ?? 0
  const targetDmgRed = stats.targetDamageReduction ?? 0
  const targetEv = stats.targetEvasion ?? 0
  const hitStat = stats.hitChance ?? 0

  const critChance = critChanceFromStat(totalCrit, targetEnd)
  const glancingChance = glancingChanceFromStat(totalCrit, targetEnd)
  const normalRollChance = Math.max(0, 1 - critChance - glancingChance)
  const heavyChance = heavyChanceFromStat(totalHeavy, targetHeavyEv)
  const missChance = targetEv > 0 ? missChanceFromStat(hitStat, targetEv) : 0
  const hitMult = 1 - missChance

  // Species Damage Boost soma no dano base da arma (Bonus*AttackPower)
  const speciesFlat = Math.max(0, stats.speciesDmgBoost ?? 0)
  const effMinWeapon = Math.max(0, stats.minWeaponDmg + speciesFlat)
  const effMaxWeapon = Math.max(effMinWeapon, stats.maxWeaponDmg + speciesFlat)
  const avgWeapon = (effMinWeapon + effMaxWeapon) / 2

  const baseMin = baseSkillDamage(effMinWeapon, stats)
  const baseNormal = baseSkillDamage(avgWeapon, stats)
  const baseCrit = baseSkillDamage(effMaxWeapon, stats)

  // Multiplicadores globais
  const defReduction = stats.targetDefense > 0 ? stats.targetDefense / (stats.targetDefense + DEF_DR) : 0
  const defMult = 1 - defReduction
  const sdbMult = skillDmgBoostMult(stats.skillDmgBoost ?? 0, targetSdbRes)
  const monsterMult = 1 + (stats.monsterDmgBoostPct ?? 0) / 100
  const dmgBuff = 1 + (stats.dmgBuffPct ?? 0) / 100

  // Off-Hand Weapon Attack
  const hitsPerCast = Math.max(1, stats.hitsPerCast ?? 1)
  const offHandChance = Math.max(0, Math.min(1, (stats.offHandChancePct ?? 0) / 100))
  const offHandRatio = stats.offHandDmgRatio ?? 0.6
  const offHandMult = 1 + offHandChance * offHandRatio

  const baseMult = defMult * sdbMult * monsterMult * dmgBuff * offHandMult
  const critDmgMult = 1 + (stats.critDmgPct ?? 0) / 100
  const heavyMult = 2.0 + (stats.heavyAttackDmgComp ?? 0) / 100

  // Bonus Damage líquido por cast (escala por hits + off-hand e é multiplicado por Heavy Attack!)
  const netBonusPerHit = Math.max(0, (stats.bonusDmg ?? 0) - targetDmgRed)
  const bonusNormal = netBonusPerHit * hitsPerCast * (1 + offHandChance)
  const bonusHeavy = bonusNormal * heavyMult

  // Cenários de dano (cada um inclui seu Bonus Damage correto: normal ou Heavy)
  const dmgGlancing = baseMin * baseMult + bonusNormal
  const dmgNormal = baseNormal * baseMult + bonusNormal
  const dmgCrit = baseCrit * baseMult * critDmgMult + bonusNormal
  const dmgGlancingHeavy = baseMin * baseMult * heavyMult + bonusHeavy
  const dmgHeavy = baseNormal * baseMult * heavyMult + bonusHeavy
  const dmgCritHeavy = baseCrit * baseMult * critDmgMult * heavyMult + bonusHeavy

  const pGlancing = glancingChance * (1 - heavyChance)
  const pNormal = normalRollChance * (1 - heavyChance)
  const pCritOnly = critChance * (1 - heavyChance)
  const pGlancingHeavy = glancingChance * heavyChance
  const pHeavyOnly = normalRollChance * heavyChance
  const pCritHeavy = critChance * heavyChance

  const avgOnHit =
    pGlancing * dmgGlancing +
    pNormal * dmgNormal +
    pCritOnly * dmgCrit +
    pGlancingHeavy * dmgGlancingHeavy +
    pHeavyOnly * dmgHeavy +
    pCritHeavy * dmgCritHeavy

  const finalDamage = Math.max(0, avgOnHit * hitMult)

  return {
    totalCrit,
    totalHeavy,
    critChance,
    glancingChance,
    heavyChance,
    missChance,
    hitMult,
    speciesFlat,
    effMinWeapon,
    effMaxWeapon,
    avgWeapon,
    baseMin,
    baseNormal,
    baseCrit,
    defReduction,
    defMult,
    sdbMult,
    monsterMult,
    dmgBuff,
    hitsPerCast,
    offHandChance,
    offHandRatio,
    offHandMult,
    baseMult,
    critDmgMult,
    heavyMult,
    netBonusPerHit,
    bonusNormal,
    bonusHeavy,
    dmgGlancing,
    dmgNormal,
    dmgCrit,
    dmgGlancingHeavy,
    dmgHeavy,
    dmgCritHeavy,
    pGlancing,
    pNormal,
    pCritOnly,
    pGlancingHeavy,
    pHeavyOnly,
    pCritHeavy,
    avgOnHit,
    finalDamage,
  }
}

// ─── Full average DPS ─────────────────────────────────────────────────────────

export function calcAverageDPS(stats: BuildStats): number {
  return resolveCombatTerms(stats).finalDamage
}

// ─── Min / Max single-hit values ─────────────────────────────────────────────

export function calcModifiers(stats: BuildStats): { minBase: number; maxCrit: number } {
  const c = resolveCombatTerms(stats)
  return {
    minBase: Math.max(0, c.dmgGlancing),
    maxCrit: Math.max(0, c.dmgCrit),
  }
}

// ─── True DPS (por ciclo de skill) ───────────────────────────────────────────

export function calcTrueDps(stats: BuildStats): number {
  const avg = calcAverageDPS(stats)
  const castEf = effectiveCastTime(stats.skillCastTime ?? 2, stats.attackSpeedPct ?? 0)
  const cdEf = effectiveCooldown(stats.skillCooldown ?? 12, stats.cdrPct ?? 0)
  const cycleTime = castEf + cdEf   // CD começa após o cast terminar
  return cycleTime > 0 ? avg / cycleTime : 0
}

// ─── Full result ──────────────────────────────────────────────────────────────

export function calcResult(stats: BuildStats, baselineAvg = 0): DamageResult {
  const c = resolveCombatTerms(stats)
  const critChancePct = c.critChance * 100
  const heavyChancePct = c.heavyChance * 100
  const missChancePct = c.missChance * 100

  const avgDamage = c.finalDamage
  const gainPct = baselineAvg > 0 ? ((avgDamage - baselineAvg) / baselineAvg) * 100 : 0

  // ── Dano em 60s ──────────────────────────────────────────────────────────
  const castEfetivo = effectiveCastTime(stats.skillCastTime ?? 2, stats.attackSpeedPct ?? 0)
  const cdEfetivo = effectiveCooldown(stats.skillCooldown ?? 12, stats.cdrPct ?? 0)
  const cycleTime = castEfetivo + cdEfetivo
  const casts60s = cycleTime > 0 ? 60 / cycleTime : 0
  const totalDmg60s = casts60s * avgDamage
  const trueDps = cycleTime > 0 ? avgDamage / cycleTime : 0

  return {
    avgDamage,
    minDamage: Math.max(0, c.dmgGlancing),
    maxCritDamage: Math.max(0, c.dmgCrit),
    critChancePct,
    heavyChancePct,
    missChancePct,
    gainPct,
    cycleTime,
    casts60s,
    totalDmg60s,
    trueDps,
  }
}

// ─── Breakdown (transparência do cálculo v2) ─────────────────────────────────

export interface BreakdownRow {
  label: string
  value: string
  /** Fórmula ou observação curta */
  note?: string
}
export interface BreakdownGroup {
  title: string
  rows: BreakdownRow[]
}

export function calcBreakdown(stats: BuildStats): BreakdownGroup[] {
  const x = (n: number) => `×${fmtDec(n, 3)}`
  const c = resolveCombatTerms(stats)

  const castEf = effectiveCastTime(stats.skillCastTime ?? 2, stats.attackSpeedPct ?? 0)
  const cdEf = effectiveCooldown(stats.skillCooldown ?? 12, stats.cdrPct ?? 0)
  const cycle = castEf + cdEf
  const trueDps = cycle > 0 ? c.finalDamage / cycle : 0

  return [
    {
      title: '1. Probabilidades (Acerto, Crítico, Raspão, Pesado)',
      rows: [
        ...(c.missChance > 0
          ? [{ label: 'Chance de erro (Miss)', value: fmtPct(c.missChance * 100), note: `Evasão ${fmtStat(stats.targetEvasion)} vs Acerto ${fmtStat(stats.hitChance ?? 0)}` }]
          : []),
        {
          label: 'Chance de crítico',
          value: fmtPct(c.critChance * 100),
          note: `${fmtStat(c.totalCrit)} ÷ (${fmtStat(c.totalCrit)}${stats.targetEndurance > 0 ? ` − ${fmtStat(stats.targetEndurance)}` : ''} + 1000)`,
        },
        ...(c.glancingChance > 0
          ? [{ label: 'Glancing Hit (Raspão)', value: fmtPct(c.glancingChance * 100), note: 'Resist. Crítica > Crítico (usa dano mín.)' }]
          : []),
        {
          label: 'Chance de pesado',
          value: fmtPct(c.heavyChance * 100),
          note: `${fmtStat(c.totalHeavy)}${(stats.targetHeavyEvasion ?? 0) > 0 ? ` − ${fmtStat(stats.targetHeavyEvasion!)}` : ''} ÷ (+ 1000)`,
        },
      ],
    },
    {
      title: '2. Dano base da habilidade (+ Espécie)',
      rows: [
        {
          label: 'Arma efetiva (c/ Espécie)',
          value: `${fmtStat(c.effMinWeapon)} – ${fmtStat(c.effMaxWeapon)}`,
          note: c.speciesFlat > 0 ? `inclui +${fmtStat(c.speciesFlat)} de Dano por Espécie` : 'sem bônus de espécie',
        },
        { label: 'Base (hit normal)', value: fmt(c.baseNormal), note: `média ${fmtStat(c.avgWeapon)} × ${fmtStat(stats.skillBaseDamagePct)}% + ${fmtStat(stats.skillBonusBaseDmg)}` },
        { label: 'Base (crítico)', value: fmt(c.baseCrit), note: `usa arma máxima ${fmtStat(c.effMaxWeapon)}` },
      ],
    },
    {
      title: '3. Multiplicadores (Engine v2)',
      rows: [
        { label: 'Defesa do alvo', value: x(c.defMult), note: c.defReduction > 0 ? `−${fmtPct(c.defReduction * 100)}` : 'sem redução' },
        {
          label: 'Ampliação de skill (Linear)',
          value: x(c.sdbMult),
          note: `(${fmtStat(stats.skillDmgBoost)}${(stats.targetSkillDmgResist ?? 0) > 0 ? ` − ${fmtStat(stats.targetSkillDmgResist!)}` : ''}) ÷ 1000`,
        },
        { label: 'Dano PvE', value: x(c.monsterMult) },
        { label: 'Buff de dano', value: x(c.dmgBuff) },
        ...(c.offHandChance > 0
          ? [{ label: 'Mão Secundária (Off-Hand)', value: x(c.offHandMult), note: `${fmtPct(c.offHandChance * 100)} chance × ${Math.round(c.offHandRatio * 100)}% dano` }]
          : []),
        { label: 'Multiplicador total', value: x(c.baseMult), note: 'produto dos acima' },
        { label: 'Dano crítico', value: x(c.critDmgMult), note: `+${fmtStat(stats.critDmgPct)}% no crítico` },
        { label: 'Ataque pesado', value: x(c.heavyMult), note: `2,0 + ${fmtStat(stats.heavyAttackDmgComp)}% (inclui Bonus Dmg)` },
      ],
    },
    {
      title: '4. Cenários (chance × dano)',
      rows: [
        ...(c.pGlancing > 0 ? [{ label: 'Raspão (Glancing)', value: fmt(c.dmgGlancing), note: `${fmtPct(c.pGlancing * 100)} de chance` }] : []),
        { label: 'Normal', value: fmt(c.dmgNormal), note: `${fmtPct(c.pNormal * 100)} de chance` },
        { label: 'Só crítico', value: fmt(c.dmgCrit), note: `${fmtPct(c.pCritOnly * 100)} de chance` },
        { label: 'Só pesado', value: fmt(c.dmgHeavy), note: `${fmtPct(c.pHeavyOnly * 100)} de chance` },
        { label: 'Crit + pesado', value: fmt(c.dmgCritHeavy), note: `${fmtPct(c.pCritHeavy * 100)} de chance` },
      ],
    },
    {
      title: '5. Bônus de Dano & Resultado',
      rows: [
        {
          label: 'Bônus de dano / cast',
          value: `+${fmt(c.bonusNormal)}`,
          note: `${fmtStat(c.netBonusPerHit)} líq. × ${c.hitsPerCast} hit(s)${c.offHandChance > 0 ? ` × ${fmtDec(1 + c.offHandChance, 2)} off-hand` : ''} (×${fmtDec(c.heavyMult, 2)} no Pesado)`,
        },
        { label: 'Dano médio por cast', value: fmt(c.finalDamage), note: c.missChance > 0 ? `já descontado ${fmtPct(c.missChance * 100)} miss` : '100% acerto' },
      ],
    },
    {
      title: '6. Ciclo & DPS',
      rows: [
        { label: 'Cast efetivo', value: `${fmtDec(castEf)}s`, note: `${fmtStat(stats.skillCastTime)}s ÷ (1 + ${Math.min(stats.attackSpeedPct, 150)}%)` },
        { label: 'Recarga efetiva', value: `${fmtDec(cdEf)}s`, note: `${fmtStat(stats.skillCooldown)}s ÷ (1 + ${Math.min(stats.cdrPct, 120)}%)` },
        { label: 'Tempo de ciclo', value: `${fmtDec(cycle)}s`, note: 'cast + recarga' },
        { label: 'DPS real', value: fmt(trueDps), note: 'dano por cast ÷ ciclo' },
      ],
    },
  ]
}

// ─── Sensitivity (weight) ────────────────────────────────────────────────────

const SENSITIVITY_DELTAS: Array<[keyof BuildStats, string, number]> = [
  ['critHitChance',       'Chance de Acerto Crítico',      100],
  ['bossCritChance',      'Chance de Crítico vs Chefe',    100],
  ['critDmgPct',          'Dano Crítico %',                  1],
  ['heavyAttackChance',   'Chance de Ataque Pesado',        100],
  ['bossHeavyChance',     'Chance de Pesado vs Chefe',      100],
  ['heavyAttackDmgComp',  'Dano de Ataque Pesado',           1],
  ['skillDmgBoost',       'Ampliação de Dano de Habilidade',100],
  ['bonusDmg',            'Bônus de Dano',                  10],
  ['speciesDmgBoost',     'Bônus por Espécie',              10],
  ['maxWeaponDmg',        'Dano Máximo da Arma',            10],
  ['cdrPct',              'Velocidade de Recarga %',         1],
  ['attackSpeedPct',      'Velocidade de Ataque %',          1],
]

export function calcSensitivity(stats: BuildStats): SensitivityEntry[] {
  const baseDmg = calcTrueDps(stats)
  if (baseDmg <= 0) return SENSITIVITY_DELTAS.map(([attr, label, delta]) => ({ attr, label, weight: 0, delta }))

  const raw = SENSITIVITY_DELTAS.map(([attr, label, delta]) => {
    const variant = { ...stats, [attr]: ((stats[attr] as number) ?? 0) + delta }
    const newDmg  = calcTrueDps(variant)
    const sens    = Math.abs((newDmg - baseDmg) / delta)
    return { attr, label, sens, delta }
  })

  const total = raw.reduce((s, r) => s + r.sens, 0) || 1
  return raw.map(({ attr, label, sens, delta }) => ({
    attr,
    label,
    weight: (sens / total) * 100,
    delta,
  })).sort((a, b) => b.weight - a.weight)
}

// ─── Elasticity ───────────────────────────────────────────────────────────────

export type ElasticityTest = {
  key:       string
  label:     string
  run:       (base: BuildStats, i: number) => BuildStats
  stopWhen?: (base: BuildStats, i: number) => boolean
}

const ELASTICITY_TESTS: ElasticityTest[] = [
  {
    key:   'crit_chance',
    label: 'Chance de Acerto Crítico (+100/iter)',
    run:   (b, i) => ({ ...b, critHitChance: b.critHitChance + 100 * i }),
  },
  {
    key:   'heavy_chance',
    label: 'Chance de Ataque Pesado (+100/iter)',
    run:   (b, i) => ({ ...b, heavyAttackChance: b.heavyAttackChance + 100 * i }),
  },
  {
    key:   'max_weapon',
    label: 'Dano Máximo de Arma (+10/iter)',
    run:   (b, i) => ({ ...b, maxWeaponDmg: b.maxWeaponDmg + 10 * i }),
  },
  {
    key:   'skill_boost',
    label: 'Ampliação de Dano de Habilidade (+50/iter)',
    run:   (b, i) => ({ ...b, skillDmgBoost: b.skillDmgBoost + 50 * i }),
  },
  {
    key:   'crit_over_heavy',
    label: 'Crítico > Pesado (permuta)',
    run:   (b, i) => ({
      ...b,
      critHitChance:      Math.max(0, b.critHitChance + 100 * i),
      heavyAttackChance:  Math.max(0, b.heavyAttackChance - 100 * i),
    }),
  },
  {
    key:   'heavy_over_crit',
    label: 'Pesado > Crítico (permuta)',
    run:   (b, i) => ({
      ...b,
      heavyAttackChance:  Math.max(0, b.heavyAttackChance + 100 * i),
      critHitChance:      Math.max(0, b.critHitChance - 100 * i),
    }),
  },
]

// ─── Return curves (Crítico vs Pesado) ───────────────────────────────────────

export type ReturnCurvePoint = {
  stat:      number
  critPct:   number
  heavyPct:  number
  critMarg:  number
  heavyMarg: number
}

const RETURN_CURVE_STEP = 50
const RETURN_CURVE_MAX  = 5000

export function calcReturnCurves(endurance: number): ReturnCurvePoint[] {
  const steps = RETURN_CURVE_MAX / RETURN_CURVE_STEP
  return Array.from({ length: steps + 1 }, (_, k) => {
    const stat = k * RETURN_CURVE_STEP
    const eff  = Math.max(0, stat - endurance)
    const effN = Math.max(0, stat + 100 - endurance)
    const critPct   = eff  > 0 ? eff  / (eff  + DR) * 100 : 0
    const critPctN  = effN > 0 ? effN / (effN + DR) * 100 : 0
    const heavyPct  = stat > 0 ? stat / (stat + DR) * 100 : 0
    const heavyPctN = (stat + 100) / (stat + 100 + DR) * 100
    return {
      stat,
      critPct:   +critPct.toFixed(2),
      heavyPct:  +heavyPct.toFixed(2),
      critMarg:  +(critPctN  - critPct).toFixed(4),
      heavyMarg: +(heavyPctN - heavyPct).toFixed(4),
    }
  })
}

export type CrossoverPoint = ReturnCurvePoint & {
  dps60sCrit:  number   // dano total 60s variando só crítico
  dps60sHeavy: number   // dano total 60s variando só pesado
  dps60sBoth:  number   // dano total 60s variando ambos juntos
}

export function calcCrossoverSimulation(stats: BuildStats): CrossoverPoint[] {
  const endurance = stats.targetEndurance ?? 0
  const steps     = RETURN_CURVE_MAX / RETURN_CURVE_STEP
  return Array.from({ length: steps + 1 }, (_, k) => {
    const stat = k * RETURN_CURVE_STEP

    const eff  = Math.max(0, stat - endurance)
    const effN = Math.max(0, stat + 100 - endurance)
    const critPct   = eff  > 0 ? eff  / (eff  + DR) * 100 : 0
    const critPctN  = effN > 0 ? effN / (effN + DR) * 100 : 0
    const heavyPct  = stat > 0 ? stat / (stat + DR) * 100 : 0
    const heavyPctN = (stat + 100) / (stat + 100 + DR) * 100

    const dps60sCrit  = calcTrueDps({ ...stats, critHitChance:     stat, bossCritChance:  0 }) * 60
    const dps60sHeavy = calcTrueDps({ ...stats, heavyAttackChance: stat, bossHeavyChance: 0 }) * 60
    const dps60sBoth  = calcTrueDps({ ...stats, critHitChance: stat, bossCritChance: 0, heavyAttackChance: stat, bossHeavyChance: 0 }) * 60

    return {
      stat,
      critPct:   +critPct.toFixed(2),
      heavyPct:  +heavyPct.toFixed(2),
      critMarg:  +(critPctN  - critPct).toFixed(4),
      heavyMarg: +(heavyPctN - heavyPct).toFixed(4),
      dps60sCrit:  Math.round(dps60sCrit),
      dps60sHeavy: Math.round(dps60sHeavy),
      dps60sBoth:  Math.round(dps60sBoth),
    }
  })
}

export function calcElasticity(stats: BuildStats, iterations: number, tests: ElasticityTest[] = ELASTICITY_TESTS): ElasticityPoint[] {
  const baseDmg  = calcTrueDps(stats)
  const rows: ElasticityPoint[] = []
  const stopped = new Set<string>()
  for (let i = 0; i <= Math.max(1, iterations); i++) {
    for (const test of tests) {
      if (stopped.has(test.key)) continue
      if (test.stopWhen?.(stats, i)) { stopped.add(test.key); continue }
      const variant = test.run(stats, i)
      const avg     = calcTrueDps(variant)
      const gainPct = baseDmg > 0 ? ((avg - baseDmg) / baseDmg) * 100 : 0
      rows.push({
        iter:      i,
        test:      test.key,
        label:     test.label,
        avgDamage: avg,
        gainPct,
        newValue:  i,
        stats:     variant,
      })
    }
  }
  return rows
}

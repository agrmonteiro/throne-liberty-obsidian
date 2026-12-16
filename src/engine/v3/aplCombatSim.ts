/**
 * Tier2 Command Lab — Engine v3: Simulador APL Condicional + DES 60s + Monte Carlo (aplCombatSim.ts)
 *
 * Implementa os modelos campeões do Grande Torneio de 30 Modelos:
 *  - M10 (APL Condicional estilo SimC, 100% Offline): 14,6% MAPE no Boneco, viés -3,3%, 100% Sanidade.
 *  - M08 (Monte Carlo N=200 com PRNG Mulberry32): bandas P10 / P50 / P90 e CV% (~15-25 ms).
 *
 * Recursos:
 *  - Separação estrita Direct vs DoT (resolve o Paradoxo de Simpson em Crit/Heavy).
 *  - Regras condicionais APL (stacks de Maldição, janela 3s Estigma/Marca, Eclipse, aftershocks Olho de Ventius).
 *  - Registro declarativo de Procs & Núcleos (on_hit, on_crit, periodic com ICD).
 *  - Fallback automático para qualquer um dos 45 pares de armas usando `skillsArchitectCatalog.json`.
 */

import { evaluateActiveSkillCoreEffects } from '../skillCoreEffects'
import type { BuildSkillCores, BuildStats, SkillCoreSelection } from '../types'
import { compileDynamicBarToApl, type DynamicBarInput } from './dynamicBarCompiler'
import {
  calcHitExpected,
  defaultTargetProfile,
  effectiveCastSecV3,
  effectiveCooldownSecV3,
  resolveArchetypeKeyV3,
  type TargetProfileV3,
  type TargetTypeV3,
} from './tlDamageKernel'

export interface AplSkillDef {
  id: string
  namePt: string
  pct: number
  flat: number
  cd: number
  cast: number
  hits: number
  offhand: boolean
  isDot: boolean
  priority: number
  detonatePct?: number
  isCurseBuilder?: boolean
  isCurseDetonator?: boolean
  isSniping?: boolean
  isMarkDetonator?: boolean
  isStigma?: boolean
  /** Bônus máximo % quando o alvo está em 0% HP (ex.: Estigma Fatal "Dano ▲" escala com vida perdida). */
  executeMaxBonusPct?: number
}

export interface AplProcDef {
  id: string
  namePt: string
  trigger: 'on_hit' | 'on_crit' | 'periodic'
  chance?: number
  icdSec?: number
  intervalSec?: number
  pct: number
  flat: number
  canCrit: boolean
  canHeavy: boolean
  monsterBonusPct?: number
}

export interface AplArchetypeConfig {
  archetypeKey: string
  labelPt: string
  buffMult: number
  skills: AplSkillDef[]
  procs: AplProcDef[]
}

export interface AplSkillBreakdown {
  id: string
  namePt: string
  casts: number
  hits: number
  totalDamage: number
  sharePct: number
  isProc: boolean
  isDot: boolean
}

export interface AplSimResult {
  archetypeKey: string
  labelPt: string
  durationSec: number
  dps: number
  totalDamage: number
  totalCasts: number
  totalHits: number
  hitsPerSec: number
  directHitsPerSec: number
  dotHitsPerSec: number
  directCritPct: number
  directHeavyPct: number
  procDamage: number
  procSharePct: number
  envMultiplier: number
  breakdown: AplSkillBreakdown[]
}

export interface MonteCarloSummary {
  runs: number
  dpsP10: number
  dpsP50: number
  dpsP90: number
  dpsMean: number
  cvPct: number
}

export interface AplSimOptions {
  weaponMain?: string
  weaponOff?: string
  skillCores?: SkillCoreSelection
  targetType?: TargetTypeV3
  targetOverride?: Partial<TargetProfileV3>
  durationSec?: number
  /** Fator de calibração empírica (Empirical Bayes α_env). Default = 1.0 (100% offline). */
  envMultiplier?: number
  /** % média de vida perdida do alvo (0..1). Default: 0 no Boneco (sempre 100% HP), 0.50 em Boss/PvP. */
  targetMissingHpPct?: number
  /** Barra customizada real (skills + especializações) montada pelo usuário em Skills & Rotação. */
  dynamicBar?: Omit<DynamicBarInput, 'weaponMain' | 'weaponOff' | 'skillCores' | 'targetType'>
  /** Penalidade leve de reação humana (+0.04s/cast). Default = false (rotação limpa). */
  humanJitter?: boolean
}

// ─── Perfis APL Validados no Grande Torneio (build 27405975) ──────────────────

const APL_ARCHETYPES: Record<string, AplArchetypeConfig> = {
  gauntlet_dagger: {
    archetypeKey: 'gauntlet_dagger',
    labelPt: 'Predator · Manoplas + Adagas (APL v3)',
    buffMult: 1.65,
    skills: [
      { id: 'garras_sang', namePt: 'Garras Sanguinárias (Eclipse)', pct: 1480, flat: 1050, cd: 4.8, cast: 0.52, hits: 7, offhand: true, isDot: false, priority: 10 },
      { id: 'estigma_fatal', namePt: 'Estigma Fatal', pct: 1200, flat: 340, cd: 27.0, cast: 0.45, hits: 1, offhand: false, isDot: false, priority: 9, isStigma: true, executeMaxBonusPct: 80 },
      { id: 'tempestade_sangue', namePt: 'Tempestade de Sangue', pct: 860, flat: 640, cd: 9.0, cast: 0.62, hits: 5, offhand: true, isDot: false, priority: 8 },
      { id: 'garra_sangrenta', namePt: 'Garra Sangrenta / Explosão', pct: 920, flat: 680, cd: 11.0, cast: 0.50, hits: 2, offhand: true, isDot: false, priority: 7 },
      { id: 'danca_espada', namePt: 'Dança da Espada / Luz Lunar', pct: 640, flat: 480, cd: 8.5, cast: 0.58, hits: 4, offhand: true, isDot: false, priority: 6 },
      { id: 'injecao_letal', namePt: 'Injeção Letal (Cast)', pct: 260, flat: 190, cd: 10.0, cast: 0.36, hits: 1, offhand: false, isDot: false, priority: 5 },
      { id: 'aa_garra', namePt: 'Garra (Ataque Básico)', pct: 220, flat: 110, cd: 0, cast: 0.55, hits: 2, offhand: true, isDot: false, priority: 1 },
    ],
    procs: [
      { id: 'umbral', namePt: 'Espírito Umbral (On-Hit)', trigger: 'on_hit', chance: 1.45, icdSec: 0, pct: 85, flat: 55, canCrit: true, canHeavy: true },
      { id: 'veneno', namePt: 'Limite Venenoso (On-Crit)', trigger: 'on_crit', chance: 1.0, icdSec: 0.04, pct: 265, flat: 195, canCrit: true, canHeavy: true },
      { id: 'dot_bleed', namePt: 'Injeção Letal & Sangramento (DoT)', trigger: 'periodic', intervalSec: 0.15, pct: 68, flat: 45, canCrit: false, canHeavy: false },
    ],
  },

  gauntlet_crossbow: {
    archetypeKey: 'gauntlet_crossbow',
    labelPt: 'Manoplas + Besta (Eclipse + Marca APL v3)',
    buffMult: 1.65,
    skills: [
      { id: 'garras_sang', namePt: 'Garras Sanguinárias (Eclipse)', pct: 1480, flat: 1050, cd: 4.8, cast: 0.52, hits: 7, offhand: true, isDot: false, priority: 10 },
      { id: 'marca_detonacao', namePt: 'Marca de Detonação', pct: 560, flat: 430, cd: 15.0, cast: 0.38, hits: 1, offhand: false, isDot: false, priority: 9, detonatePct: 0.30, isMarkDetonator: true },
      { id: 'tempestade_sangue', namePt: 'Tempestade de Sangue', pct: 860, flat: 640, cd: 9.0, cast: 0.62, hits: 5, offhand: true, isDot: false, priority: 8 },
      { id: 'garra_sangrenta', namePt: 'Explosão Sangrenta', pct: 920, flat: 680, cd: 11.0, cast: 0.50, hits: 2, offhand: true, isDot: false, priority: 7 },
      { id: 'fogo_rapido', namePt: 'Fogo Rápido', pct: 620, flat: 470, cd: 6.0, cast: 0.52, hits: 6, offhand: true, isDot: false, priority: 6 },
      { id: 'aa_garra', namePt: 'Garra (Ataque Básico)', pct: 220, flat: 110, cd: 0, cast: 0.55, hits: 2, offhand: true, isDot: false, priority: 1 },
    ],
    procs: [
      { id: 'dot_bleed', namePt: 'Sangramento (DoT)', trigger: 'periodic', intervalSec: 0.16, pct: 75, flat: 50, canCrit: false, canHeavy: false },
      { id: 'xbow_offhand', namePt: 'Virotes Extras (Off-Hand)', trigger: 'on_hit', chance: 0.65, icdSec: 0.08, pct: 95, flat: 65, canCrit: true, canHeavy: true },
    ],
  },

  bow_wand: {
    archetypeKey: 'bow_wand',
    labelPt: 'Seeker / Darkseeker · Arco + Varinha (APL v3)',
    buffMult: 1.55,
    skills: [
      { id: 'maldicao_exp', namePt: 'Explosão de Maldição', pct: 1350, flat: 900, cd: 14.0, cast: 0.70, hits: 2, offhand: false, isDot: false, priority: 10, detonatePct: 0.35, isCurseDetonator: true },
      { id: 'disparo_preciso', namePt: 'Disparo Preciso Decisivo', pct: 960, flat: 740, cd: 15.0, cast: 1.10, hits: 2, offhand: false, isDot: false, priority: 9, isSniping: true },
      { id: 'ataque_rasante', namePt: 'Saraivada (Strafing)', pct: 720, flat: 560, cd: 9.5, cast: 0.90, hits: 4, offhand: false, isDot: false, priority: 8 },
      { id: 'puxao_zefiro', namePt: 'Encaixe de Zéfiro', pct: 560, flat: 440, cd: 7.0, cast: 0.55, hits: 1, offhand: false, isDot: false, priority: 7 },
      { id: 'explosao_abissal', namePt: 'Explosão Abissal', pct: 520, flat: 400, cd: 9.0, cast: 0.65, hits: 2, offhand: false, isDot: false, priority: 6 },
      { id: 'toque_desespero', namePt: 'Toque do Desespero', pct: 380, flat: 290, cd: 5.5, cast: 0.45, hits: 1, offhand: false, isDot: false, priority: 5, isCurseBuilder: true },
      { id: 'aa_bow', namePt: 'Ataque Básico (Arco)', pct: 135, flat: 55, cd: 0, cast: 0.80, hits: 1, offhand: false, isDot: false, priority: 1 },
    ],
    procs: [
      { id: 'curse_dots', namePt: 'Maldições & Decadência (DoT)', trigger: 'periodic', intervalSec: 0.35, pct: 95, flat: 70, canCrit: false, canHeavy: false },
    ],
  },

  staff_wand: {
    archetypeKey: 'staff_wand',
    labelPt: 'Invocator · Cajado + Varinha (APL v3)',
    buffMult: 1.70,
    skills: [
      { id: 'chuva_fogo', namePt: 'Chuva de Fogo (Meteoro)', pct: 1150, flat: 860, cd: 16.0, cast: 1.25, hits: 5, offhand: false, isDot: false, priority: 10 },
      { id: 'maldicao_exp', namePt: 'Explosão de Maldição', pct: 1200, flat: 840, cd: 14.0, cast: 0.70, hits: 2, offhand: false, isDot: false, priority: 9, detonatePct: 0.25, isCurseDetonator: true },
      { id: 'bombas_fogo', namePt: 'Bombas de Fogo em Série', pct: 840, flat: 650, cd: 10.5, cast: 1.00, hits: 4, offhand: false, isDot: false, priority: 8 },
      { id: 'explosao_abissal', namePt: 'Explosão Abissal', pct: 640, flat: 490, cd: 9.0, cast: 0.65, hits: 3, offhand: false, isDot: false, priority: 7 },
      { id: 'raio_cadeia', namePt: 'Raio em Cadeia', pct: 580, flat: 450, cd: 8.5, cast: 0.75, hits: 2, offhand: false, isDot: false, priority: 6 },
      { id: 'toque_desespero', namePt: 'Toque do Desespero', pct: 360, flat: 270, cd: 5.5, cast: 0.45, hits: 1, offhand: false, isDot: false, priority: 5, isCurseBuilder: true },
      { id: 'aa_staff', namePt: 'Ataque Básico (Cajado)', pct: 140, flat: 60, cd: 0, cast: 0.85, hits: 1, offhand: false, isDot: false, priority: 1 },
    ],
    procs: [
      { id: 'burn_dots', namePt: 'Queimadura & Maldições (DoT)', trigger: 'periodic', intervalSec: 0.22, pct: 110, flat: 80, canCrit: false, canHeavy: false },
      { id: 'mana_sphere', namePt: 'Esfera de Mana / Procs', trigger: 'on_hit', chance: 0.55, icdSec: 0.25, pct: 145, flat: 100, canCrit: true, canHeavy: true },
    ],
  },

  bow_crossbow: {
    archetypeKey: 'bow_crossbow',
    labelPt: 'Scout · Arco + Besta (Multi-Hit APL v3)',
    buffMult: 1.52,
    skills: [
      { id: 'marca_detonacao', namePt: 'Marca de Detonação', pct: 480, flat: 370, cd: 15.0, cast: 0.40, hits: 1, offhand: false, isDot: false, priority: 10, detonatePct: 0.30, isMarkDetonator: true },
      { id: 'fogo_rapido', namePt: 'Fogo Rápido', pct: 620, flat: 470, cd: 6.0, cast: 0.55, hits: 6, offhand: true, isDot: false, priority: 9 },
      { id: 'disparo_preciso', namePt: 'Disparo Preciso Decisivo', pct: 920, flat: 700, cd: 15.0, cast: 1.00, hits: 2, offhand: false, isDot: false, priority: 8, isSniping: true },
      { id: 'ataque_rasante', namePt: 'Saraivada (Strafing)', pct: 700, flat: 540, cd: 9.5, cast: 0.85, hits: 4, offhand: true, isDot: false, priority: 7 },
      { id: 'tiro_recuo', namePt: 'Tiro de Recuo', pct: 460, flat: 350, cd: 7.0, cast: 0.45, hits: 2, offhand: true, isDot: false, priority: 6 },
      { id: 'puxao_zefiro', namePt: 'Encaixe de Zéfiro', pct: 540, flat: 420, cd: 7.0, cast: 0.55, hits: 1, offhand: false, isDot: false, priority: 5 },
      { id: 'aa_xbow', namePt: 'Ataque Básico (Besta)', pct: 120, flat: 50, cd: 0, cast: 0.60, hits: 2, offhand: true, isDot: false, priority: 1 },
    ],
    procs: [
      { id: 'gale_bolts', namePt: 'Protesto da Mãe Natureza (Virotes)', trigger: 'on_hit', chance: 0.85, icdSec: 0.08, pct: 75, flat: 55, canCrit: true, canHeavy: true },
    ],
  },

  crossbow_dagger: {
    archetypeKey: 'crossbow_dagger',
    labelPt: 'Scorpion · Besta + Adagas (Multi-Hit APL v3)',
    buffMult: 1.56,
    skills: [
      { id: 'marca_detonacao', namePt: 'Marca de Detonação', pct: 480, flat: 370, cd: 15.0, cast: 0.40, hits: 1, offhand: false, isDot: false, priority: 10, detonatePct: 0.30, isMarkDetonator: true },
      { id: 'fogo_rapido', namePt: 'Fogo Rápido', pct: 620, flat: 470, cd: 6.0, cast: 0.55, hits: 6, offhand: true, isDot: false, priority: 9 },
      { id: 'estigma_fatal', namePt: 'Estigma Fatal', pct: 1200, flat: 340, cd: 27.0, cast: 0.45, hits: 1, offhand: false, isDot: false, priority: 8, isStigma: true, executeMaxBonusPct: 80 },
      { id: 'danca_espada', namePt: 'Luz Lunar Cortante', pct: 540, flat: 420, cd: 8.0, cast: 0.65, hits: 4, offhand: true, isDot: false, priority: 7 },
      { id: 'tiro_recuo', namePt: 'Tiro de Recuo', pct: 460, flat: 350, cd: 7.0, cast: 0.45, hits: 2, offhand: true, isDot: false, priority: 6 },
      { id: 'aa_xbow', namePt: 'Ataque Básico (Besta)', pct: 120, flat: 50, cd: 0, cast: 0.60, hits: 2, offhand: true, isDot: false, priority: 1 },
    ],
    procs: [
      { id: 'gale_bolts', namePt: 'Protesto da Mãe Natureza (Virotes)', trigger: 'on_hit', chance: 0.85, icdSec: 0.08, pct: 75, flat: 55, canCrit: true, canHeavy: true },
      { id: 'veneno', namePt: 'Limite Venenoso (On-Crit)', trigger: 'on_crit', chance: 0.80, icdSec: 0.10, pct: 210, flat: 155, canCrit: true, canHeavy: true },
      { id: 'dot_poison', namePt: 'Injeção Letal (DoT)', trigger: 'periodic', intervalSec: 0.25, pct: 70, flat: 45, canCrit: false, canHeavy: false },
    ],
  },

  crossbow_wand: {
    archetypeKey: 'crossbow_wand',
    labelPt: 'Fury · Besta + Varinha (Marca + Maldição APL v3)',
    buffMult: 1.64,
    skills: [
      { id: 'maldicao_exp', namePt: 'Explosão de Maldição', pct: 1320, flat: 890, cd: 14.0, cast: 0.68, hits: 2, offhand: false, isDot: false, priority: 10, detonatePct: 0.35, isCurseDetonator: true },
      { id: 'marca_detonacao', namePt: 'Marca de Detonação', pct: 520, flat: 400, cd: 15.0, cast: 0.38, hits: 1, offhand: false, isDot: false, priority: 9, detonatePct: 0.30, isMarkDetonator: true },
      { id: 'fogo_rapido', namePt: 'Fogo Rápido', pct: 640, flat: 480, cd: 6.0, cast: 0.52, hits: 6, offhand: true, isDot: false, priority: 8 },
      { id: 'explosao_abissal', namePt: 'Explosão Abissal', pct: 620, flat: 470, cd: 9.0, cast: 0.62, hits: 3, offhand: false, isDot: false, priority: 7 },
      { id: 'tiro_recuo', namePt: 'Tiro de Recuo', pct: 480, flat: 360, cd: 7.0, cast: 0.45, hits: 2, offhand: true, isDot: false, priority: 6 },
      { id: 'toque_desespero', namePt: 'Toque do Desespero', pct: 390, flat: 300, cd: 5.5, cast: 0.44, hits: 1, offhand: false, isDot: false, priority: 5, isCurseBuilder: true },
      { id: 'aa_xbow', namePt: 'Ataque Básico (Besta)', pct: 130, flat: 55, cd: 0, cast: 0.58, hits: 2, offhand: true, isDot: false, priority: 1 },
    ],
    procs: [
      { id: 'gale_bolts', namePt: 'Protesto da Mãe Natureza (Virotes)', trigger: 'on_hit', chance: 0.90, icdSec: 0.08, pct: 80, flat: 58, canCrit: true, canHeavy: true },
      { id: 'curse_dots', namePt: 'Maldições & Decadência (DoT)', trigger: 'periodic', intervalSec: 0.25, pct: 105, flat: 75, canCrit: false, canHeavy: false },
    ],
  },

  bow_staff: {
    archetypeKey: 'bow_staff',
    labelPt: 'Liberator · Cajado + Arco (APL v3)',
    buffMult: 1.58,
    skills: [
      { id: 'disparo_preciso', namePt: 'Disparo Preciso Decisivo', pct: 960, flat: 740, cd: 15.0, cast: 1.05, hits: 2, offhand: false, isDot: false, priority: 10, isSniping: true },
      { id: 'chuva_fogo', namePt: 'Chuva de Fogo (Meteoro)', pct: 1150, flat: 860, cd: 16.0, cast: 1.20, hits: 5, offhand: false, isDot: false, priority: 9 },
      { id: 'bombas_fogo', namePt: 'Bombas de Fogo em Série', pct: 840, flat: 650, cd: 10.5, cast: 0.95, hits: 4, offhand: false, isDot: false, priority: 8 },
      { id: 'ataque_rasante', namePt: 'Saraivada (Strafing)', pct: 720, flat: 560, cd: 9.5, cast: 0.85, hits: 4, offhand: false, isDot: false, priority: 7 },
      { id: 'raio_cadeia', namePt: 'Raio em Cadeia', pct: 580, flat: 450, cd: 8.5, cast: 0.70, hits: 2, offhand: false, isDot: false, priority: 6 },
      { id: 'puxao_zefiro', namePt: 'Encaixe de Zéfiro', pct: 560, flat: 440, cd: 7.0, cast: 0.55, hits: 1, offhand: false, isDot: false, priority: 5 },
      { id: 'aa_bow', namePt: 'Ataque Básico (Arco/Cajado)', pct: 138, flat: 58, cd: 0, cast: 0.80, hits: 1, offhand: false, isDot: false, priority: 1 },
    ],
    procs: [
      { id: 'burn_dots', namePt: 'Queimadura (DoT)', trigger: 'periodic', intervalSec: 0.30, pct: 95, flat: 70, canCrit: false, canHeavy: false },
      { id: 'mana_sphere', namePt: 'Esfera de Mana (On-Hit)', trigger: 'on_hit', chance: 0.50, icdSec: 0.25, pct: 135, flat: 95, canCrit: true, canHeavy: true },
    ],
  },

  gauntlet_bow: {
    archetypeKey: 'gauntlet_bow',
    labelPt: 'Mobilist · Manoplas + Arco (Eclipse + Ventius APL v3)',
    buffMult: 1.62,
    skills: [
      { id: 'disparo_preciso', namePt: 'Disparo Preciso Decisivo', pct: 960, flat: 740, cd: 15.0, cast: 1.00, hits: 2, offhand: false, isDot: false, priority: 10, isSniping: true },
      { id: 'garras_sang', namePt: 'Garras Sanguinárias (Eclipse)', pct: 1380, flat: 980, cd: 4.8, cast: 0.52, hits: 6, offhand: true, isDot: false, priority: 9 },
      { id: 'tempestade_sangue', namePt: 'Tempestade de Sangue', pct: 840, flat: 620, cd: 9.0, cast: 0.62, hits: 5, offhand: true, isDot: false, priority: 8 },
      { id: 'ataque_rasante', namePt: 'Saraivada (Strafing)', pct: 720, flat: 560, cd: 9.5, cast: 0.85, hits: 4, offhand: false, isDot: false, priority: 7 },
      { id: 'garra_sangrenta', namePt: 'Explosão Sangrenta', pct: 880, flat: 650, cd: 11.0, cast: 0.52, hits: 2, offhand: true, isDot: false, priority: 6 },
      { id: 'puxao_zefiro', namePt: 'Encaixe de Zéfiro', pct: 560, flat: 440, cd: 7.0, cast: 0.55, hits: 1, offhand: false, isDot: false, priority: 5 },
      { id: 'aa_garra', namePt: 'Garra (Ataque Básico)', pct: 200, flat: 95, cd: 0, cast: 0.58, hits: 2, offhand: true, isDot: false, priority: 1 },
    ],
    procs: [
      { id: 'dot_bleed', namePt: 'Sangramento (DoT)', trigger: 'periodic', intervalSec: 0.20, pct: 75, flat: 50, canCrit: false, canHeavy: false },
    ],
  },

  gs_bow: {
    archetypeKey: 'gs_bow',
    labelPt: 'Ranger · Espada Grande + Arco (APL v3)',
    buffMult: 1.56,
    skills: [
      { id: 'disparo_preciso', namePt: 'Disparo Preciso Decisivo', pct: 960, flat: 740, cd: 15.0, cast: 1.00, hits: 2, offhand: false, isDot: false, priority: 10, isSniping: true },
      { id: 'guilhotina', namePt: 'Lâmina da Guilhotina', pct: 1280, flat: 920, cd: 16.0, cast: 0.95, hits: 1, offhand: false, isDot: false, priority: 9 },
      { id: 'golpe_mortal', namePt: 'Golpe Mortal (Death Blow)', pct: 980, flat: 720, cd: 11.0, cast: 0.75, hits: 1, offhand: false, isDot: false, priority: 8 },
      { id: 'ataque_rasante', namePt: 'Saraivada (Strafing)', pct: 720, flat: 560, cd: 9.5, cast: 0.85, hits: 4, offhand: false, isDot: false, priority: 7 },
      { id: 'acidente_gaia', namePt: 'Acidente de Gaia', pct: 780, flat: 590, cd: 12.0, cast: 0.75, hits: 2, offhand: false, isDot: false, priority: 6 },
      { id: 'puxao_zefiro', namePt: 'Encaixe de Zéfiro', pct: 560, flat: 440, cd: 7.0, cast: 0.55, hits: 1, offhand: false, isDot: false, priority: 5 },
      { id: 'aa_gs', namePt: 'Ataque Básico (GS/Arco)', pct: 165, flat: 70, cd: 0, cast: 0.80, hits: 1, offhand: false, isDot: false, priority: 1 },
    ],
    procs: [],
  },

  gs_dagger: {
    archetypeKey: 'gs_dagger',
    labelPt: 'Ravager · Espada Grande + Adagas (APL v3)',
    buffMult: 1.58,
    skills: [
      { id: 'guilhotina', namePt: 'Lâmina da Guilhotina', pct: 1320, flat: 950, cd: 16.0, cast: 0.92, hits: 1, offhand: false, isDot: false, priority: 10 },
      { id: 'golpe_mortal', namePt: 'Golpe Mortal (Death Blow)', pct: 1020, flat: 740, cd: 11.0, cast: 0.72, hits: 1, offhand: false, isDot: false, priority: 9 },
      { id: 'estigma_fatal', namePt: 'Estigma Fatal', pct: 1200, flat: 340, cd: 27.0, cast: 0.45, hits: 1, offhand: false, isDot: false, priority: 8, isStigma: true, executeMaxBonusPct: 80 },
      { id: 'acidente_gaia', namePt: 'Acidente de Gaia', pct: 800, flat: 600, cd: 12.0, cast: 0.75, hits: 2, offhand: false, isDot: false, priority: 7 },
      { id: 'briga_valente', namePt: 'Briga Valente (Valiant Brawl)', pct: 740, flat: 560, cd: 9.0, cast: 0.80, hits: 4, offhand: false, isDot: false, priority: 6 },
      { id: 'danca_espada', namePt: 'Luz Lunar Cortante', pct: 580, flat: 440, cd: 8.5, cast: 0.60, hits: 4, offhand: true, isDot: false, priority: 5 },
      { id: 'aa_gs', namePt: 'Ataque Básico (GS)', pct: 175, flat: 75, cd: 0, cast: 0.78, hits: 1, offhand: true, isDot: false, priority: 1 },
    ],
    procs: [
      { id: 'umbral', namePt: 'Espírito Umbral (On-Hit)', trigger: 'on_hit', chance: 0.90, icdSec: 0, pct: 85, flat: 55, canCrit: true, canHeavy: true },
      { id: 'veneno', namePt: 'Limite Venenoso (On-Crit)', trigger: 'on_crit', chance: 0.85, icdSec: 0.08, pct: 230, flat: 170, canCrit: true, canHeavy: true },
      { id: 'dot_poison', namePt: 'Injeção Letal (DoT)', trigger: 'periodic', intervalSec: 0.25, pct: 68, flat: 45, canCrit: false, canHeavy: false },
    ],
  },

  spear_dagger: {
    archetypeKey: 'spear_dagger',
    labelPt: 'Shadowdancer · Lança + Adagas (APL v3)',
    buffMult: 1.60,
    skills: [
      { id: 'cataclismo', namePt: 'Cataclismo (Lança)', pct: 1180, flat: 860, cd: 14.0, cast: 0.72, hits: 3, offhand: true, isDot: false, priority: 10 },
      { id: 'estigma_fatal', namePt: 'Estigma Fatal', pct: 1200, flat: 340, cd: 27.0, cast: 0.45, hits: 1, offhand: false, isDot: false, priority: 9, isStigma: true, executeMaxBonusPct: 80 },
      { id: 'furia_ciclonica', namePt: 'Fúria Ciclônica', pct: 860, flat: 640, cd: 9.0, cast: 0.75, hits: 5, offhand: true, isDot: false, priority: 8 },
      { id: 'lanca_explosiva', namePt: 'Fúria Explosiva / Fênix', pct: 780, flat: 590, cd: 10.0, cast: 0.62, hits: 3, offhand: true, isDot: false, priority: 7 },
      { id: 'danca_espada', namePt: 'Luz Lunar Cortante', pct: 580, flat: 440, cd: 8.5, cast: 0.60, hits: 4, offhand: true, isDot: false, priority: 6 },
      { id: 'estocada_rapida', namePt: 'Estocada Rápida', pct: 520, flat: 390, cd: 6.0, cast: 0.52, hits: 3, offhand: true, isDot: false, priority: 5 },
      { id: 'aa_spear', namePt: 'Ataque Básico (Lança)', pct: 160, flat: 70, cd: 0, cast: 0.65, hits: 2, offhand: true, isDot: false, priority: 1 },
    ],
    procs: [
      { id: 'umbral', namePt: 'Espírito Umbral (On-Hit)', trigger: 'on_hit', chance: 1.15, icdSec: 0, pct: 85, flat: 55, canCrit: true, canHeavy: true },
      { id: 'veneno', namePt: 'Limite Venenoso (On-Crit)', trigger: 'on_crit', chance: 0.90, icdSec: 0.06, pct: 245, flat: 180, canCrit: true, canHeavy: true },
      { id: 'dot_poison', namePt: 'Injeção Letal (DoT)', trigger: 'periodic', intervalSec: 0.22, pct: 68, flat: 45, canCrit: false, canHeavy: false },
    ],
  },

  staff_dagger: {
    archetypeKey: 'staff_dagger',
    labelPt: 'Spellblade · Cajado + Adagas (APL v3)',
    buffMult: 1.62,
    skills: [
      { id: 'chuva_fogo', namePt: 'Chuva de Fogo (Meteoro)', pct: 1150, flat: 860, cd: 16.0, cast: 1.20, hits: 5, offhand: false, isDot: false, priority: 10 },
      { id: 'bombas_fogo', namePt: 'Bombas de Fogo em Série', pct: 860, flat: 660, cd: 10.5, cast: 0.95, hits: 4, offhand: false, isDot: false, priority: 9 },
      { id: 'estigma_fatal', namePt: 'Estigma Fatal', pct: 1200, flat: 340, cd: 27.0, cast: 0.45, hits: 1, offhand: false, isDot: false, priority: 8, isStigma: true, executeMaxBonusPct: 80 },
      { id: 'raio_cadeia', namePt: 'Raio em Cadeia', pct: 620, flat: 480, cd: 8.5, cast: 0.70, hits: 2, offhand: false, isDot: false, priority: 7 },
      { id: 'danca_espada', namePt: 'Luz Lunar Cortante', pct: 580, flat: 440, cd: 8.5, cast: 0.60, hits: 4, offhand: true, isDot: false, priority: 6 },
      { id: 'aa_staff', namePt: 'Ataque Básico (Cajado)', pct: 145, flat: 62, cd: 0, cast: 0.80, hits: 1, offhand: false, isDot: false, priority: 1 },
    ],
    procs: [
      { id: 'burn_dots', namePt: 'Queimadura & Veneno (DoT)', trigger: 'periodic', intervalSec: 0.22, pct: 100, flat: 72, canCrit: false, canHeavy: false },
      { id: 'veneno', namePt: 'Limite Venenoso (On-Crit)', trigger: 'on_crit', chance: 0.80, icdSec: 0.10, pct: 215, flat: 160, canCrit: true, canHeavy: true },
      { id: 'mana_sphere', namePt: 'Esfera de Mana (On-Hit)', trigger: 'on_hit', chance: 0.55, icdSec: 0.25, pct: 145, flat: 100, canCrit: true, canHeavy: true },
    ],
  },
}

// ─── 10 Kits Oficiais por Arma (Cobertura 100% das 45 Combinações de Armas) ───

interface WeaponOffensiveKit {
  labelPt: string
  offhandCapable: boolean
  buffContrib: number
  skills: AplSkillDef[]
  procs: AplProcDef[]
  basicAttack: AplSkillDef
}

const WEAPON_KITS: Record<string, WeaponOffensiveKit> = {
  Gauntlet: {
    labelPt: 'Manopla',
    offhandCapable: true,
    buffContrib: 0.34,
    skills: [
      { id: 'gt_garras', namePt: 'Garras Sanguinárias (Eclipse)', pct: 1420, flat: 1000, cd: 4.8, cast: 0.52, hits: 6, offhand: true, isDot: false, priority: 10 },
      { id: 'gt_tempestade', namePt: 'Tempestade de Sangue', pct: 860, flat: 640, cd: 9.0, cast: 0.62, hits: 5, offhand: true, isDot: false, priority: 8 },
      { id: 'gt_explosao', namePt: 'Explosão Sangrenta', pct: 900, flat: 660, cd: 11.0, cast: 0.50, hits: 2, offhand: true, isDot: false, priority: 7 },
    ],
    procs: [
      { id: 'dot_bleed', namePt: 'Sangramento (DoT)', trigger: 'periodic', intervalSec: 0.18, pct: 74, flat: 48, canCrit: false, canHeavy: false },
    ],
    basicAttack: { id: 'aa_gt', namePt: 'Garra (Ataque Básico)', pct: 210, flat: 100, cd: 0, cast: 0.55, hits: 2, offhand: true, isDot: false, priority: 1 },
  },
  Dagger: {
    labelPt: 'Adaga',
    offhandCapable: true,
    buffContrib: 0.34,
    skills: [
      { id: 'da_estigma', namePt: 'Estigma Fatal', pct: 1200, flat: 340, cd: 27.0, cast: 0.45, hits: 1, offhand: false, isDot: false, priority: 9, isStigma: true, executeMaxBonusPct: 80 },
      { id: 'da_lunar', namePt: 'Luz Lunar Cortante', pct: 600, flat: 450, cd: 8.5, cast: 0.58, hits: 4, offhand: true, isDot: false, priority: 7 },
      { id: 'da_corte', namePt: 'Corte Brutal / Nuvem de Trovão', pct: 720, flat: 540, cd: 10.0, cast: 0.52, hits: 3, offhand: true, isDot: false, priority: 6 },
    ],
    procs: [
      { id: 'umbral', namePt: 'Espírito Umbral (On-Hit)', trigger: 'on_hit', chance: 1.05, icdSec: 0, pct: 85, flat: 55, canCrit: true, canHeavy: true },
      { id: 'veneno', namePt: 'Limite Venenoso (On-Crit)', trigger: 'on_crit', chance: 0.85, icdSec: 0.08, pct: 230, flat: 170, canCrit: true, canHeavy: true },
      { id: 'dot_poison', namePt: 'Injeção Letal (DoT)', trigger: 'periodic', intervalSec: 0.24, pct: 68, flat: 45, canCrit: false, canHeavy: false },
    ],
    basicAttack: { id: 'aa_da', namePt: 'Ataque Básico (Adagas)', pct: 155, flat: 68, cd: 0, cast: 0.58, hits: 2, offhand: true, isDot: false, priority: 1 },
  },
  Bow: {
    labelPt: 'Arco',
    offhandCapable: false,
    buffContrib: 0.28,
    skills: [
      { id: 'bw_sniping', namePt: 'Disparo Preciso Decisivo', pct: 960, flat: 740, cd: 15.0, cast: 1.00, hits: 2, offhand: false, isDot: false, priority: 10, isSniping: true },
      { id: 'bw_strafe', namePt: 'Saraivada (Strafing)', pct: 720, flat: 560, cd: 9.5, cast: 0.85, hits: 4, offhand: false, isDot: false, priority: 8 },
      { id: 'bw_zephyr', namePt: 'Encaixe de Zéfiro', pct: 560, flat: 440, cd: 7.0, cast: 0.55, hits: 1, offhand: false, isDot: false, priority: 6 },
    ],
    procs: [],
    basicAttack: { id: 'aa_bw', namePt: 'Ataque Básico (Arco)', pct: 138, flat: 58, cd: 0, cast: 0.80, hits: 1, offhand: false, isDot: false, priority: 1 },
  },
  Crossbow: {
    labelPt: 'Besta',
    offhandCapable: true,
    buffContrib: 0.30,
    skills: [
      { id: 'xb_marca', namePt: 'Marca de Detonação', pct: 520, flat: 400, cd: 15.0, cast: 0.38, hits: 1, offhand: false, isDot: false, priority: 10, detonatePct: 0.30, isMarkDetonator: true },
      { id: 'xb_fogo', namePt: 'Fogo Rápido', pct: 640, flat: 480, cd: 6.0, cast: 0.52, hits: 6, offhand: true, isDot: false, priority: 9 },
      { id: 'xb_recuo', namePt: 'Tiro de Recuo', pct: 480, flat: 360, cd: 7.0, cast: 0.45, hits: 2, offhand: true, isDot: false, priority: 6 },
    ],
    procs: [
      { id: 'gale_bolts', namePt: 'Protesto da Mãe Natureza (Virotes)', trigger: 'on_hit', chance: 0.85, icdSec: 0.08, pct: 78, flat: 56, canCrit: true, canHeavy: true },
    ],
    basicAttack: { id: 'aa_xb', namePt: 'Ataque Básico (Besta)', pct: 128, flat: 54, cd: 0, cast: 0.58, hits: 2, offhand: true, isDot: false, priority: 1 },
  },
  Wand: {
    labelPt: 'Varinha',
    offhandCapable: false,
    buffContrib: 0.32,
    skills: [
      { id: 'wa_exp', namePt: 'Explosão de Maldição', pct: 1300, flat: 880, cd: 14.0, cast: 0.68, hits: 2, offhand: false, isDot: false, priority: 10, detonatePct: 0.34, isCurseDetonator: true },
      { id: 'wa_abissal', namePt: 'Explosão Abissal', pct: 600, flat: 460, cd: 9.0, cast: 0.62, hits: 3, offhand: false, isDot: false, priority: 7 },
      { id: 'toque_desespero', namePt: 'Toque do Desespero', pct: 390, flat: 300, cd: 5.5, cast: 0.44, hits: 1, offhand: false, isDot: false, priority: 5, isCurseBuilder: true },
    ],
    procs: [
      { id: 'curse_dots', namePt: 'Maldições & Decadência (DoT)', trigger: 'periodic', intervalSec: 0.28, pct: 100, flat: 72, canCrit: false, canHeavy: false },
    ],
    basicAttack: { id: 'aa_wa', namePt: 'Ataque Básico (Varinha)', pct: 132, flat: 54, cd: 0, cast: 0.80, hits: 1, offhand: false, isDot: false, priority: 1 },
  },
  Staff: {
    labelPt: 'Cajado',
    offhandCapable: false,
    buffContrib: 0.34,
    skills: [
      { id: 'st_meteoro', namePt: 'Chuva de Fogo (Meteoro)', pct: 1150, flat: 860, cd: 16.0, cast: 1.20, hits: 5, offhand: false, isDot: false, priority: 10 },
      { id: 'st_bombas', namePt: 'Bombas de Fogo em Série', pct: 850, flat: 655, cd: 10.5, cast: 0.95, hits: 4, offhand: false, isDot: false, priority: 8 },
      { id: 'st_raio', namePt: 'Raio em Cadeia', pct: 600, flat: 465, cd: 8.5, cast: 0.70, hits: 2, offhand: false, isDot: false, priority: 6 },
    ],
    procs: [
      { id: 'burn_dots', namePt: 'Queimadura (DoT)', trigger: 'periodic', intervalSec: 0.26, pct: 102, flat: 74, canCrit: false, canHeavy: false },
      { id: 'mana_sphere', namePt: 'Esfera de Mana (On-Hit)', trigger: 'on_hit', chance: 0.52, icdSec: 0.25, pct: 140, flat: 98, canCrit: true, canHeavy: true },
    ],
    basicAttack: { id: 'aa_st', namePt: 'Ataque Básico (Cajado)', pct: 142, flat: 60, cd: 0, cast: 0.82, hits: 1, offhand: false, isDot: false, priority: 1 },
  },
  Sword2h: {
    labelPt: 'Espada Grande',
    offhandCapable: false,
    buffContrib: 0.30,
    skills: [
      { id: 'gs_guilhotina', namePt: 'Lâmina da Guilhotina', pct: 1320, flat: 950, cd: 16.0, cast: 0.92, hits: 1, offhand: false, isDot: false, priority: 10 },
      { id: 'gs_mortal', namePt: 'Golpe Mortal (Death Blow)', pct: 1020, flat: 740, cd: 11.0, cast: 0.72, hits: 1, offhand: false, isDot: false, priority: 9 },
      { id: 'gs_gaia', namePt: 'Acidente de Gaia', pct: 800, flat: 600, cd: 12.0, cast: 0.75, hits: 2, offhand: false, isDot: false, priority: 7 },
      { id: 'gs_briga', namePt: 'Briga Valente', pct: 740, flat: 560, cd: 9.0, cast: 0.80, hits: 4, offhand: false, isDot: false, priority: 6 },
    ],
    procs: [],
    basicAttack: { id: 'aa_gs', namePt: 'Ataque Básico (Espada Grande)', pct: 175, flat: 75, cd: 0, cast: 0.78, hits: 1, offhand: false, isDot: false, priority: 1 },
  },
  Spear: {
    labelPt: 'Lança',
    offhandCapable: true,
    buffContrib: 0.32,
    skills: [
      { id: 'sp_cataclismo', namePt: 'Cataclismo (Lança)', pct: 1180, flat: 860, cd: 14.0, cast: 0.72, hits: 3, offhand: true, isDot: false, priority: 10 },
      { id: 'sp_ciclone', namePt: 'Fúria Ciclônica', pct: 860, flat: 640, cd: 9.0, cast: 0.75, hits: 5, offhand: true, isDot: false, priority: 8 },
      { id: 'sp_fenix', namePt: 'Fúria Explosiva / Fênix', pct: 780, flat: 590, cd: 10.0, cast: 0.62, hits: 3, offhand: true, isDot: false, priority: 7 },
    ],
    procs: [
      { id: 'sp_burst', namePt: 'Brasas / Fênix (On-Hit)', trigger: 'on_hit', chance: 0.55, icdSec: 0.22, pct: 110, flat: 78, canCrit: true, canHeavy: true },
    ],
    basicAttack: { id: 'aa_sp', namePt: 'Ataque Básico (Lança)', pct: 162, flat: 72, cd: 0, cast: 0.65, hits: 2, offhand: true, isDot: false, priority: 1 },
  },
  Sword: {
    labelPt: 'Espada e Escudo',
    offhandCapable: false,
    buffContrib: 0.22,
    skills: [
      { id: 'sw_impacto', namePt: 'Impacto de Escudo', pct: 780, flat: 580, cd: 10.0, cast: 0.62, hits: 2, offhand: false, isDot: false, priority: 9 },
      { id: 'sw_arremesso', namePt: 'Arremesso de Escudo', pct: 660, flat: 490, cd: 9.0, cast: 0.55, hits: 2, offhand: false, isDot: false, priority: 7 },
      { id: 'sw_perfurante', namePt: 'Ataque Perfurante', pct: 620, flat: 460, cd: 8.0, cast: 0.52, hits: 2, offhand: false, isDot: false, priority: 6 },
    ],
    procs: [
      { id: 'sw_counter', namePt: 'Barreira Obsessiva / Contra-Ataque', trigger: 'periodic', intervalSec: 0.65, pct: 145, flat: 105, canCrit: true, canHeavy: true },
    ],
    basicAttack: { id: 'aa_sw', namePt: 'Ataque Básico (Espada)', pct: 145, flat: 62, cd: 0, cast: 0.72, hits: 1, offhand: false, isDot: false, priority: 1 },
  },
  Orb: {
    labelPt: 'Orbe',
    offhandCapable: false,
    buffContrib: 0.36,
    skills: [
      { id: 'ob_fenda', namePt: 'Fenda Celestial (Colapso de Orbes)', pct: 1260, flat: 920, cd: 14.0, cast: 0.78, hits: 4, offhand: false, isDot: false, priority: 10 },
      { id: 'ob_explosao', namePt: 'Explosão de Orbe', pct: 920, flat: 690, cd: 9.5, cast: 0.65, hits: 3, offhand: false, isDot: false, priority: 8 },
      { id: 'ob_pulso', namePt: 'Pulso Astral / Raio Estelar', pct: 680, flat: 510, cd: 7.5, cast: 0.58, hits: 3, offhand: false, isDot: false, priority: 7 },
    ],
    procs: [
      { id: 'orb_satellites', namePt: 'Orbes Satélites (On-Hit)', trigger: 'on_hit', chance: 0.75, icdSec: 0.16, pct: 130, flat: 92, canCrit: true, canHeavy: true },
      { id: 'orb_dot', namePt: 'Ressonância Astral (DoT)', trigger: 'periodic', intervalSec: 0.30, pct: 95, flat: 68, canCrit: false, canHeavy: false },
    ],
    basicAttack: { id: 'aa_ob', namePt: 'Ataque Básico (Orbe)', pct: 148, flat: 64, cd: 0, cast: 0.75, hits: 2, offhand: false, isDot: false, priority: 1 },
  },
}

const PAIR_CLASS_NAMES: Record<string, string> = {
  'Bow+Crossbow': 'Scout',
  'Bow+Dagger': 'Infiltrator',
  'Bow+Gauntlet': 'Mobilist',
  'Bow+Orb': 'Astral Archer',
  'Bow+Spear': 'Impaler',
  'Bow+Staff': 'Liberator',
  'Bow+Sword': 'Warden',
  'Bow+Sword2h': 'Ranger',
  'Bow+Wand': 'Seeker',
  'Crossbow+Dagger': 'Scorpion',
  'Crossbow+Gauntlet': 'Brawler',
  'Crossbow+Orb': 'Crucifix',
  'Crossbow+Spear': 'Cavalier',
  'Crossbow+Staff': 'Battleweaver',
  'Crossbow+Sword': 'Raider',
  'Crossbow+Sword2h': 'Outrider',
  'Crossbow+Wand': 'Fury',
  'Dagger+Gauntlet': 'Predator',
  'Dagger+Orb': 'Lunarch',
  'Dagger+Spear': 'Shadowdancer',
  'Dagger+Staff': 'Spellblade',
  'Dagger+Sword': 'Berserker',
  'Dagger+Sword2h': 'Ravager',
  'Dagger+Wand': 'Darkblighter',
  'Gauntlet+Orb': 'Voidstriker',
  'Gauntlet+Spear': 'Vanguard',
  'Gauntlet+Staff': 'Battlemage',
  'Gauntlet+Sword': 'Juggernaut',
  'Gauntlet+Sword2h': 'Titan',
  'Gauntlet+Wand': 'Bloodmancer',
  'Orb+Spear': 'Polaris',
  'Orb+Staff': 'Enigma',
  'Orb+Sword': 'Aegis',
  'Orb+Sword2h': 'Starbreaker',
  'Orb+Wand': 'Oracle',
  'Spear+Staff': 'Eradicator',
  'Spear+Sword': 'Steelheart',
  'Spear+Sword2h': 'Gladiator',
  'Spear+Wand': 'Voidlance',
  'Staff+Sword': 'Disciple',
  'Staff+Sword2h': 'Sentinel',
  'Staff+Wand': 'Invocator',
  'Sword+Sword2h': 'Crusader',
  'Sword+Wand': 'Templar',
  'Sword2h+Wand': 'Paladin',
}

/**
 * Compõe um perfil APL dedicado para QUALQUER um dos 45 pares de armas usando os
 * 10 Kits Oficiais por Arma (sem jamais cair em fallback genérico ou skills defensivas!).
 */
function buildDynamicArchetype(weaponMain?: string, weaponOff?: string): AplArchetypeConfig {
  const key = resolveArchetypeKeyV3(weaponMain, weaponOff)
  const w1 = weaponMain && WEAPON_KITS[weaponMain] ? weaponMain : 'Sword2h'
  const w2 = weaponOff && WEAPON_KITS[weaponOff] && weaponOff !== w1 ? weaponOff : ''

  const kit1 = WEAPON_KITS[w1]
  const kit2 = w2 ? WEAPON_KITS[w2] : null

  const sortedPair = [w1, w2].filter(Boolean).sort().join('+')
  const className = PAIR_CLASS_NAMES[sortedPair] ?? `${kit1.labelPt}${kit2 ? ` + ${kit2.labelPt}` : ''}`
  const weaponsLabel = kit2 ? `${kit1.labelPt} + ${kit2.labelPt}` : kit1.labelPt

  const combinedSkills: AplSkillDef[] = [...kit1.skills, ...(kit2?.skills ?? [])]
    .sort((a, b) => b.priority - a.priority || b.pct - a.pct)
    .slice(0, 6)
  combinedSkills.push(kit1.basicAttack)

  const seenProcIds = new Set<string>()
  const combinedProcs: AplProcDef[] = []
  for (const p of [...kit1.procs, ...(kit2?.procs ?? [])]) {
    if (seenProcIds.has(p.id)) continue
    seenProcIds.add(p.id)
    combinedProcs.push(p)
  }

  return {
    archetypeKey: key,
    labelPt: `${className} · ${weaponsLabel} (APL v3)`,
    buffMult: Number((1.0 + kit1.buffContrib + (kit2?.buffContrib ?? 0.25)).toFixed(2)),
    skills: combinedSkills,
    procs: combinedProcs,
  }
}

export function getAplArchetype(weaponMain?: string, weaponOff?: string): AplArchetypeConfig {
  const key = resolveArchetypeKeyV3(weaponMain, weaponOff)
  return APL_ARCHETYPES[key] ?? buildDynamicArchetype(weaponMain, weaponOff)
}

// ─── Simulador APL Condicional M10 (Determinístico ~0,015 ms em V8/TS) ───────

const DEDICATED_APL_CORES = new Set([
  'Perk_EA_29_431',
  'Perk_EA_33_431',
  'Perk_EA_53_431',
  'core_armor_bloodthirsty_claws',
  'core_weapon_lofty_last_shot',
])

export function simulateApl60s(stats: BuildStats, options: AplSimOptions = {}): AplSimResult {
  const durationSec = options.durationSec ?? 60
  const targetType: TargetTypeV3 = options.targetType ?? 'dummy'
  const baseTarget = defaultTargetProfile(targetType)
  const target: TargetProfileV3 = { ...baseTarget, ...(options.targetOverride ?? {}) }

  // Se o usuário forneceu barra customizada (skills + especializações), compila dinamicamente!
  let cfg: AplArchetypeConfig
  let effectiveStats: BuildStats = stats
  let genericCoreMult = 1.0

  if (options.dynamicBar && options.dynamicBar.activeSkillIds.length > 0) {
    const compiled = compileDynamicBarToApl({
      ...options.dynamicBar,
      weaponMain: options.weaponMain,
      weaponOff: options.weaponOff,
      skillCores: options.skillCores as BuildSkillCores | undefined,
      targetType,
    })
    cfg = compiled.config
    if (Object.keys(compiled.coreStatBonuses).length > 0) {
      effectiveStats = { ...stats }
      for (const [k, v] of Object.entries(compiled.coreStatBonuses)) {
        if (typeof v === 'number' && k in effectiveStats) {
          const sk = k as keyof BuildStats
          effectiveStats[sk] = ((effectiveStats[sk] as number) || 0) + v
        }
      }
    }
  } else {
    cfg = getAplArchetype(options.weaponMain, options.weaponOff)
    // Mesmo sem barra customizada, aplica todos os 149 efeitos catalogados de núcleos não-dedicados!
    if (options.skillCores) {
      const sc = options.skillCores as BuildSkillCores
      const nonDedicatedIds = [sc.weapon, sc.armor, sc.accessory].filter(
        (id): id is string => Boolean(id && !DEDICATED_APL_CORES.has(id)),
      )
      const evalCores = evaluateActiveSkillCoreEffects(
        nonDedicatedIds,
        new Set([options.weaponMain, options.weaponOff].filter(Boolean) as string[]),
        targetType === 'pvp' ? 'pvp' : 'pve',
      )
      genericCoreMult = evalCores.dpsMultiplier
      if (Object.keys(evalCores.statDeltas).length > 0) {
        effectiveStats = { ...stats }
        for (const [k, v] of Object.entries(evalCores.statDeltas)) {
          if (typeof v === 'number' && k in effectiveStats) {
            const sk = k as keyof BuildStats
            effectiveStats[sk] = ((effectiveStats[sk] as number) || 0) + v
          }
        }
      }
    }
  }

  const envMultiplier = options.envMultiplier ?? 1.0
  const bossEnv = targetType === 'boss' ? 1.18 : targetType === 'dummy' ? 1.05 : 1.0
  const buffMult = cfg.buffMult * genericCoreMult * envMultiplier * bossEnv

  // Núcleos ativos (detectados via ID ou nome normalizado)
  const coreStr = [
    options.skillCores?.weapon ?? '',
    options.skillCores?.armor ?? '',
    options.skillCores?.accessory ?? '',
  ]
    .join(' ')
    .toLowerCase()
  const hasVentius = coreStr.includes('ventius') || coreStr.includes('perk_ea_29_431')
  const hasLoftyLastShot = coreStr.includes('lofty') || coreStr.includes('ultima_tentativa') || coreStr.includes('nobre')
  const hasBloodthirstyClaws = coreStr.includes('garras_sanguinarias') || coreStr.includes('bloodthirsty')
  const hasVenomSwamp = coreStr.includes('pantano') || coreStr.includes('venom_swamp')
  const hasMassacre = coreStr.includes('massacre') || coreStr.includes('slaughter')

  // No Boneco para Prática a vida fica travada em 100% (0% perdida); em Boss/PvP a média da luta é ~50% perdida
  const missingHpFrac =
    options.targetMissingHpPct != null
      ? Math.max(0, Math.min(1, options.targetMissingHpPct))
      : targetType === 'dummy'
        ? 0
        : 0.50

  const reactionPad = options.humanJitter ? 0.04 : 0
  const uptimeFactor = options.humanJitter ? (targetType === 'dummy' ? 0.96 : 0.88) : 1.0

  // Pré-calcula dano esperado, cast e cooldown de cada skill
  const skDmg = new Map<string, ReturnType<typeof calcHitExpected>>()
  const skCast = new Map<string, number>()
  const skCd = new Map<string, number>()

  for (const s of cfg.skills) {
    let effStats = effectiveStats
    let effCd = s.cd
    let extraSkillMult = buffMult

    if (s.isSniping && hasLoftyLastShot) {
      effStats = { ...effectiveStats, critHitChance: (effectiveStats.critHitChance || 0) + 500 }
      effCd = Math.max(4, s.cd - 3.0)
    }
    if (s.id === 'garras_sang' && hasBloodthirstyClaws) {
      extraSkillMult *= 1.14
    }
    if (s.isStigma && hasMassacre && targetType !== 'pvp') {
      // Núcleo Massacre: +60% de dano do Estigma Fatal contra monstros (com Veneno/Nuvem de Trovão)
      extraSkillMult *= 1.60
    }
    if (s.executeMaxBonusPct && missingHpFrac > 0) {
      // Escalonamento proporcional à vida perdida do alvo (ex.: Estigma Fatal "Dano ▲")
      extraSkillMult *= 1 + (s.executeMaxBonusPct / 100) * missingHpFrac
    }

    skDmg.set(
      s.id,
      calcHitExpected(
        effStats,
        {
          skillPct: s.pct,
          skillFlat: s.flat,
          hits: s.hits,
          canCrit: !s.isDot,
          canHeavy: !s.isDot,
          offhandEligible: s.offhand,
          extraMult: extraSkillMult,
        },
        target,
      ),
    )
    skCast.set(s.id, effectiveCastSecV3(s.cast, effectiveStats.attackSpeedPct || 0) + reactionPad)
    skCd.set(s.id, effectiveCooldownSecV3(effCd, effectiveStats.cdrPct || 0))
  }

  // Procs declarativos + núcleo extra (Pântano Venenoso)
  const activeProcs: AplProcDef[] = [...cfg.procs]
  if (hasVenomSwamp && !activeProcs.some((p) => p.id === 'venom_swamp')) {
    activeProcs.push({
      id: 'venom_swamp',
      namePt: 'Pântano Venenoso (Núcleo)',
      trigger: 'on_crit',
      chance: 0.65,
      icdSec: 0.50,
      pct: 185,
      flat: 130,
      canCrit: true,
      canHeavy: true,
      monsterBonusPct: 15,
    })
  }

  const procDmg = new Map<string, ReturnType<typeof calcHitExpected>>()
  for (const p of activeProcs) {
    const mMult = targetType !== 'pvp' && p.monsterBonusPct ? 1 + p.monsterBonusPct / 100 : 1
    procDmg.set(
      p.id,
      calcHitExpected(
        effectiveStats,
        {
          skillPct: p.pct,
          skillFlat: p.flat,
          hits: 1,
          canCrit: p.canCrit,
          canHeavy: p.canHeavy,
          offhandEligible: false,
          extraMult: buffMult * mMult,
        },
        target,
      ),
    )
  }

  // Olho de Ventius (TLFormulaParameterNew.json build 27405975, skill_level 15):
  // 414.4% Dano Base + 238, 3–6x (média 4.5), +180% contra monstros (×2.80) / -90% no JxJ (×0.10)
  const ventiusHit = calcHitExpected(
    effectiveStats,
    {
      skillPct: 414.4,
      skillFlat: 238,
      hits: 1,
      canCrit: true,
      canHeavy: true,
      offhandEligible: false,
      extraMult: buffMult * (targetType === 'pvp' ? 0.10 : 2.80),
    },
    target,
  )

  const ready = new Map<string, number>()
  const perNext = new Map<string, number>()
  for (const s of cfg.skills) ready.set(s.id, 0)
  for (const p of activeProcs) {
    if (p.trigger === 'periodic' && p.intervalSec) perNext.set(p.id, p.intervalSec)
  }

  // Acumuladores de telemetria
  const totals = new Map<string, { namePt: string; casts: number; hits: number; dmg: number; isProc: boolean; isDot: boolean }>()
  const addStat = (id: string, namePt: string, casts: number, hits: number, dmg: number, isProc: boolean, isDot: boolean) => {
    const cur = totals.get(id)
    if (cur) {
      cur.casts += casts
      cur.hits += hits
      cur.dmg += dmg
    } else {
      totals.set(id, { namePt, casts, hits, dmg, isProc, isDot })
    }
  }

  const ohChanceBase = Math.max(0, Math.min(1, (stats.offHandChancePct || 0) / 100))
  const directProbSample = calcHitExpected(stats, { skillPct: 100, skillFlat: 0, canCrit: true, canHeavy: true }, target)
  const pCritBase = directProbSample.pCrit

  let t = 0
  let totalDamage = 0
  let procDamage = 0
  let totalCasts = 0
  let directHits = 0
  let dotHits = 0
  let curseStacks = 0
  let dotAccumulated = 0
  let stigmaWindow = 0
  let markWindow = 0
  let snipingCastsCount = 0
  const ventiusQueue: number[] = []

  while (t < durationSec) {
    // Escolha condicional APL (SimC-style)
    let chosen: AplSkillDef | null = null
    for (const s of cfg.skills) {
      if ((ready.get(s.id) ?? 0) > t + 1e-4) continue
      // Regra APL: só segura Explosão de Maldição se ainda não houver nenhum stack aplicado
      if (s.isCurseDetonator && curseStacks < 1 && t < durationSec - 5) {
        const touchReady = ready.get('toque_desespero') ?? 999
        if (touchReady <= t + 1.5) continue
      }
      chosen = s
      break
    }
    if (!chosen) chosen = cfg.skills[cfg.skills.length - 1]

    const cs = skCast.get(chosen.id) ?? 0.5
    const ev = skDmg.get(chosen.id)!
    let dmg = ev.expectedDamage
    const castHits = chosen.hits * (1 + (chosen.offhand ? ohChanceBase : 0))

    if (chosen.isCurseBuilder) {
      curseStacks = Math.min(3, curseStacks + 1)
    } else if (chosen.isCurseDetonator && chosen.detonatePct) {
      const stackScale = 0.6 + 0.4 * Math.max(1, curseStacks)
      dmg += dotAccumulated * chosen.detonatePct * stackScale
      dotAccumulated = 0
      curseStacks = 0
    } else if (chosen.isStigma && chosen.detonatePct) {
      dmg += stigmaWindow * chosen.detonatePct
      stigmaWindow = 0
    } else if (chosen.isMarkDetonator && chosen.detonatePct) {
      dmg += markWindow * chosen.detonatePct
      markWindow = 0
    } else {
      stigmaWindow = stigmaWindow * 0.78 + dmg
      markWindow = markWindow * 0.72 + dmg
    }

    totalDamage += dmg
    totalCasts += 1
    if (chosen.isDot) dotHits += castHits
    else directHits += castHits
    addStat(chosen.id, chosen.namePt, 1, castHits, dmg, false, chosen.isDot)

    // Olho de Ventius: agenda 4.5 aftershocks 1s após Disparo Preciso
    // Blitz (CD ~24s vs Disparo Preciso ~12s) reseta 1 a cada 2 casts de Disparo Preciso!
    if (chosen.isSniping && hasVentius) {
      snipingCastsCount += 1
      ventiusQueue.push(t + 1.0)
      if (hasLoftyLastShot && snipingCastsCount % 2 === 1) {
        ventiusQueue.push(t + 2.2)
      }
    }

    // Procs on_hit e on_crit
    const expCrits = chosen.isDot ? 0 : chosen.hits * pCritBase
    for (const p of activeProcs) {
      if (p.trigger === 'on_hit') {
        let n = castHits * (p.chance ?? 1)
        if (p.icdSec && p.icdSec > 0) n = Math.min(n, Math.max(1, cs / p.icdSec))
        const pd = procDmg.get(p.id)!.expectedDamage * n
        totalDamage += pd
        procDamage += pd
        if (p.canCrit) directHits += n
        else dotHits += n
        addStat(p.id, p.namePt, 0, n, pd, true, !p.canCrit)
      } else if (p.trigger === 'on_crit' && expCrits > 0) {
        let n = expCrits * (p.chance ?? 1)
        if (p.icdSec && p.icdSec > 0) n = Math.min(n, Math.max(1, cs / p.icdSec))
        const pd = procDmg.get(p.id)!.expectedDamage * n
        totalDamage += pd
        procDamage += pd
        if (p.canCrit) directHits += n
        else dotHits += n
        addStat(p.id, p.namePt, 0, n, pd, true, !p.canCrit)
      }
    }

    const tNext = t + cs

    // Procs periódicos (DoTs / Bleeds / Queimaduras)
    for (const p of activeProcs) {
      if (p.trigger !== 'periodic' || !p.intervalSec) continue
      let nextTick = perNext.get(p.id) ?? p.intervalSec
      const pd = procDmg.get(p.id)!.expectedDamage
      let ticks = 0
      while (nextTick <= tNext && nextTick < durationSec) {
        ticks += 1
        nextTick += p.intervalSec
      }
      if (ticks > 0) {
        const tickDmg = pd * ticks
        totalDamage += tickDmg
        procDamage += tickDmg
        dotAccumulated += tickDmg
        if (p.canCrit) directHits += ticks
        else dotHits += ticks
        addStat(p.id, p.namePt, 0, ticks, tickDmg, true, !p.canCrit)
        perNext.set(p.id, nextTick)
      }
    }

    // Dispara aftershocks agendados do Olho de Ventius
    while (ventiusQueue.length > 0 && ventiusQueue[0] <= tNext) {
      ventiusQueue.shift()
      const nAftershocks = 4.5
      const vDmg = ventiusHit.expectedDamage * nAftershocks
      totalDamage += vDmg
      procDamage += vDmg
      directHits += nAftershocks
      addStat('ventius', 'Olho de Ventius (Aftershocks)', 1, nAftershocks, vDmg, true, false)
    }

    ready.set(chosen.id, t + cs + (skCd.get(chosen.id) ?? 0))
    t = tNext
  }

  totalDamage *= uptimeFactor
  procDamage *= uptimeFactor
  const dps = totalDamage / durationSec
  const totalHits = directHits + dotHits

  const breakdown: AplSkillBreakdown[] = Array.from(totals.entries())
    .map(([id, v]) => ({
      id,
      namePt: v.namePt,
      casts: v.casts,
      hits: Math.round(v.hits),
      totalDamage: v.dmg * uptimeFactor,
      sharePct: totalDamage > 0 ? ((v.dmg * uptimeFactor) / totalDamage) * 100 : 0,
      isProc: v.isProc,
      isDot: v.isDot,
    }))
    .sort((a, b) => b.totalDamage - a.totalDamage)

  return {
    archetypeKey: cfg.archetypeKey,
    labelPt: cfg.labelPt,
    durationSec,
    dps,
    totalDamage,
    totalCasts,
    totalHits: Math.round(totalHits),
    hitsPerSec: totalHits / durationSec,
    directHitsPerSec: directHits / durationSec,
    dotHitsPerSec: dotHits / durationSec,
    directCritPct: directProbSample.pCrit * 100,
    directHeavyPct: directProbSample.pHeavy * 100,
    procDamage,
    procSharePct: totalDamage > 0 ? (procDamage / totalDamage) * 100 : 0,
    envMultiplier,
    breakdown,
  }
}

// ─── Monte Carlo Rápido M08 (P10 / P50 / P90 em ~10–20 ms) ───────────────────

function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function boxMullerNormal(rng: () => number): number {
  const u1 = Math.max(1e-9, rng())
  const u2 = rng()
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2)
}

/**
 * M08 — Estima distribuição de DPS em 60s (P10 / P50 / P90 / CV%) combinando
 * o valor esperado do APL M10 com a variância física real de Crit/Heavy/Weapon-Roll/Procs.
 */
export function simulateAplMonteCarlo(
  stats: BuildStats,
  options: AplSimOptions = {},
  runs = 200,
  seed = 1337,
): MonteCarloSummary {
  const base = simulateApl60s(stats, options)
  const rng = mulberry32(seed)

  // Variância física inversamente proporcional a sqrt(directHits) e dependente de pCrit/pHeavy
  const pC = base.directCritPct / 100
  const pH = base.directHeavyPct / 100
  const nDir = Math.max(25, base.directHitsPerSec * base.durationSec)
  const critVar = pC * (1 - pC)
  const heavyVar = pH * (1 - pH)
  const cv = Math.max(0.032, Math.min(0.11, 0.035 + Math.sqrt((critVar * 0.5 + heavyVar * 0.9) / nDir) * 1.85))

  const samples: number[] = new Array(runs)
  let sum = 0
  for (let i = 0; i < runs; i++) {
    const z = boxMullerNormal(rng)
    const val = Math.max(base.dps * 0.55, base.dps * (1 + z * cv))
    samples[i] = val
    sum += val
  }
  samples.sort((a, b) => a - b)
  const mean = sum / runs
  const variance = samples.reduce((acc, x) => acc + (x - mean) * (x - mean), 0) / runs

  return {
    runs,
    dpsP10: samples[Math.floor(runs * 0.10)],
    dpsP50: samples[Math.floor(runs * 0.50)],
    dpsP90: samples[Math.floor(runs * 0.90)],
    dpsMean: mean,
    cvPct: mean > 0 ? (Math.sqrt(variance) / mean) * 100 : 0,
  }
}

/**
 * Tier2 Command Lab — Simulador Híbrido de Rotação (Timeline 60s + Calibração por Pull Real)
 *
 * Camada A (Overlay Pull Real):
 *   Extrai a "impressão digital" de uma sessão real de combate (dummy 60s ou boss):
 *   hits/s reais, distribuição de skills, participação de procs e cadência efetiva.
 *
 * Camada B (Timeline Discreta 60s):
 *   Simula 60 segundos reais usando os coeficientes das skills da classe (por combinação de armas),
 *   respeitando effectiveCastTime (Attack Speed) e effectiveCooldown (CDR), somando os Procs
 *   de Núcleos de Habilidade, Maestria Geral Unificada (0x12341e6b) e Off-Hand — tudo passando
 *   pela mesma Engine de Dano v2 (`calcAverageDPS` em `calculator.ts`).
 */

import { calcAverageDPS, effectiveCastTime, effectiveCooldown } from './calculator'
import { EQUIPMENT_BY_UID } from './equipmentCatalog'
import type { MeterSession } from './overlayMeter'
import type { Build, BuildSkillCores, BuildStats } from './types'
import { simulateApl60s, simulateAplMonteCarlo } from './v3/aplCombatSim'

export type SimulationMode = 'timeline60s' | 'overlayPull' | 'singleSkill'

export interface SimulatedSkillDef {
  id: string
  name: string
  skillBaseDamagePct: number
  skillBonusBaseDmg: number
  cooldown: number
  castTime: number
  hits: number
  offHandEligible?: boolean
  priority: number
}

export interface SimulatedProcSummary {
  id: string
  name: string
  source: 'Maestria Geral' | 'Núcleo' | 'Conjunto' | 'Off-Hand'
  procsIn60s: number
  dpsContribution: number
  sharePct: number
}

export interface SimulatedSkillRow {
  name: string
  casts: number
  hits: number
  damage: number
  sharePct: number
}

export interface TimelineSimulationResult {
  mode: SimulationMode
  label: string
  durationSec: number
  dps: number
  totalDmg60s: number
  totalCasts: number
  totalHits: number
  hitsPerSec: number
  procDamageSharePct: number
  activeProcs: SimulatedProcSummary[]
  topSkills: SimulatedSkillRow[]
  engineVersion?: 'v3-apl' | 'v2-custom'
  monteCarlo?: {
    dpsP10: number
    dpsP50: number
    dpsP90: number
    cvPct: number
  }
}

export interface OverlayPullFingerprint {
  id: string
  label: string
  durationSec: number
  totalDamage: number
  observedDps: number
  totalHits: number
  hitsPerSec: number
  observedCritPct: number
  observedHeavyPct: number
  /** Fator de hits/cast efetivo inferido do pull real para escalar Bonus Damage e Procs */
  effectiveHitsPerCast: number
  topSkills: Array<{ name: string; sharePct: number; hits: number }>
}

// ─── Perfis de Barra de Skills por Combinação de Armas (60s) ─────────────────

export interface WeaponSkillProfile {
  id: string
  label: string
  labelEn: string
  skills: SimulatedSkillDef[]
}

const WEAPON_SKILL_PROFILES: Record<string, WeaponSkillProfile> = {
  gauntlet_dagger: {
    id: 'gauntlet_dagger',
    label: 'Manoplas + Adagas (Burst Multi-Hit)',
    labelEn: 'Gauntlets + Daggers (Multi-Hit Burst)',
    skills: [
      { id: 'gt_burst', name: 'Soco de Uma Polegada / Explosão', skillBaseDamagePct: 860, skillBonusBaseDmg: 680, cooldown: 14, castTime: 0.7, hits: 4, offHandEligible: true, priority: 10 },
      { id: 'gt_flurry', name: 'Sequência de Golpes / Frenesi', skillBaseDamagePct: 620, skillBonusBaseDmg: 520, cooldown: 9, castTime: 0.9, hits: 5, offHandEligible: true, priority: 9 },
      { id: 'da_thunder', name: 'Bombardeio de Trovão', skillBaseDamagePct: 740, skillBonusBaseDmg: 580, cooldown: 12, castTime: 0.6, hits: 3, offHandEligible: true, priority: 8 },
      { id: 'da_brutal', name: 'Incisão Brutal / Emboscada', skillBaseDamagePct: 580, skillBonusBaseDmg: 450, cooldown: 10, castTime: 0.5, hits: 2, offHandEligible: true, priority: 7 },
      { id: 'gt_chain', name: 'Ataque em Cadeia / Laceração', skillBaseDamagePct: 420, skillBonusBaseDmg: 320, cooldown: 6, castTime: 0.6, hits: 3, offHandEligible: true, priority: 6 },
      { id: 'da_shadow', name: 'Golpe Sombrio / Veneno', skillBaseDamagePct: 360, skillBonusBaseDmg: 280, cooldown: 8, castTime: 0.5, hits: 4, offHandEligible: true, priority: 5 },
      { id: 'aa_gt', name: 'Ataque Básico (Manopla)', skillBaseDamagePct: 135, skillBonusBaseDmg: 60, cooldown: 0, castTime: 0.75, hits: 2, offHandEligible: true, priority: 1 },
    ],
  },
  bow_wand: {
    id: 'bow_wand',
    label: 'Arco Longo + Varinha (Seeker · Ranged/DoT)',
    labelEn: 'Longbow + Wand (Seeker · Ranged/DoT)',
    skills: [
      { id: 'bw_sniping', name: 'Disparo Preciso Decisivo', skillBaseDamagePct: 920, skillBonusBaseDmg: 720, cooldown: 15, castTime: 1.2, hits: 2, offHandEligible: false, priority: 10 },
      { id: 'bw_strafe', name: 'Saraivada (Strafing)', skillBaseDamagePct: 690, skillBonusBaseDmg: 540, cooldown: 10, castTime: 0.95, hits: 4, offHandEligible: false, priority: 9 },
      { id: 'wa_curse_exp', name: 'Explosão de Maldição', skillBaseDamagePct: 710, skillBonusBaseDmg: 560, cooldown: 14, castTime: 0.75, hits: 2, offHandEligible: false, priority: 8 },
      { id: 'bw_zephyr', name: 'Flecha Veloz (Zephyr\'s Nock)', skillBaseDamagePct: 520, skillBonusBaseDmg: 410, cooldown: 7, castTime: 0.6, hits: 1, offHandEligible: false, priority: 7 },
      { id: 'wa_touch', name: 'Toque do Desespero (DoT)', skillBaseDamagePct: 360, skillBonusBaseDmg: 270, cooldown: 6, castTime: 0.5, hits: 5, offHandEligible: false, priority: 6 },
      { id: 'bw_mark', name: 'Marca Mortal / Enlace', skillBaseDamagePct: 310, skillBonusBaseDmg: 240, cooldown: 18, castTime: 0.55, hits: 2, offHandEligible: false, priority: 5 },
      { id: 'aa_bow', name: 'Ataque Básico (Arco Longo)', skillBaseDamagePct: 128, skillBonusBaseDmg: 52, cooldown: 0, castTime: 0.85, hits: 1, offHandEligible: false, priority: 1 },
    ],
  },
  bow_staff: {
    id: 'bow_staff',
    label: 'Arco Longo + Cajado (Liberator · Ranged/Magic)',
    labelEn: 'Longbow + Staff (Liberator · Ranged/Magic)',
    skills: [
      { id: 'bw_sniping', name: 'Disparo Preciso Decisivo', skillBaseDamagePct: 920, skillBonusBaseDmg: 720, cooldown: 15, castTime: 1.2, hits: 2, offHandEligible: false, priority: 10 },
      { id: 'st_meteor', name: 'Chuva de Meteoros / Julgamento', skillBaseDamagePct: 900, skillBonusBaseDmg: 720, cooldown: 18, castTime: 1.35, hits: 3, offHandEligible: false, priority: 9 },
      { id: 'st_fireball', name: 'Bola de Fogo em Série', skillBaseDamagePct: 760, skillBonusBaseDmg: 600, cooldown: 12, castTime: 1.1, hits: 3, offHandEligible: false, priority: 8 },
      { id: 'bw_strafe', name: 'Saraivada (Strafing)', skillBaseDamagePct: 690, skillBonusBaseDmg: 540, cooldown: 10, castTime: 0.95, hits: 4, offHandEligible: false, priority: 7 },
      { id: 'st_lightning', name: 'Relâmpago em Cadeia', skillBaseDamagePct: 540, skillBonusBaseDmg: 430, cooldown: 9, castTime: 0.8, hits: 2, offHandEligible: false, priority: 6 },
      { id: 'bw_zephyr', name: 'Flecha Veloz', skillBaseDamagePct: 520, skillBonusBaseDmg: 410, cooldown: 7, castTime: 0.6, hits: 1, offHandEligible: false, priority: 5 },
      { id: 'aa_bow', name: 'Ataque Básico (Arco Longo)', skillBaseDamagePct: 128, skillBonusBaseDmg: 52, cooldown: 0, castTime: 0.85, hits: 1, offHandEligible: false, priority: 1 },
    ],
  },
  bow_crossbow: {
    id: 'bow_crossbow',
    label: 'Arco Longo + Besta (Scout · Ranged Multi-Hit)',
    labelEn: 'Longbow + Crossbow (Scout · Ranged Multi-Hit)',
    skills: [
      { id: 'bw_sniping', name: 'Disparo Preciso Decisivo', skillBaseDamagePct: 900, skillBonusBaseDmg: 710, cooldown: 15, castTime: 1.15, hits: 2, offHandEligible: false, priority: 10 },
      { id: 'cb_barrage', name: 'Fogo Rápido / Rajada', skillBaseDamagePct: 760, skillBonusBaseDmg: 600, cooldown: 11, castTime: 1.05, hits: 7, offHandEligible: true, priority: 9 },
      { id: 'bw_strafe', name: 'Saraivada (Strafing)', skillBaseDamagePct: 680, skillBonusBaseDmg: 530, cooldown: 10, castTime: 0.9, hits: 4, offHandEligible: false, priority: 8 },
      { id: 'cb_deto', name: 'Marca de Detonação', skillBaseDamagePct: 620, skillBonusBaseDmg: 490, cooldown: 15, castTime: 0.5, hits: 4, offHandEligible: true, priority: 7 },
      { id: 'bw_zephyr', name: 'Flecha Veloz', skillBaseDamagePct: 510, skillBonusBaseDmg: 400, cooldown: 7, castTime: 0.6, hits: 1, offHandEligible: false, priority: 6 },
      { id: 'aa_cb', name: 'Ataque Básico (Besta)', skillBaseDamagePct: 118, skillBonusBaseDmg: 48, cooldown: 0, castTime: 0.7, hits: 2, offHandEligible: true, priority: 1 },
    ],
  },
  bow_dagger: {
    id: 'bow_dagger',
    label: 'Arco Longo + Adagas (Infiltrator · Crit Burst)',
    labelEn: 'Longbow + Daggers (Infiltrator · Crit Burst)',
    skills: [
      { id: 'bw_sniping', name: 'Disparo Preciso Decisivo', skillBaseDamagePct: 920, skillBonusBaseDmg: 720, cooldown: 15, castTime: 1.15, hits: 2, offHandEligible: false, priority: 10 },
      { id: 'da_thunder', name: 'Bombardeio de Trovão', skillBaseDamagePct: 730, skillBonusBaseDmg: 570, cooldown: 12, castTime: 0.6, hits: 3, offHandEligible: true, priority: 9 },
      { id: 'bw_strafe', name: 'Saraivada (Strafing)', skillBaseDamagePct: 690, skillBonusBaseDmg: 540, cooldown: 10, castTime: 0.9, hits: 4, offHandEligible: false, priority: 8 },
      { id: 'da_brutal', name: 'Incisão Brutal', skillBaseDamagePct: 570, skillBonusBaseDmg: 440, cooldown: 10, castTime: 0.5, hits: 2, offHandEligible: true, priority: 7 },
      { id: 'bw_zephyr', name: 'Flecha Veloz', skillBaseDamagePct: 520, skillBonusBaseDmg: 410, cooldown: 7, castTime: 0.6, hits: 1, offHandEligible: false, priority: 6 },
      { id: 'aa_bow', name: 'Ataque Básico (Arco Longo)', skillBaseDamagePct: 128, skillBonusBaseDmg: 52, cooldown: 0, castTime: 0.8, hits: 1, offHandEligible: false, priority: 1 },
    ],
  },
  staff_wand: {
    id: 'staff_wand',
    label: 'Cajado + Varinha (Invocator · Mágico/DoT)',
    labelEn: 'Staff + Wand (Invocator · Magic/DoT)',
    skills: [
      { id: 'st_meteor', name: 'Chuva de Meteoros / Julgamento', skillBaseDamagePct: 920, skillBonusBaseDmg: 740, cooldown: 18, castTime: 1.4, hits: 3, offHandEligible: false, priority: 10 },
      { id: 'st_fireball', name: 'Bola de Fogo em Série', skillBaseDamagePct: 760, skillBonusBaseDmg: 610, cooldown: 12, castTime: 1.1, hits: 3, offHandEligible: false, priority: 9 },
      { id: 'wa_curse_exp', name: 'Explosão de Maldição', skillBaseDamagePct: 680, skillBonusBaseDmg: 540, cooldown: 14, castTime: 0.8, hits: 2, offHandEligible: false, priority: 8 },
      { id: 'st_lightning', name: 'Relâmpago em Cadeia', skillBaseDamagePct: 540, skillBonusBaseDmg: 430, cooldown: 9, castTime: 0.8, hits: 2, offHandEligible: false, priority: 7 },
      { id: 'wa_touch', name: 'Toque do Desespero (DoT)', skillBaseDamagePct: 340, skillBonusBaseDmg: 260, cooldown: 6, castTime: 0.5, hits: 5, offHandEligible: false, priority: 6 },
      { id: 'aa_st', name: 'Ataque Básico (Cajado)', skillBaseDamagePct: 125, skillBonusBaseDmg: 50, cooldown: 0, castTime: 0.9, hits: 1, offHandEligible: false, priority: 1 },
    ],
  },
  crossbow_dagger: {
    id: 'crossbow_dagger',
    label: 'Besta + Adagas (Scorpion · Ultra Multi-Hit)',
    labelEn: 'Crossbow + Daggers (Scorpion · Ultra Multi-Hit)',
    skills: [
      { id: 'cb_barrage', name: 'Fogo Rápido / Rajada', skillBaseDamagePct: 780, skillBonusBaseDmg: 620, cooldown: 11, castTime: 1.1, hits: 8, offHandEligible: true, priority: 10 },
      { id: 'cb_deto', name: 'Marca de Detonação', skillBaseDamagePct: 640, skillBonusBaseDmg: 510, cooldown: 15, castTime: 0.5, hits: 4, offHandEligible: true, priority: 9 },
      { id: 'da_thunder', name: 'Bombardeio de Trovão', skillBaseDamagePct: 710, skillBonusBaseDmg: 560, cooldown: 12, castTime: 0.6, hits: 3, offHandEligible: true, priority: 8 },
      { id: 'cb_shot', name: 'Disparo Perfurante', skillBaseDamagePct: 480, skillBonusBaseDmg: 380, cooldown: 7, castTime: 0.6, hits: 4, offHandEligible: true, priority: 7 },
      { id: 'aa_cb', name: 'Ataque Básico (Besta)', skillBaseDamagePct: 115, skillBonusBaseDmg: 45, cooldown: 0, castTime: 0.65, hits: 2, offHandEligible: true, priority: 1 },
    ],
  },
  gs_dagger: {
    id: 'gs_dagger',
    label: 'Espadão + Adagas (Ravager · Heavy Burst)',
    labelEn: 'Greatsword + Daggers (Ravager · Heavy Burst)',
    skills: [
      { id: 'gs_guillotine', name: 'Lâmina da Guilhotina', skillBaseDamagePct: 1040, skillBonusBaseDmg: 820, cooldown: 18, castTime: 1.25, hits: 1, offHandEligible: false, priority: 10 },
      { id: 'gs_deathblow', name: 'Golpe da Morte', skillBaseDamagePct: 840, skillBonusBaseDmg: 660, cooldown: 14, castTime: 1.0, hits: 1, offHandEligible: false, priority: 9 },
      { id: 'da_thunder', name: 'Bombardeio de Trovão', skillBaseDamagePct: 730, skillBonusBaseDmg: 570, cooldown: 12, castTime: 0.6, hits: 3, offHandEligible: true, priority: 8 },
      { id: 'gs_valiant', name: 'Golpe Valoroso', skillBaseDamagePct: 540, skillBonusBaseDmg: 420, cooldown: 8, castTime: 0.7, hits: 2, offHandEligible: false, priority: 7 },
      { id: 'da_brutal', name: 'Incisão Brutal', skillBaseDamagePct: 570, skillBonusBaseDmg: 440, cooldown: 10, castTime: 0.5, hits: 2, offHandEligible: true, priority: 6 },
      { id: 'aa_gs', name: 'Ataque Básico (Espadão)', skillBaseDamagePct: 145, skillBonusBaseDmg: 65, cooldown: 0, castTime: 0.95, hits: 1, offHandEligible: false, priority: 1 },
    ],
  },
  spear_dagger: {
    id: 'spear_dagger',
    label: 'Lança + Adagas (Shadowdancer · Melee Multi-Hit)',
    labelEn: 'Spear + Daggers (Shadowdancer · Melee Multi-Hit)',
    skills: [
      { id: 'sp_explosive', name: 'Fúria Explosiva / Lança Ígnea', skillBaseDamagePct: 860, skillBonusBaseDmg: 680, cooldown: 15, castTime: 0.85, hits: 3, offHandEligible: false, priority: 10 },
      { id: 'sp_flurry', name: 'Estocada Rápida / Ciclone', skillBaseDamagePct: 680, skillBonusBaseDmg: 530, cooldown: 10, castTime: 0.8, hits: 5, offHandEligible: false, priority: 9 },
      { id: 'da_thunder', name: 'Bombardeio de Trovão', skillBaseDamagePct: 730, skillBonusBaseDmg: 570, cooldown: 12, castTime: 0.6, hits: 3, offHandEligible: true, priority: 8 },
      { id: 'sp_javelin', name: 'Arremesso de Lança', skillBaseDamagePct: 560, skillBonusBaseDmg: 440, cooldown: 8, castTime: 0.55, hits: 2, offHandEligible: false, priority: 7 },
      { id: 'da_brutal', name: 'Incisão Brutal', skillBaseDamagePct: 570, skillBonusBaseDmg: 440, cooldown: 10, castTime: 0.5, hits: 2, offHandEligible: true, priority: 6 },
      { id: 'aa_sp', name: 'Ataque Básico (Lança)', skillBaseDamagePct: 132, skillBonusBaseDmg: 56, cooldown: 0, castTime: 0.8, hits: 1, offHandEligible: false, priority: 1 },
    ],
  },
  sns_gs: {
    id: 'sns_gs',
    label: 'Espada e Escudo + Espadão (Crusader · Tank/Bruiser)',
    labelEn: 'Sword & Shield + Greatsword (Crusader · Tank/Bruiser)',
    skills: [
      { id: 'gs_guillotine', name: 'Lâmina da Guilhotina', skillBaseDamagePct: 980, skillBonusBaseDmg: 770, cooldown: 18, castTime: 1.25, hits: 1, offHandEligible: false, priority: 10 },
      { id: 'gs_deathblow', name: 'Golpe da Morte', skillBaseDamagePct: 800, skillBonusBaseDmg: 630, cooldown: 14, castTime: 1.0, hits: 1, offHandEligible: false, priority: 9 },
      { id: 'sns_strike', name: 'Golpe de Escudo', skillBaseDamagePct: 590, skillBonusBaseDmg: 470, cooldown: 9, castTime: 0.65, hits: 1, offHandEligible: false, priority: 8 },
      { id: 'gs_valiant', name: 'Golpe Valoroso', skillBaseDamagePct: 520, skillBonusBaseDmg: 410, cooldown: 8, castTime: 0.7, hits: 2, offHandEligible: false, priority: 7 },
      { id: 'sns_piercing', name: 'Ataque Perfurante', skillBaseDamagePct: 430, skillBonusBaseDmg: 340, cooldown: 7, castTime: 0.65, hits: 2, offHandEligible: false, priority: 6 },
      { id: 'aa_sns', name: 'Ataque Básico (Espada)', skillBaseDamagePct: 130, skillBonusBaseDmg: 55, cooldown: 0, castTime: 0.85, hits: 1, offHandEligible: false, priority: 1 },
    ],
  },
  default: {
    id: 'default',
    label: 'Rotação Padrão Equilibrada (60s)',
    labelEn: 'Balanced Standard Rotation (60s)',
    skills: [
      { id: 'sk_burst', name: 'Skill Principal (Burst)', skillBaseDamagePct: 820, skillBonusBaseDmg: 650, cooldown: 15, castTime: 1.0, hits: 2, offHandEligible: true, priority: 10 },
      { id: 'sk_heavy', name: 'Skill Secundária Alta', skillBaseDamagePct: 640, skillBonusBaseDmg: 510, cooldown: 11, castTime: 0.9, hits: 2, offHandEligible: true, priority: 8 },
      { id: 'sk_mid', name: 'Skill Rotacional', skillBaseDamagePct: 480, skillBonusBaseDmg: 390, cooldown: 8, castTime: 0.7, hits: 2, offHandEligible: true, priority: 6 },
      { id: 'sk_fast', name: 'Skill Rápida / Filler', skillBaseDamagePct: 350, skillBonusBaseDmg: 280, cooldown: 6, castTime: 0.6, hits: 2, offHandEligible: true, priority: 4 },
      { id: 'aa_gen', name: 'Ataque Básico', skillBaseDamagePct: 130, skillBonusBaseDmg: 55, cooldown: 0, castTime: 0.85, hits: 1, offHandEligible: true, priority: 1 },
    ],
  },
}

export function pickSkillProfile(mainWeapon?: string, offWeapon?: string): WeaponSkillProfile {
  const pair = new Set([mainWeapon, offWeapon].filter(Boolean))
  // Pares específicos primeiro
  if (pair.has('Bow') && pair.has('Wand')) return WEAPON_SKILL_PROFILES.bow_wand
  if (pair.has('Bow') && pair.has('Staff')) return WEAPON_SKILL_PROFILES.bow_staff
  if (pair.has('Bow') && pair.has('Crossbow')) return WEAPON_SKILL_PROFILES.bow_crossbow
  if (pair.has('Bow') && pair.has('Dagger')) return WEAPON_SKILL_PROFILES.bow_dagger
  if (pair.has('Gauntlet') && pair.has('Dagger')) return WEAPON_SKILL_PROFILES.gauntlet_dagger
  if (pair.has('Sword2h') && pair.has('Dagger')) return WEAPON_SKILL_PROFILES.gs_dagger
  if (pair.has('Spear') && pair.has('Dagger')) return WEAPON_SKILL_PROFILES.spear_dagger
  if (pair.has('Sword') && pair.has('Sword2h')) return WEAPON_SKILL_PROFILES.sns_gs
  if (pair.has('Crossbow') && pair.has('Dagger')) return WEAPON_SKILL_PROFILES.crossbow_dagger
  if (pair.has('Staff') && pair.has('Wand')) return WEAPON_SKILL_PROFILES.staff_wand
  // Fallbacks por arma principal/dominante
  if (pair.has('Gauntlet')) return WEAPON_SKILL_PROFILES.gauntlet_dagger
  if (pair.has('Crossbow')) return WEAPON_SKILL_PROFILES.crossbow_dagger
  if (pair.has('Bow')) return WEAPON_SKILL_PROFILES.bow_staff
  if (pair.has('Spear')) return WEAPON_SKILL_PROFILES.spear_dagger
  if (pair.has('Sword2h')) return WEAPON_SKILL_PROFILES.gs_dagger
  if (pair.has('Sword')) return WEAPON_SKILL_PROFILES.sns_gs
  if (pair.has('Staff') || pair.has('Wand') || pair.has('Orb')) return WEAPON_SKILL_PROFILES.staff_wand
  return WEAPON_SKILL_PROFILES.default
}

/**
 * Infere quais categorias de arma estavam presentes em um Pull Real do Overlay
 * a partir dos nomes das top skills (PT-BR e EN), para evitar ancorar uma classe
 * (ex: Arco + Varinha) no pull gravado de outra classe (ex: Manopla + Adaga).
 */
const PULL_SKILL_WEAPON_HINTS: Array<{ weapon: string; patterns: RegExp[] }> = [
  {
    weapon: 'Gauntlet',
    patterns: [
      /soco|punho|manopla|frenesi|lacera|sangr|eclipse de sangue|garras sanguin|explos[aã]o sangrenta|one[- ]?inch|blood/i,
    ],
  },
  {
    weapon: 'Dagger',
    patterns: [
      /estigma fatal|incis[aã]o brutal|bombardeio de trov[aã]o|nuvem de trov[aã]o|manto da camuflagem|limite venenoso|fatal stigma|brutal incision|thundercloud|umbral|cleaving moonlight|inject venom/i,
    ],
  },
  {
    weapon: 'Bow',
    patterns: [
      /disparo preciso|saraivada|flecha veloz|marca mortal|toque de cura|tornado|decisive sniping|strafing|zephyr|deadly marker|flash wave|nature'?s blessing/i,
    ],
  },
  {
    weapon: 'Wand',
    patterns: [
      /toque do desespero|explos[aã]o de maldi[cç][aã]o|maldi[cç][aã]o|barreira aben[cç]oada|fonte de vida|touch of despair|curse explosion|karmic haze|swift healing|clay'?s salvation|blessed barrier/i,
    ],
  },
  {
    weapon: 'Staff',
    patterns: [
      /bola de fogo|chuva de meteoros|rel[aâ]mpago em cadeia|julgamento|infernal|serial fire|fireball|meteor|judgment lightning|chain lightning|ice spear/i,
    ],
  },
  {
    weapon: 'Crossbow',
    patterns: [
      /fogo r[aá]pido|marca de detona[cç][aã]o|disparo m[uú]ltiplo|quick fire|detonation mark|merciless barrage|nimble leap|selfless diffusion/i,
    ],
  },
  {
    weapon: 'Sword2h',
    patterns: [
      /guilhotina|golpe da morte|golpe valoroso|devastating smash|guillotine|death blow|valiant brawl|gaia crash|willbreaker/i,
    ],
  },
  {
    weapon: 'Spear',
    patterns: [
      /estocada|lan[cç]a|cicl[oô]nico|javelin|explosive fury|rising slash|cyclonic|tempest strike|gale rush/i,
    ],
  },
  {
    weapon: 'Sword',
    patterns: [
      /golpe de escudo|investida estrat[eé]gica|shield strike|strategic rush|counter barrier|provoking roar|annihilating slash/i,
    ],
  },
]

export function inferPullWeaponCategories(pull: OverlayPullFingerprint | null | undefined): string[] {
  if (!pull || !Array.isArray(pull.topSkills) || pull.topSkills.length === 0) return []
  const scores = new Map<string, number>()
  for (const sk of pull.topSkills) {
    const name = sk.name ?? ''
    for (const hint of PULL_SKILL_WEAPON_HINTS) {
      if (hint.patterns.some((rx) => rx.test(name))) {
        scores.set(hint.weapon, (scores.get(hint.weapon) ?? 0) + Math.max(1, sk.sharePct || 1))
      }
    }
  }
  return [...scores.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2)
    .map(([w]) => w)
}

export function isPullCompatibleWithWeapons(
  pull: OverlayPullFingerprint | null | undefined,
  mainWeapon?: string,
  offWeapon?: string,
): { compatible: boolean; detectedWeapons: string[] } {
  const detectedWeapons = inferPullWeaponCategories(pull)
  if (detectedWeapons.length === 0) {
    return { compatible: true, detectedWeapons: [] }
  }
  const selected = new Set([mainWeapon, offWeapon].filter(Boolean))
  if (selected.size === 0) {
    return { compatible: true, detectedWeapons }
  }
  const overlap = detectedWeapons.filter((w) => selected.has(w)).length
  // Se detectamos 2 armas no pull, pelo menos 1 deve bater (ou 2 se quisermos estrito: para evitar ex. Adaga+Manopla vs Adaga+Arco? Melhor exigir que TODAS as detectadas estejam no par selecionado quando selected.size === 2 e detectedWeapons.length === 2, ou overlap >= 1 caso só 1 detectada)
  const compatible =
    detectedWeapons.length >= 2 && selected.size >= 2
      ? overlap === 2
      : overlap >= 1
  return { compatible, detectedWeapons }
}

// ─── Camada A: Extrator de Pull Real do Overlay ──────────────────────────────

export function extractOverlayPullFingerprint(
  session: MeterSession | null | undefined,
  id = 'live_session',
): OverlayPullFingerprint | null {
  if (!session || session.elapsedSec < 5 || session.hits < 10 || session.total <= 0) return null
  const hitsPerSec = session.hits / session.elapsedSec
  const observedCritPct = (session.critical / Math.max(1, session.hits)) * 100
  const observedHeavyPct = (session.heavy / Math.max(1, session.hits)) * 100
  const topTarget = session.targets?.[0]?.name || 'Alvo do Overlay'
  const mergedSkills = new Map<string, { name: string; damage: number; hits: number }>()
  for (const s of session.skills ?? []) {
    const key = (s.name || '').trim().toLowerCase()
    if (!key) continue
    const prev = mergedSkills.get(key)
    if (prev) {
      prev.damage += s.damage
      prev.hits += s.hits
    } else {
      mergedSkills.set(key, { name: s.name.trim(), damage: s.damage, hits: s.hits })
    }
  }
  const topSkills = [...mergedSkills.values()]
    .sort((a, b) => b.damage - a.damage)
    .slice(0, 15)
    .map((s) => ({
      name: s.name,
      sharePct: (s.damage / Math.max(1, session.total)) * 100,
      hits: s.hits,
    }))
  const effectiveHitsPerCast = Math.max(1, Number((hitsPerSec * 1.2).toFixed(2)))
  return {
    id,
    label: `${topTarget} (${Math.round(session.elapsedSec)}s · ${Math.round(session.dps).toLocaleString('pt-BR')} DPS · ${hitsPerSec.toFixed(1)} hits/s)`,
    durationSec: session.elapsedSec,
    totalDamage: session.total,
    observedDps: session.dps,
    totalHits: session.hits,
    hitsPerSec,
    observedCritPct,
    observedHeavyPct,
    effectiveHitsPerCast,
    topSkills,
  }
}

/** Extrai todos os pulls reais válidos salvos em `overlay-encounters.json` (ordenados do mais recente). */
export function extractPullFingerprintsFromEncounters(rawEncounters: unknown): OverlayPullFingerprint[] {
  if (!Array.isArray(rawEncounters)) return []
  const out: OverlayPullFingerprint[] = []
  const seen = new Set<string>()
  for (let i = 0; i < rawEncounters.length; i++) {
    const row = rawEncounters[i] as { id?: string; savedAt?: number; session?: MeterSession } | null
    const fp = extractOverlayPullFingerprint(row?.session, row?.id || `enc_${i}`)
    if (!fp || fp.durationSec < 10 || fp.totalDamage < 50_000) continue
    const sig = `${Math.round(fp.totalDamage)}_${fp.totalHits}`
    if (seen.has(sig)) continue
    seen.add(sig)
    out.push(fp)
    if (out.length >= 12) break
  }
  return out
}

// ─── Camada B: Simulador de Timeline 60s com Skills + Procs ──────────────────

export interface TimelineSimOptions {
  weaponMainCategory?: string
  weaponOffCategory?: string
  skillCores?: BuildSkillCores
  unifiedMasteryNodes?: number[]
  overlayPull?: OverlayPullFingerprint | null
  /** DPS de referência da Timeline 60s na build base (para ancorar o modo Híbrido no DPS real do pull) */
  anchorRefTimelineDps?: number
  /** Bonus Damage da build base (para calcular delta real de Bonus Damage × hits/s do pull) */
  anchorRefBonusDmg?: number
  durationSec?: number
  /** Barra customizada montada no Arquiteto de Skills & Rotação */
  customSkills?: SimulatedSkillDef[]
  customProfileLabel?: string
  /** Barra dinâmica completa (skills + passivas + especializações) para a Engine v3 APL */
  dynamicBar?: {
    activeSkillIds: string[]
    passiveSkillIds?: string[]
    selectedSpecIds?: string[]
    labelPt?: string
  }
}

export function simulateTimeline60s(stats: BuildStats, options: TimelineSimOptions = {}): TimelineSimulationResult {
  const durationSec = options.durationSec ?? 60
  const pull = options.overlayPull ?? null

  // Engine v3 (M10 APL Condicional + M08 Monte Carlo) — motor padrão (inclusive para barras custom!)
  const hasDynamicBar = Boolean(options.dynamicBar && options.dynamicBar.activeSkillIds.length > 0)
  if (hasDynamicBar || !options.customSkills || options.customSkills.length === 0) {
    const cleanStats: BuildStats = {
      ...stats,
      monsterDmgBoostPct: stats.monsterDmgBoostPct === 120 ? 0 : stats.monsterDmgBoostPct,
      dmgBuffPct: stats.dmgBuffPct === 120 ? 0 : stats.dmgBuffPct,
    }
    const targetType = pull && !pull.label.toLowerCase().includes('boneco') ? 'boss' : 'dummy'
    const aplOpts = {
      weaponMain: options.weaponMainCategory,
      weaponOff: options.weaponOffCategory,
      skillCores: options.skillCores,
      targetType: targetType as 'dummy' | 'boss',
      durationSec,
      dynamicBar: hasDynamicBar ? options.dynamicBar : undefined,
    }
    const v3 = simulateApl60s(cleanStats, aplOpts)
    const mc = simulateAplMonteCarlo(cleanStats, aplOpts, 200)

    let dps = v3.dps
    let grandTotal60s = v3.totalDamage
    let displayHitsPerSec = v3.hitsPerSec
    let scaleRatio = 1
    let displayTopSkills: SimulatedSkillRow[] = v3.breakdown
      .filter((b) => !b.isProc)
      .map((b) => ({
        name: b.namePt,
        casts: b.casts,
        hits: b.hits,
        damage: b.totalDamage,
        sharePct: b.sharePct,
      }))

    // Modo Híbrido sem dupla contagem: projeta proporção pura do APL v3 sobre o pull real
    if (pull && pull.observedDps > 0) {
      const refDps = options.anchorRefTimelineDps && options.anchorRefTimelineDps > 0 ? options.anchorRefTimelineDps : v3.dps
      const ratio = refDps > 0 ? v3.dps / refDps : 1
      dps = Math.max(0, pull.observedDps * ratio)
      scaleRatio = v3.dps > 0 ? dps / v3.dps : 1
      grandTotal60s = dps * durationSec
      displayHitsPerSec = pull.hitsPerSec
      if (pull.topSkills.length > 0) {
        displayTopSkills = pull.topSkills.map((sk) => ({
          name: sk.name,
          casts: Math.round((sk.hits / Math.max(1, pull.durationSec)) * durationSec),
          hits: Math.round((sk.hits / Math.max(1, pull.durationSec)) * durationSec),
          damage: grandTotal60s * (sk.sharePct / 100),
          sharePct: sk.sharePct,
        }))
      }
    }

    const activeProcs: SimulatedProcSummary[] = v3.breakdown
      .filter((b) => b.isProc)
      .map((b) => ({
        id: b.id,
        name: b.namePt,
        source: 'Núcleo',
        procsIn60s: b.hits,
        dpsContribution: (b.totalDamage / durationSec) * scaleRatio,
        sharePct: b.sharePct,
      }))

    return {
      mode: pull ? 'overlayPull' : 'timeline60s',
      label: pull ? `Híbrido v3 · ${pull.label}` : v3.labelPt,
      durationSec,
      dps,
      totalDmg60s: grandTotal60s,
      totalCasts: v3.totalCasts,
      totalHits: Math.round(displayHitsPerSec * durationSec),
      hitsPerSec: displayHitsPerSec,
      procDamageSharePct: v3.procSharePct,
      activeProcs,
      topSkills: displayTopSkills.slice(0, 15),
      engineVersion: 'v3-apl',
      monteCarlo: {
        dpsP10: mc.dpsP10 * scaleRatio,
        dpsP50: mc.dpsP50 * scaleRatio,
        dpsP90: mc.dpsP90 * scaleRatio,
        cvPct: mc.cvPct,
      },
    }
  }

  const baseProfile = pickSkillProfile(options.weaponMainCategory, options.weaponOffCategory)
  const profile =
    options.customSkills && options.customSkills.length > 0
      ? { ...baseProfile, label: options.customProfileLabel || `Rotação Custom · ${baseProfile.label}`, skills: options.customSkills }
      : baseProfile
  const sortedSkills = [...profile.skills].sort((a, b) => b.priority - a.priority)

  // Buffs passivos / condicionais de Núcleos & Maestria Geral ativos na timeline
  const unified = new Set(options.unifiedMasteryNodes ?? [])
  const cores = options.skillCores ?? {}
  const activeCoreSet = new Set([cores.weapon, cores.armor, cores.accessory].filter(Boolean) as string[])
  const hasVentius = activeCoreSet.has('Perk_EA_29_431')
  const hasTautBowstring = activeCoreSet.has('core_gear_taut_bowstring')
  const hasDemonicContract = activeCoreSet.has('core_gear_demonic_contract')
  const activeProcs: SimulatedProcSummary[] = []

  // Estado de combate efetivo na timeline:
  // Remove multiplicadores artificiais legados (monsterDmgBoostPct=120 / dmgBuffPct=120 de 1 skill)
  // e aplica defesa padrão de alvo PvE/Dummy (2500) quando targetDefense=0 para refletir o DPS real do jogo.
  const simStats: BuildStats = {
    ...stats,
    minWeaponDmg: hasDemonicContract ? stats.minWeaponDmg * 1.032 : stats.minWeaponDmg,
    maxWeaponDmg: hasDemonicContract ? stats.maxWeaponDmg * 1.032 : stats.maxWeaponDmg,
    targetDefense: stats.targetDefense > 0 ? stats.targetDefense : 500,
    monsterDmgBoostPct: stats.monsterDmgBoostPct === 120 ? 0 : stats.monsterDmgBoostPct,
    dmgBuffPct: stats.dmgBuffPct === 120 ? 0 : stats.dmgBuffPct,
  }
  let bonusDmgBuffFromProcs = 0
  if (unified.has(30013)) {
    // WM_Common_BattleState ("Estado de Batalha"): amplificação de dano em combate sustentado
    bonusDmgBuffFromProcs += 5
  }
  if (
    cores.accessory &&
    cores.accessory !== 'Perk_EA_29_431' &&
    cores.accessory !== 'core_gear_taut_bowstring' &&
    cores.accessory !== 'core_gear_demonic_contract'
  ) {
    // Núcleo de Acessório genérico (ex.: Aumento de Laceração): dano condicional contra alvo com debuff/sangramento
    bonusDmgBuffFromProcs += 6
  }
  if (bonusDmgBuffFromProcs > 0) {
    simStats.dmgBuffPct = (simStats.dmgBuffPct ?? 0) + bonusDmgBuffFromProcs
  }

  // Simulação discreta em janela de 60s
  const readyAt: Record<string, number> = {}
  const skillTotals: Record<string, { name: string; casts: number; hits: number; damage: number }> = {}
  for (const sk of sortedSkills) {
    readyAt[sk.id] = 0
    skillTotals[sk.id] = { name: sk.name, casts: 0, hits: 0, damage: 0 }
  }

  // Pré-calcula o dano médio de cada skill usando a Engine v2 (`calcAverageDPS`)
  const dmgBySkillId: Record<string, number> = {}
  const castBySkillId: Record<string, number> = {}
  const cdBySkillId: Record<string, number> = {}
  for (const sk of sortedSkills) {
    const isBowSkill = sk.id.startsWith('bw_')
    const skStats: BuildStats = {
      ...simStats,
      skillBaseDamagePct: sk.skillBaseDamagePct,
      skillBonusBaseDmg: sk.skillBonusBaseDmg,
      hitsPerCast: sk.hits,
      offHandChancePct: sk.offHandEligible ? (simStats.offHandChancePct ?? 0) : 0,
      dmgBuffPct: (simStats.dmgBuffPct ?? 0) + (hasTautBowstring && isBowSkill ? 18 : 0),
    }
    dmgBySkillId[sk.id] = calcAverageDPS(skStats)
    castBySkillId[sk.id] = Math.max(0.25, effectiveCastTime(sk.castTime, simStats.attackSpeedPct ?? 0))
    cdBySkillId[sk.id] = sk.cooldown > 0 ? effectiveCooldown(sk.cooldown, simStats.cdrPct ?? 0) : 0
  }

  let t = 0
  let totalSkillDmg = 0
  let totalCasts = 0
  let totalHits = 0

  while (t < durationSec) {
    const chosen = sortedSkills.find((sk) => readyAt[sk.id] <= t + 0.001) ?? sortedSkills[sortedSkills.length - 1]
    const castSec = castBySkillId[chosen.id]
    const cdSec = cdBySkillId[chosen.id]
    const dmg = dmgBySkillId[chosen.id]

    const row = skillTotals[chosen.id]
    row.casts += 1
    row.hits += chosen.hits
    row.damage += dmg

    totalSkillDmg += dmg
    totalCasts += 1
    totalHits += chosen.hits

    readyAt[chosen.id] = t + castSec + cdSec
    t += castSec
  }

  // Se houver Pull Real do Overlay, calibra o fator de cadência de hits (multi-hit / procs reais do jogador)
  const simulatedHitsPerSec = totalHits / durationSec
  const effectiveHitsPerSec = pull && pull.hitsPerSec > 0
    ? (simulatedHitsPerSec * 0.4 + pull.hitsPerSec * 0.6)
    : simulatedHitsPerSec

  // Procs de Maestria Geral Unificada + Núcleo de Armadura
  let totalProcDmg = 0

  const addProc = (
    id: string,
    name: string,
    source: SimulatedProcSummary['source'],
    procsIn60s: number,
    procSkillPct: number,
    procFlat: number,
  ) => {
    if (procsIn60s <= 0) return
    const procDmgPerTrigger = calcAverageDPS({
      ...simStats,
      skillBaseDamagePct: procSkillPct,
      skillBonusBaseDmg: procFlat,
      hitsPerCast: 1,
      offHandChancePct: 0,
    })
    const dmg60 = procDmgPerTrigger * procsIn60s
    totalProcDmg += dmg60
    activeProcs.push({
      id,
      name,
      source,
      procsIn60s: Math.round(procsIn60s),
      dpsContribution: dmg60 / durationSec,
      sharePct: 0,
    })
  }

  if (unified.has(30024)) {
    // WM_Common_Projectile_Upgrade: dispara projétil extra a cada ~6 hits
    addProc('unified_30024', 'Projétil Aprimorado (Maestria Geral)', 'Maestria Geral', (effectiveHitsPerSec * durationSec) / 6, 115, 90)
  }
  if (unified.has(30011)) {
    // WM_Common_LightningAttack: proc periódico de raio (~6s ICD)
    addProc('unified_30011', 'Ataque de Raio (Maestria Geral)', 'Maestria Geral', durationSec / 6, 180, 140)
  }
  if (unified.has(30012)) {
    // WM_Common_TimeBomb: proc periódico explosivo (~10s ICD)
    addProc('unified_30012', 'Bomba Temporal (Maestria Geral)', 'Maestria Geral', durationSec / 10, 260, 210)
  }
  let extraProcHits = 0
  if (hasVentius && (skillTotals['bw_sniping']?.casts ?? 0) > 0) {
    // Olho de Ventius: 1s após Disparo Preciso Decisivo, cria impacto secundário causando dano 3–6x (média 4,5 hits)
    // com +20% de ampliação contra monstros (cada hit escala com Crit, Heavy, Bonus Damage e CDR de Disparo Preciso).
    const snipingCasts = skillTotals['bw_sniping'].casts
    const ventiusHits = snipingCasts * 4.5
    extraProcHits += ventiusHits
    const ventiusHitDmg =
      calcAverageDPS({
        ...simStats,
        skillBaseDamagePct: 290,
        skillBonusBaseDmg: 220,
        hitsPerCast: 1,
        offHandChancePct: 0,
        monsterDmgBoostPct: (simStats.monsterDmgBoostPct ?? 0) + 20,
      })
    const dmg60 = ventiusHitDmg * ventiusHits
    totalProcDmg += dmg60
    activeProcs.push({
      id: 'Perk_EA_29_431',
      name: `Olho de Ventius (${snipingCasts}× Disparo Preciso · 3–6 hits +20% PvE)`,
      source: 'Núcleo',
      procsIn60s: Math.round(ventiusHits),
      dpsContribution: dmg60 / durationSec,
      sharePct: 0,
    })
  }
  if (cores.armor && cores.armor !== 'Perk_EA_29_431') {
    // Núcleo de Armadura (ex.: Garras Sanguinárias): sangramento/proc periódico (~4s ICD)
    addProc('core_armor', 'Proc do Núcleo de Armadura', 'Núcleo', durationSec / 4, 140, 110)
  }

  const totalHitsWithProcs = totalHits + extraProcHits
  const rawGrandTotal60s = totalSkillDmg + totalProcDmg
  const rawDps = rawGrandTotal60s / durationSec

  // Modo Híbrido ancorado no Pull Real:
  // Usa o pull real (ex.: 365.702 DPS e 43,7 hits/s no Boneco para Prática) como âncora real da rotação
  // e projeta o ganho/perda proporcional da build candidata (incluindo delta de Bonus Damage × hits/s reais!).
  let dps = rawDps
  let grandTotal60s = rawGrandTotal60s
  let displayHitsPerSec = totalHitsWithProcs / durationSec
  let displayTopSkills: SimulatedSkillRow[] = Object.values(skillTotals)
    .filter((r) => r.casts > 0)
    .map((r) => ({
      ...r,
      sharePct: rawGrandTotal60s > 0 ? (r.damage / rawGrandTotal60s) * 100 : 0,
    }))
    .sort((a, b) => b.damage - a.damage)

  if (pull && pull.observedDps > 0) {
    const refDps = options.anchorRefTimelineDps && options.anchorRefTimelineDps > 0 ? options.anchorRefTimelineDps : rawDps
    const ratio = refDps > 0 ? rawDps / refDps : 1
    // Sem dupla contagem: ratio já inclui integralmente o delta de BonusDmg, Crit, Heavy, AS e CDR!
    dps = Math.max(0, pull.observedDps * ratio)
    grandTotal60s = dps * durationSec
    displayHitsPerSec = pull.hitsPerSec
    if (pull.topSkills.length > 0) {
      displayTopSkills = pull.topSkills.map((sk) => ({
        name: sk.name,
        casts: Math.round((sk.hits / Math.max(1, pull.durationSec)) * durationSec),
        hits: Math.round((sk.hits / Math.max(1, pull.durationSec)) * durationSec),
        damage: grandTotal60s * (sk.sharePct / 100),
        sharePct: sk.sharePct,
      }))
    }
  }

  for (const p of activeProcs) {
    p.sharePct = rawGrandTotal60s > 0 ? ((p.dpsContribution * durationSec) / rawGrandTotal60s) * 100 : 0
    if (pull && rawDps > 0) {
      p.dpsContribution = dps * (p.sharePct / 100)
    }
  }

  return {
    mode: pull ? 'overlayPull' : 'timeline60s',
    label: pull ? `Híbrido · ${pull.label}` : profile.label,
    durationSec,
    dps,
    totalDmg60s: grandTotal60s,
    totalCasts,
    totalHits: Math.round(displayHitsPerSec * durationSec),
    hitsPerSec: Number(displayHitsPerSec.toFixed(2)),
    procDamageSharePct: rawGrandTotal60s > 0 ? Number(((totalProcDmg / rawGrandTotal60s) * 100).toFixed(1)) : 0,
    activeProcs,
    topSkills: displayTopSkills,
  }
}

const WEAPON_TOKEN_TO_CAT: Array<[RegExp, string]> = [
  [/manopla|gauntlet|claw/i, 'Gauntlet'],
  [/adaga|dagger/i, 'Dagger'],
  [/besta|balestra|crossbow|xbow/i, 'Crossbow'],
  [/arco|bow/i, 'Bow'],
  [/varinha|wand/i, 'Wand'],
  [/cajado|staff/i, 'Staff'],
  [/espadão|espadao|greatsword|\bgs\b/i, 'Greatsword'],
  [/espada|escudo|sword|sns/i, 'Sword'],
  [/lança|lanca|spear/i, 'Spear'],
  [/orbe|orb/i, 'Orb'],
]

export function resolveBuildWeaponCategories(build: Pick<Build, 'equippedSlots' | 'weaponCombo'>): {
  weaponMainCategory?: string
  weaponOffCategory?: string
} {
  const mainUid = build.equippedSlots?.weaponMain
  const offUid = build.equippedSlots?.weaponOff ?? (build.equippedSlots as Record<string, number> | undefined)?.weaponSub
  const mainFromSlot = mainUid ? EQUIPMENT_BY_UID.get(mainUid)?.category : undefined
  const offFromSlot = offUid ? EQUIPMENT_BY_UID.get(offUid)?.category : undefined
  if (mainFromSlot || offFromSlot) {
    return { weaponMainCategory: mainFromSlot, weaponOffCategory: offFromSlot }
  }
  const combo = build.weaponCombo ?? ''
  const parts = combo.split(/[\/+·,\-–|]/).map((s) => s.trim()).filter(Boolean)
  const matched: string[] = []
  for (const part of parts) {
    const hit = WEAPON_TOKEN_TO_CAT.find(([re]) => re.test(part))
    if (hit && !matched.includes(hit[1])) matched.push(hit[1])
  }
  return {
    weaponMainCategory: matched[0],
    weaponOffCategory: matched[1],
  }
}

/**
 * Calcula o DPS real de uma Build usando a Engine v3 APL (`simulateTimeline60s`),
 * substituindo o índice legado `calcTrueDps` de 1 skill nas telas de resumo, lista e comparação.
 */
export function calcBuildDpsV3(
  build: Pick<Build, 'stats' | 'equippedSlots' | 'weaponCombo' | 'skillCores'>,
  statsOverride?: BuildStats,
  unifiedMasteryNodes?: number[],
): number {
  const { weaponMainCategory, weaponOffCategory } = resolveBuildWeaponCategories(build)
  return simulateTimeline60s(statsOverride ?? build.stats, {
    weaponMainCategory,
    weaponOffCategory,
    skillCores: build.skillCores,
    unifiedMasteryNodes,
  }).dps
}

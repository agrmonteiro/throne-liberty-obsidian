/**
 * Tier2 Command Lab — Arquiteto de Skills & Rotação (Motor em 2 Camadas)
 *
 * Camada 1 (Automático — todos os 45 pares de armas):
 *   Analisa o catálogo oficial das 10 armas (228 skills, 373 especializações, ícones reais),
 *   pontua sinergias entre Núcleos de Habilidade, Buffs/Posturas, Debuffs/DoTs, Detonadores,
 *   Resets de Cooldown e Fillers, respeitando o orçamento de 100 pontos de Especialização.
 *
 * Camada 2 (Curadoria Meta — 9 arquétipos principais):
 *   Presets auditáveis alinhados aos Núcleos PvE/PvP do patch atual, com justificativa explícita
 *   e suporte a atualização via Hot-Data OTA.
 */

import rawCatalog from '../data/skillsArchitectCatalog.json'
import { effectiveCastTime, effectiveCooldown } from './calculator'
import { SKILL_CORE_BY_ID } from './skillCoresCatalog'
import { SKILL_CORE_EFFECTS } from './skillCoreEffects'
import type { OverlayPullFingerprint, SimulatedSkillDef } from './rotationProfile'
import type { BuildSkillCores } from './types'

export type SkillRole = 'buff' | 'debuff' | 'burst' | 'reset' | 'filler' | 'sustain' | 'passive' | 'defensive'

export interface ArchitectSpecialization {
  id: string
  namePt: string
  nameEn: string
  points: number
  groupId: string | null
  effectPt: string
  effectEn: string
}

export interface ArchitectSkill {
  id: string
  weapon: string
  namePt: string
  nameEn: string
  type: 'active' | 'passive' | 'defensive' | string
  role: SkillRole
  cooldownSec: number
  manaCost: number
  baseDmgPct?: number
  estHits?: number
  damageType?: 'melee' | 'ranged' | 'magic' | string
  isProjectile?: boolean
  castSec?: number
  canMove?: boolean
  isAoe?: boolean
  iconFile: string
  descPt: string
  descEn: string
  tags: string[]
  specializations: ArchitectSpecialization[]
}

export interface CustomSavedRotation {
  id: string
  name: string
  weaponMain: string
  weaponOff: string
  mode: 'pve' | 'pvp'
  activeSkillIds: string[]
  passiveSkillIds: string[]
  selectedSpecIds: string[]
  skillCores: BuildSkillCores
  createdAt: string
  skills: SimulatedSkillDef[]
}

export interface ArchitectMetaPreset {
  id: string
  namePt: string
  nameEn: string
  weaponMain: string
  weaponOff: string
  mode: 'pve' | 'pvp'
  skillCores: BuildSkillCores
  rationalePt: string
  rationaleEn: string
  statsPriorityPt: string
  statsPriorityEn: string
  /** Padrões de nome/id (em ordem de prioridade) para montar a barra curada de 12 ativas */
  preferredActivePatterns: RegExp[]
  /** Padrões de nome/id para as 8 passivas */
  preferredPassivePatterns: RegExp[]
  /** Padrões de especializações prioritárias (respeitando cap de 100 pts) */
  preferredSpecPatterns: RegExp[]
}

export interface SynergyLink {
  id: string
  kind: 'core' | 'debuff_detonate' | 'reset_burst' | 'buff_window' | 'offhand'
  fromLabel: string
  toLabel: string
  reasonPt: string
  reasonEn: string
}

export interface CoreAnchorAlert {
  coreId: string
  coreName: string
  requiredSkillLabel: string
  missing: boolean
  suggestedSkillId?: string
  notePt: string
  noteEn: string
}

export interface OpenerStep {
  step: number
  skill: ArchitectSkill
  roleLabelPt: string
  roleLabelEn: string
  whyPt: string
  whyEn: string
}

export interface TimelineCastEvent {
  timeSec: number
  durationSec: number
  skillId: string
  skillNamePt: string
  skillNameEn: string
  role: SkillRole
  iconFile: string
  hits: number
}

export interface PullDiagnosticRow {
  skillName: string
  expectedCasts60s: number
  observedHits60s: number
  marginalDpsPct: number
  status: 'ok' | 'low' | 'missing'
  tipPt: string
  tipEn: string
}

export type PullVerdictLevel = 'great' | 'good' | 'bottleneck'

export interface RotationAnalysisResult {
  totalSpecPoints: number
  specPointsOverCap: boolean
  synergyLinks: SynergyLink[]
  coreAlerts: CoreAnchorAlert[]
  openerSteps: OpenerStep[]
  timelineEvents: TimelineCastEvent[]
  skillCastCounts: Array<{
    skill: ArchitectSkill
    casts60s: number
    hits60s: number
    effectiveCd: number
    effectiveCast: number
    marginalDpsPct: number
    skipInLoop: boolean
  }>
  totalCasts60s: number
  totalHits60s: number
  hitsPerSec: number
  pullDiagnosis: {
    pullLabel: string
    verdict: PullVerdictLevel
    verdictTitlePt: string
    verdictTitleEn: string
    verdictDetailPt: string
    verdictDetailEn: string
    estimatedGainPct: number
    expectedHitsPerSec: number
    observedHitsPerSec: number
    topRealSkills: Array<{ name: string; sharePct: number; hits: number }>
    topActions: Array<{ skillName: string; gainPct: number; tipPt: string; tipEn: string }>
    rows: PullDiagnosticRow[]
    summaryPt: string
    summaryEn: string
  } | null
}

// ─── Catálogo Tipado das 10 Armas ────────────────────────────────────────────

const catalogData = rawCatalog as {
  schemaVersion: number
  build: string
  totalSkills: number
  skills: ArchitectSkill[]
}

export const ARCHITECT_SKILLS: ArchitectSkill[] = catalogData.skills
export const ARCHITECT_SKILL_BY_ID = new Map<string, ArchitectSkill>(
  ARCHITECT_SKILLS.map((s) => [s.id, s]),
)

export function getSkillsForWeapon(weapon: string): ArchitectSkill[] {
  return ARCHITECT_SKILLS.filter((s) => s.weapon === weapon)
}

export function getActiveSkillsForPair(weaponMain: string, weaponOff: string): ArchitectSkill[] {
  const pair = new Set([weaponMain, weaponOff].filter(Boolean))
  return ARCHITECT_SKILLS.filter((s) => pair.has(s.weapon) && s.type !== 'passive' && s.type !== 'defensive')
}

export function getPassiveSkillsForPair(weaponMain: string, weaponOff: string): ArchitectSkill[] {
  const pair = new Set([weaponMain, weaponOff].filter(Boolean))
  return ARCHITECT_SKILLS.filter((s) => pair.has(s.weapon) && s.type === 'passive')
}

// ─── Vínculos Oficiais: Núcleo de Habilidade → Skill Âncora ──────────────────

interface CoreAnchorDef {
  coreId: string
  skillPattern: RegExp
  specHintPt?: string
  specHintEn?: string
  notePt: string
  noteEn: string
}

const CORE_SKILL_ANCHORS: CoreAnchorDef[] = [
  {
    coreId: 'Perk_EA_29_431',
    skillPattern: /decisive sniping|disparo preciso/i,
    notePt: 'Olho de Ventius dispara 3–6 impactos secundários (+20% PvE) 1s após Disparo Preciso Decisivo.',
    noteEn: 'Eye of Ventius triggers 3–6 aftershocks (+20% PvE) 1s after Decisive Sniping.',
  },
  {
    coreId: 'core_gear_taut_bowstring',
    skillPattern: /healing touch|toque de cura/i,
    specHintPt: 'Postura de Concentração',
    specHintEn: 'Focus Stance',
    notePt: 'Corda de Arco Tensionada exige Toque de Cura com Especialização Postura de Concentração.',
    noteEn: 'Taut Bowstring requires Healing Touch with Focus Stance specialization.',
  },
  {
    coreId: 'core_gear_demonic_contract',
    skillPattern: /blessed barrier|barreira aben[cç]oada/i,
    specHintPt: 'Expansão de Alvos',
    specHintEn: 'Target Expansion',
    notePt: 'Contrato Demoníaco exige Barreira Abençoada (Expansão de Alvos) para +3,2% Dano Base e +32 Espécies.',
    noteEn: 'Demonic Contract requires Blessed Barrier (Target Expansion) for +3.2% Base Dmg and +32 Species.',
  },
  {
    coreId: 'core_armor_bloodthirsty_claws',
    skillPattern: /WP_CL_ChainScratch|garras consecutivas|consecutive claws/i,
    notePt: 'Garras Sanguinárias amplifica Garras Consecutivas (+15% dano, +Vel. Conjuração, +2m alcance).',
    noteEn: 'Bloodthirsty Claws boosts Consecutive Claws (+15% dmg, +Cast Speed, +2m range).',
  },
  {
    coreId: 'core_gear_laceration_boost',
    skillPattern: /WP_CL_ChainScratch|garras consecutivas|consecutive claws/i,
    notePt: 'Ampliação de Laceração adiciona +2 stacks de Sangue Fresco e +15% PvE em Garras Consecutivas.',
    noteEn: 'Laceration Boost adds +2 Fresh Blood stacks and +15% PvE dmg to Consecutive Claws.',
  },
  {
    coreId: 'Perk_EA_50_431',
    skillPattern: /WP_CL_Burst|explos[aã]o sangrenta|blood explosion/i,
    notePt: 'Eco Carmesim amplia Explosão Sangrenta em +10% e preserva o DoT de Sangramento no alvo.',
    noteEn: 'Crimson Echo boosts Blood Explosion by +10% and preserves Bleed DoT on target.',
  },
  {
    coreId: 'Perk_gauntlet_aa_S1_arch_001',
    skillPattern: /WP_GT_AggroBuff|amplia[cç][aã]o de amea[cç]a|threat boost/i,
    notePt: 'Bênção do Último Dragão aumenta duração de Bloqueio de Ampliação de Ameaça e dá +1 Dano Base por Sangramento (até 100×).',
    noteEn: 'Last Dragon Blessing extends Threat Boost block duration and grants +1 Base Dmg per Bleed (up to 100×).',
  },
  {
    coreId: 'Perk_EA_63_432',
    skillPattern: /quick fire|tiro ligeiro|fogo r[aá]pido/i,
    notePt: 'Expansão de Raios transforma Tiro Ligeiro em dano em cadeia num raio de 5m.',
    noteEn: 'Lightning Expansion turns Quick Fire into chain lightning within 5m.',
  },
  {
    coreId: 'Perk_EA_52_431',
    skillPattern: /merciless barrage|enxurrada impiedosa|barragem/i,
    notePt: 'Barragem Concentrada amplifica o dano PvE de Enxurrada Impiedosa em +30%.',
    noteEn: 'Focused Barrage boosts Merciless Barrage PvE damage by +30%.',
  },
  {
    coreId: 'Perk_EA_44_431',
    skillPattern: /fatal stigma|estigma fatal/i,
    specHintPt: 'Dano em Área',
    specHintEn: 'AoE Damage',
    notePt: 'Massacre amplifica Estigma Fatal contra monstros em +60% proporcional a Veneno/Nuvem de Trovão.',
    noteEn: 'Massacre boosts Fatal Stigma vs monsters by +60% scaling with Poison/Thundercloud.',
  },
  {
    coreId: 'Perk_EA_04_431',
    skillPattern: /inject venom|injetar veneno|limite venenoso/i,
    notePt: 'Pântano Venenoso cria Nuvem Venenosa a partir de Limite Venenoso / Injetar Veneno (+15% PvE).',
    noteEn: 'Poisonous Swamp spawns Poison Cloud from Venomous Edge / Inject Venom (+15% PvE).',
  },
]

// ─── Camada 2: Presets Curados Meta (9 Arquétipos) ──────────────────────────

export const ARCHITECT_META_PRESETS: ArchitectMetaPreset[] = [
  {
    id: 'meta_predator_gt_da',
    namePt: 'Predator · Manoplas + Adagas (Eclipse & Sangramento PvE)',
    nameEn: 'Predator · Gauntlets + Daggers (Blood Eclipse PvE)',
    weaponMain: 'Gauntlet',
    weaponOff: 'Dagger',
    mode: 'pve',
    skillCores: {
      weapon: 'Perk_dagger_aa_S1_001',
      armor: 'core_armor_bloodthirsty_claws',
      accessory: 'core_gear_laceration_boost',
    },
    rationalePt: 'Barra enxuta de alta cadência (sem fillers que atrasam Garras Consecutivas): Eclipse de Sangue + Luar Brilhante + Colheita da Dor + Injetar Veneno + Espírito Umbral alimentam Garras Consecutivas, Tempestade de Sangue, Explosão Sangrenta e Estigma Fatal.',
    rationaleEn: 'Lean high-cadence bar (no weak fillers delaying Consecutive Claws): Eclipse of Blood + Brilliant Moonlight + Pain Harvest + Inject Venom + Umbral Spirit fuel Consecutive Claws, Bloodstorm, Blood Explosion & Fatal Stigma.',
    statsPriorityPt: 'Crítico (≥3.000) · Dano Crítico · Off-Hand (Bloqueio) · Ataque Pesado · DES/SAB',
    statsPriorityEn: 'Crit (≥3,000) · Crit Damage · Off-Hand (Block) · Heavy Attack · DEX/WIS',
    preferredActivePatterns: [
      /WP_GT_EclipseOfBlood/i,
      /WP_CL_AttackBuff/i,
      /WP_CL_DispelDebuff/i,
      /inject venom|injetar veneno/i,
      /umbral spirit|esp[ií]rito umbral/i,
      /WP_CL_ChainScratch/i,
      /WP_CL_Burst/i,
      /WP_CL_BloodWind/i,
      /fatal stigma|estigma fatal/i,
      /camouflage cloak|manto da camuflagem|shadow strike|ataque sombrio/i,
    ],
    preferredPassivePatterns: [
      /WP_GT_Passive_CrimsonClaw/i,
      /WP_GT_Passive_ImpactAbsorption/i,
      /WP_GT_Passive_Hardening/i,
      /WP_GT_Passive_TauntMaster/i,
      /assassin'?s instincts?|instintos? de assassino/i,
      /wrathful edge|borda da ira/i,
      /destructive fang|presa destrutiva/i,
      /murderous energy|energia assassina/i,
    ],
    preferredSpecPatterns: [/fresh blood|sangue fresco|bleed|sangr|thunder|trov|cooldown|recarga|damage|dano|crit/i],
  },
  {
    id: 'meta_outrider_gt_cb',
    namePt: 'Fúria Carmesim · Manoplas + Balestra (Ultra Multi-Hit + Detonação)',
    nameEn: 'Crimson Fury · Gauntlets + Crossbow (Ultra Multi-Hit + Detonation)',
    weaponMain: 'Gauntlet',
    weaponOff: 'Crossbow',
    mode: 'pve',
    skillCores: {
      weapon: 'Perk_crossbow_aa_S1_000',
      armor: 'core_armor_bloodthirsty_claws',
      accessory: 'core_gear_laceration_boost',
    },
    rationalePt: 'Combina Eclipse de Sangue + Protesto da Mãe Natureza + Marca de Detonação com Tiro Ligeiro → Salto Ágil (reset) → Tiro Ligeiro + Garras Consecutivas para derreter procs de Bônus de Dano.',
    rationaleEn: 'Combines Eclipse of Blood + Mother Nature\'s Protest + Detonation Mark with Quick Fire → Nimble Leap (reset) → Quick Fire + Consecutive Claws for massive Bonus Damage procs.',
    statsPriorityPt: 'Bônus de Dano · Off-Hand · Crítico/Dano Crítico · Ataque Pesado · DES/SAB · CDR',
    statsPriorityEn: 'Bonus Damage · Off-Hand · Crit/Crit Dmg · Heavy Attack · DEX/WIS · CDR',
    preferredActivePatterns: [
      /WP_GT_EclipseOfBlood/i,
      /WP_CL_AttackBuff/i,
      /WP_CL_DispelDebuff/i,
      /mother nature'?s protest|protesto da m[aã]e/i,
      /selfless diffusion|difus[aã]o/i,
      /mortal mark|marca mortal/i,
      /WP_CL_ChainScratch/i,
      /quick fire|fogo r[aá]pido/i,
      /nimble leap|salto [aá]gil/i,
      /WP_CL_Burst/i,
      /WP_CL_BloodWind/i,
      /merciless barrage|barragem implac/i,
    ],
    preferredPassivePatterns: [
      /WP_GT_Passive_CrimsonClaw/i,
      /WP_GT_Passive_ImpactAbsorption/i,
      /WP_GT_Passive_Hardening/i,
      /WP_GT_Passive_TauntMaster/i,
      /ambidexterity|ambidestria/i,
      /nature'?s power|poder da natureza/i,
      /piercing strike|golpe perfurante/i,
      /bloodlust|sede de sangue/i,
    ],
    preferredSpecPatterns: [/detonation|detona|fresh blood|sangue|gale|off-?hand|cooldown|recarga|damage|dano/i],
  },
  {
    id: 'meta_seeker_bow_wand',
    namePt: 'Seeker · Arco Longo + Varinha (Olho de Ventius + Corda Tensionada)',
    nameEn: 'Seeker · Longbow + Wand (Eye of Ventius + Taut Bowstring)',
    weaponMain: 'Bow',
    weaponOff: 'Wand',
    mode: 'pve',
    skillCores: {
      weapon: 'Perk_bow_aa_t5_boss_003',
      armor: 'Perk_EA_29_431',
      accessory: 'core_gear_taut_bowstring',
    },
    rationalePt: 'Barra enxuta focada em não atrasar Disparo Decisivo (Olho de Ventius: 3–6 aftershocks +20% PvE): Postura de Concentração (Corda Tensionada) + Marcador Letal + Blitz dobram Disparo Decisivo, com Enfiada Lateral e Explosão de Maldição.',
    rationaleEn: 'Lean bar focused on never delaying Decisive Sniping (Eye of Ventius: 3–6 aftershocks +20% PvE): Focus Stance (Taut Bowstring) + Deadly Marker + Blitz double Decisive Sniping alongside Strafing & Curse Explosion.',
    statsPriorityPt: 'CDR · Crítico/Dano Crítico · Ataque Pesado · Dano de Habilidade · DES/SAB',
    statsPriorityEn: 'CDR · Crit/Crit Dmg · Heavy Attack · Skill Damage Boost · DEX/WIS',
    preferredActivePatterns: [
      /healing touch|toque curativo|toque de cura/i,
      /deadly marker|marcador letal|marca mortal/i,
      /blessed barrier|barreira aben[cç]oada/i,
      /touch of despair|toque do desespero/i,
      /decisive sniping|disparo decisivo|disparo preciso/i,
      /\bblitz\b/i,
      /strafing|enfiada lateral|saraivada/i,
      /zephyr'?s nock|encaixe de z[eé]firo|flecha veloz/i,
      /curse explosion|explos[aã]o de maldi/i,
      /time for punishment|hora da puni/i,
    ],
    preferredPassivePatterns: [
      /steady aim|mira firme/i,
      /sniper'?s sense|senso de atirador/i,
      /rapidfire stance|postura de tiro r[aá]pido/i,
      /roxie'?s arrow|flecha de roxie/i,
      /full of corruption|cheio de corrup|wraith'?s beckon/i,
      /vampiric contract|contrato vamp/i,
      /noble revival|reanima[cç][aã]o nobre|devotion and emptiness/i,
      /selfless soul|alma altru/i,
    ],
    preferredSpecPatterns: [/focus|concentra|decisive|target expansion|expans[aã]o|cooldown|recarga|damage|dano|crit/i],
  },
  {
    id: 'meta_liberator_bow_staff',
    namePt: 'Liberator · Arco Longo + Cajado (Burst Ranged + Mágico PvE)',
    nameEn: 'Liberator · Longbow + Staff (Ranged + Magic Burst PvE)',
    weaponMain: 'Bow',
    weaponOff: 'Staff',
    mode: 'pve',
    skillCores: {
      weapon: 'Perk_bow_aa_t5_boss_003',
      armor: 'Perk_EA_29_431',
      accessory: 'core_gear_taut_bowstring',
    },
    rationalePt: 'Marca Mortal + Foco Elevado derrubam os cooldowns de Disparo Preciso Decisivo (Ventius), Bola de Fogo em Série, Julgamento e Chuva de Meteoros.',
    rationaleEn: 'Deadly Marker + High Focus crush cooldowns on Decisive Sniping (Ventius), Serial Fire Bombs, Judgment Lightning & Inferno Wave.',
    statsPriorityPt: 'CDR · Crítico/Dano Crítico · Ataque Pesado · Velocidade de Conjuração · DES/SAB',
    statsPriorityEn: 'CDR · Crit/Crit Dmg · Heavy Attack · Attack Speed · DEX/WIS',
    preferredActivePatterns: [
      /high focus|foco elevado/i,
      /deadly marker|marca mortal/i,
      /healing touch|toque de cura/i,
      /decisive sniping|disparo preciso/i,
      /\bblitz\b/i,
      /strafing|saraivada/i,
      /serial fire|bola de fogo/i,
      /judgment lightning|rel[aâ]mpago do julgamento/i,
      /infernal meteor|chuva de meteoros|hellfire rain/i,
      /chain lightning|rel[aâ]mpago em cadeia/i,
      /zephyr'?s nock|flecha veloz/i,
      /inner peace|paz interior/i,
    ],
    preferredPassivePatterns: [
      /steady aim|mira firme/i,
      /sniper'?s sense|senso de atirador/i,
      /rapidfire stance|postura de tiro/i,
      /roxie'?s arrow|flecha de roxie/i,
      /flame condensation|condensa[cç][aã]o/i,
      /forbidden sanctuary|santu[aá]rio proibido/i,
      /asceticism|ascetismo/i,
      /manaball eruption|erup[cç][aã]o de mana/i,
    ],
    preferredSpecPatterns: [/focus|concentra|cooldown|recarga|damage|dano|burn|queimad|cast/i],
  },
  {
    id: 'meta_scorpion_cb_da',
    namePt: 'Scorpion · Balestra + Adagas (Multi-Hit + Veneno/Trovão)',
    nameEn: 'Scorpion · Crossbow + Daggers (Multi-Hit + Venom/Thunder)',
    weaponMain: 'Crossbow',
    weaponOff: 'Dagger',
    mode: 'pve',
    skillCores: {
      weapon: 'Perk_crossbow_aa_S1_000',
      armor: 'Perk_EA_52_431',
      accessory: 'Perk_EA_63_432',
    },
    rationalePt: 'Maior cadência de hits/s do jogo: Protesto da Mãe Natureza + Injetar Veneno/Nuvem de Trovão + Marca de Detonação + reset de Tiro Ligeiro via Salto Ágil.',
    rationaleEn: 'Highest hits/s in the game: Mother Nature\'s Protest + Inject Venom/Thundercloud + Detonation Mark + Quick Fire reset via Nimble Leap.',
    statsPriorityPt: 'Bônus de Dano · Off-Hand · Crítico/Dano Crítico · Ataque Pesado · DES/SAB',
    statsPriorityEn: 'Bonus Damage · Off-Hand · Crit/Crit Dmg · Heavy Attack · DEX/WIS',
    preferredActivePatterns: [
      /mother nature'?s protest|protesto da m[aã]e/i,
      /inject venom|injetar veneno/i,
      /selfless diffusion|difus[aã]o altru/i,
      /mortal mark|marca mortal/i,
      /quick fire|tiro ligeiro/i,
      /nimble leap|salto [aá]gil/i,
      /merciless barrage|enxurrada impiedosa/i,
      /thundercloud bombing|bombardeio de trov/i,
      /fatal stigma|estigma fatal/i,
      /brutal incision|incis[aã]o brutal/i,
      /weak point shot|tiro no ponto fraco/i,
      /mana exchange|convers[aã]o de mana/i,
    ],
    preferredPassivePatterns: [
      /ambidexterity|ambidestria/i,
      /nature'?s power|poder da natureza/i,
      /opportunist|oportunista/i,
      /piercing strike|ataque perfurante/i,
      /assassin'?s instinct|instinto assassino/i,
      /destroying fang|presa destrutiva/i,
      /wrathful edge|l[aâ]mina irada/i,
      /vampiric strike|golpe vamp/i,
    ],
    preferredSpecPatterns: [/detonation|detona|thunder|trov|gale|off-?hand|cooldown|damage|dano/i],
  },
  {
    id: 'meta_ravager_gs_da',
    namePt: 'Ravager · Espadão + Adagas (Heavy Burst Melee)',
    nameEn: 'Ravager · Greatsword + Daggers (Melee Heavy Burst)',
    weaponMain: 'Sword2h',
    weaponOff: 'Dagger',
    mode: 'pve',
    skillCores: {
      weapon: 'Perk_sword2h_aa_t2_polymorph_002',
      armor: 'Perk_EA_61_432',
      accessory: 'Perk_EA_44_431',
    },
    rationalePt: 'Quebra-Vontade reduz defesa + Injetar Veneno/Trovão prepara o alvo para Lâmina da Guilhotina, Golpe da Morte e Acidente de Gaia com altíssimo Ataque Pesado.',
    rationaleEn: 'Willbreaker shreds defense + Inject Venom/Thundercloud sets up Guillotine Blade, Death Blow & Gaia Crash with huge Heavy Attack scaling.',
    statsPriorityPt: 'Ataque Pesado · Dano de Ataque Pesado · Crítico/Dano Crítico · FOR/DES',
    statsPriorityEn: 'Heavy Attack · Heavy Attack Dmg · Crit/Crit Dmg · STR/DEX',
    preferredActivePatterns: [
      /da vinci|coragem de da vinci/i,
      /inject venom|injetar veneno/i,
      /willbreaker|quebra-vontade/i,
      /guillotine blade|l[aâ]mina da guilhotina/i,
      /death blow|golpe da morte/i,
      /gaia crash|acidente de gaia/i,
      /valiant brawl|golpe valoroso/i,
      /thundercloud bombing|bombardeio de trov/i,
      /fatal stigma|estigma fatal/i,
      /stunning blow|golpe atordoante/i,
      /ascending slash|corte ascendente/i,
      /brutal incision|incis[aã]o brutal/i,
    ],
    preferredPassivePatterns: [
      /robust constitution|constitui[cç][aã]o robusta/i,
      /vital force|for[cç]a vital/i,
      /cold warrior|guerreiro frio/i,
      /raging frenzy|frenesi furioso/i,
      /assassin'?s instinct|instinto assassino/i,
      /destroying fang|presa destrutiva/i,
      /wrathful edge|l[aâ]mina irada/i,
      /vampiric strike|golpe vamp/i,
    ],
    preferredSpecPatterns: [/heavy|pesado|charge|carreg|damage|dano|cooldown|recarga|thunder/i],
  },
  {
    id: 'meta_invocator_st_wa',
    namePt: 'Invocator · Cajado + Varinha (DoT & Explosão de Maldição)',
    nameEn: 'Invocator · Staff + Wand (DoT & Curse Explosion)',
    weaponMain: 'Staff',
    weaponOff: 'Wand',
    mode: 'pve',
    skillCores: {
      weapon: 'Perk_wand_aa_t2_polymorph_003',
      armor: 'Perk_EA_84_432',
      accessory: 'core_gear_demonic_contract',
    },
    rationalePt: 'Empilha Queimadura (Cajado) + 3× Toque do Desespero + Decaying Touch e detona tudo junto com Explosão de Maldição + Foco Elevado.',
    rationaleEn: 'Stacks Burning (Staff) + 3× Touch of Despair + Decaying Touch and detonates everything with Curse Explosion + High Focus.',
    statsPriorityPt: 'Dano Base · Ataque Pesado · Dano de Habilidade · CDR · SAB/PER',
    statsPriorityEn: 'Base Damage · Heavy Attack · Skill Damage Boost · CDR · WIS/PER',
    preferredActivePatterns: [
      /high focus|foco elevado/i,
      /blessed barrier|barreira aben[cç]oada/i,
      /touch of despair|toque do desespero/i,
      /time for punishment|hora do castigo/i,
      /serial fire|bola de fogo/i,
      /curse explosion|explos[aã]o de maldi/i,
      /judgment lightning|rel[aâ]mpago do julgamento/i,
      /infernal meteor|chuva de meteoros|hellfire rain/i,
      /chain lightning|rel[aâ]mpago em cadeia/i,
      /corrupted magic circle|c[ií]rculo m[aá]gico/i,
      /fireball barrage|barragem de fogo/i,
      /inner peace|paz interior/i,
    ],
    preferredPassivePatterns: [
      /flame condensation|condensa[cç][aã]o/i,
      /forbidden sanctuary|santu[aá]rio proibido/i,
      /asceticism|ascetismo/i,
      /manaball eruption|erup[cç][aã]o/i,
      /full of corruption|cheio de corrup/i,
      /wraith'?s beckon/i,
      /vampiric contract|contrato vamp/i,
      /devotion and emptiness/i,
    ],
    preferredSpecPatterns: [/burn|queimad|curse|maldi|damage|dano|cooldown|recarga|target expansion/i],
  },
  {
    id: 'meta_shadowdancer_sp_da',
    namePt: 'Shadowdancer · Lança + Adagas (Burst & Cleave Melee)',
    nameEn: 'Shadowdancer · Spear + Daggers (Melee Burst & Cleave)',
    weaponMain: 'Spear',
    weaponOff: 'Dagger',
    mode: 'pve',
    skillCores: {
      weapon: 'Perk_dagger_aa_S1_001',
      armor: 'Perk_EA_75_432',
      accessory: 'Perk_EA_44_431',
    },
    rationalePt: 'Gera Brasas (Ember) com Lança para estourar Javelin Surge / Explosive Fury em sinergia com Bombardeio de Trovão e Estigma Fatal.',
    rationaleEn: 'Builds Ember stacks with Spear to unleash Javelin Surge / Explosive Fury alongside Thundercloud Bombing and Fatal Stigma.',
    statsPriorityPt: 'Crítico/Dano Crítico · Ataque Pesado · Velocidade de Ataque · DES/FOR',
    statsPriorityEn: 'Crit/Crit Dmg · Heavy Attack · Attack Speed · DEX/STR',
    preferredActivePatterns: [
      /inject venom|injetar veneno/i,
      /bloodleech aura|aura sanguessuga|unyielding sentinel/i,
      /explosive fury|f[uú]ria explosiva/i,
      /javelin surge|surto de dardo|arremesso de lan/i,
      /phoenix barrage|barragem da f[eê]nix|cyclonic fury|f[uú]ria cicl/i,
      /rising slash|corte ascendente/i,
      /thundercloud bombing|bombardeio de trov/i,
      /fatal stigma|estigma fatal/i,
      /gale rush|investida/i,
      /brutal incision|incis[aã]o brutal/i,
      /vicious fury|f[uú]ria feroz/i,
      /tempest strike|golpe tempestuoso/i,
    ],
    preferredPassivePatterns: [
      /imposing form|forma imponente/i,
      /deadly altitude|altitude mortal|mortal wrath/i,
      /retaliatory strike|golpe retaliat/i,
      /bursting vigor|vigor explosivo/i,
      /assassin'?s instinct|instinto assassino/i,
      /destroying fang|presa destrutiva/i,
      /wrathful edge|l[aâ]mina irada/i,
      /vampiric strike|golpe vamp/i,
    ],
    preferredSpecPatterns: [/ember|brasa|damage|dano|cooldown|recarga|thunder|trov|crit/i],
  },
  {
    id: 'meta_crusader_sns_gs',
    namePt: 'Crusader · Espada & Escudo + Espadão (Tank / Bruiser PvE)',
    nameEn: 'Crusader · Sword & Shield + Greatsword (Tank / Bruiser PvE)',
    weaponMain: 'Sword',
    weaponOff: 'Sword2h',
    mode: 'pve',
    skillCores: {
      weapon: 'Perk_sword_aa_t1_normal_009',
      armor: 'Perk_EA_66_432',
      accessory: 'Perk_EA_60_432',
    },
    rationalePt: 'Mantém aggro sólido com Rugido Provocador + Barreira de Contra-Ataque e entrega alto burst de Espadão (Guilhotina + Golpe da Morte + Quebra-Vontade).',
    rationaleEn: 'Holds rock-solid aggro with Provoking Roar + Counter Barrier while delivering Greatsword Heavy burst (Guillotine + Death Blow + Willbreaker).',
    statsPriorityPt: 'FOR · Vida Máxima · Ataque Pesado · CDR · Redução de Dano',
    statsPriorityEn: 'STR · Max Health · Heavy Attack · CDR · Damage Reduction',
    preferredActivePatterns: [
      /da vinci|coragem de da vinci/i,
      /counter barrier|barreira de contra/i,
      /provoking roar|rugido provocador/i,
      /willbreaker|quebra-vontade/i,
      /shield strike|golpe de escudo/i,
      /guillotine blade|l[aâ]mina da guilhotina/i,
      /death blow|golpe da morte/i,
      /gaia crash|acidente de gaia/i,
      /valiant brawl|golpe valoroso/i,
      /immortal pride|orgulho imortal/i,
      /stalwart bastion|basti[aã]o/i,
      /strategic rush|investida estrat/i,
    ],
    preferredPassivePatterns: [
      /aegis shield|escudo [eé]gide/i,
      /spectrum of agony|espectro da agonia/i,
      /resilient mind|mente resiliente/i,
      /impenetrable|impenetrável/i,
      /robust constitution|constitui[cç][aã]o robusta/i,
      /vital force|for[cç]a vital/i,
      /cold warrior|guerreiro frio/i,
      /raging frenzy|frenesi furioso/i,
    ],
    preferredSpecPatterns: [/aggro|threat|amea[cç]a|damage|dano|cooldown|recarga|heavy|pesado/i],
  },
]

export function findMetaPresetForPair(weaponMain: string, weaponOff: string, mode: 'pve' | 'pvp' = 'pve'): ArchitectMetaPreset | null {
  const pair = new Set([weaponMain, weaponOff].filter(Boolean))
  if (pair.size < 2) return null
  return (
    ARCHITECT_META_PRESETS.find(
      (p) => p.mode === mode && pair.has(p.weaponMain) && pair.has(p.weaponOff),
    ) ??
    ARCHITECT_META_PRESETS.find((p) => pair.has(p.weaponMain) && pair.has(p.weaponOff)) ??
    null
  )
}

// ─── Camada 1: Recomendador Automático (45 pares + Curadoria) ────────────────

export interface RecommendedBarResult {
  activeSkillIds: string[]
  passiveSkillIds: string[]
  selectedSpecIds: string[]
  usedMetaPreset: ArchitectMetaPreset | null
}

function detectDominantCoreWeapon(skillCores: BuildSkillCores): string | null {
  const counts = new Map<string, number>()
  const slots: Array<[string | undefined, number]> = [
    [skillCores.armor, 1.5],
    [skillCores.accessory, 1.5],
    [skillCores.weapon, 1],
  ]
  for (const [cid, w] of slots) {
    if (!cid) continue
    const req = SKILL_CORE_EFFECTS[cid]?.requiredWeapon ?? SKILL_CORE_BY_ID.get(cid)?.weaponCategory
    if (req) counts.set(req, (counts.get(req) ?? 0) + w)
  }
  const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1])
  if (sorted.length > 0 && sorted[0][1] >= 2.5) return sorted[0][0]
  return null
}

export function buildRecommendedBar(
  weaponMain: string,
  weaponOff: string,
  mode: 'pve' | 'pvp' = 'pve',
  skillCores: BuildSkillCores = {},
  cdrPct = 40,
  attackSpeedPct = 25,
): RecommendedBarResult {
  const metaPreset = findMetaPresetForPair(weaponMain, weaponOff, mode)
  const poolActive = getActiveSkillsForPair(weaponMain, weaponOff)
  const poolPassive = getPassiveSkillsForPair(weaponMain, weaponOff)

  const activeCoreIds = new Set([skillCores.weapon, skillCores.armor, skillCores.accessory].filter(Boolean) as string[])
  const coreAnchors = CORE_SKILL_ANCHORS.filter((a) => activeCoreIds.has(a.coreId))
  const dominantWeapon = detectDominantCoreWeapon(skillCores)

  // Pontua skills ativas
  const scoredActive = poolActive.map((sk) => {
    let score = 0
    const txt = `${sk.id} ${sk.namePt} ${sk.nameEn}`

    // 1. Âncora obrigatória de Núcleo equipado (+1000)
    if (coreAnchors.some((a) => a.skillPattern.test(txt))) score += 1000

    // 1b. Enxurrada Explosiva NÃO pode ser usada enquanto Eclipse de Sangue está ativo!
    if (sk.id === 'WP_GT_GatlingAttack' && poolActive.some((p) => p.id === 'WP_GT_EclipseOfBlood')) {
      score -= 400
    }

    // 1c. Arma Motor vs Arma Suporte:
    //     Quando 2+ núcleos concentram o DPS numa arma (ex: Manoplas com Garras Sanguinárias + Ampliação de Laceração),
    //     skills de dano direto da arma secundária (sem núcleo) perdem prioridade para não roubar animação do motor principal,
    //     enquanto buffs, debuffs de janela (Marca de Detonação) e resets mantêm prioridade!
    if (dominantWeapon && sk.weapon !== dominantWeapon) {
      if (sk.role === 'burst' || sk.role === 'filler') score -= 140
      if (/mother nature'?s protest|protesto da m[aã]e/i.test(txt) && dominantWeapon === 'Gauntlet') {
        // Protesto da Mãe Natureza só dispara em ataques de projétil (não em melee de Manoplas!)
        score -= 220
      }
    }

    // 2. Curadoria meta (se existir para o par)
    if (metaPreset) {
      const idx = metaPreset.preferredActivePatterns.findIndex((rx) => rx.test(txt))
      if (idx >= 0) score += 500 - idx * 25
    }

    // 3. Pontuação automática de sinergia por papel e tags (prioriza Toggles ofensivos e Resets em todos os 45 pares!)
    if (/WP_GT_EclipseOfBlood|eclipse de sangue/i.test(txt)) score += 260
    if (/mother nature'?s protest|protesto da m[aã]e/i.test(txt) && dominantWeapon !== 'Gauntlet') score += 220
    if (/\bblitz\b|nimble leap|salto [aá]gil/i.test(txt)) score += 210
    if (sk.role === 'buff') score += 120
    if (sk.role === 'debuff') score += 115
    if (sk.role === 'burst') score += 130
    if (sk.role === 'reset') score += 135
    if (sk.role === 'filler') score += 65
    if (sk.role === 'sustain') score += mode === 'pvp' ? 95 : 40

    if (sk.tags.includes('detonate')) score += 40
    if (sk.tags.includes('offhand')) score += 30
    if (sk.tags.includes('reset_cd')) score += 35
    if (sk.tags.includes('mark')) score += 35
    if (mode === 'pvp' && sk.tags.includes('cc')) score += 60
    if (sk.weapon === weaponMain) score += 12

    return { sk, score }
  })

  scoredActive.sort((a, b) => b.score - a.score)
  // Se o preset curado é intencionalmente enxuto (< 12 skills, ex: Predator 10 ou Seeker Ventius 10),
  // respeita o limite enxuto para não injetar fillers que atrasam a animação da skill #1!
  const targetMaxSlots =
    metaPreset && metaPreset.preferredActivePatterns.length < 12
      ? metaPreset.preferredActivePatterns.length
      : cdrPct >= 65
        ? 10
        : 12
  let chosenActive = scoredActive.slice(0, targetMaxSlots).map((x) => x.sk)

  // Poda recursiva de fillers com ganho marginal <= 0.5% em alto CDR (evita GCD crowding)
  if (mode === 'pve' && chosenActive.length > 8 && cdrPct >= 50) {
    const check = analyzeRotationBar({
      activeSkillIds: chosenActive.map((s) => s.id),
      passiveSkillIds: [],
      selectedSpecIds: [],
      skillCores,
      cdrPct,
      attackSpeedPct,
      weaponMain,
      weaponOff,
    })
    const lowValueIds = new Set(
      check.skillCastCounts
        .filter((r) => r.skipInLoop && r.skill.role === 'filler')
        .map((r) => r.skill.id),
    )
    if (lowValueIds.size > 0) {
      chosenActive = chosenActive.filter((sk) => !lowValueIds.has(sk.id))
    }
  }

  // Pontua passivas (8 slots, tentando equilibrar 4+4 entre as duas armas)
  const scoredPassive = poolPassive.map((sk) => {
    let score = 50
    const txt = `${sk.id} ${sk.namePt} ${sk.nameEn}`
    if (metaPreset) {
      const idx = metaPreset.preferredPassivePatterns.findIndex((rx) => rx.test(txt))
      if (idx >= 0) score += 400 - idx * 20
    }
    if (sk.tags.includes('offhand')) score += 35
    if (sk.tags.includes('burst') || sk.tags.includes('buff')) score += 25
    if (sk.tags.includes('bleed') || sk.tags.includes('poison') || sk.tags.includes('curse') || sk.tags.includes('burn')) score += 25
    if (mode === 'pvp' && sk.tags.includes('heal_shield')) score += 30
    return { sk, score }
  })
  scoredPassive.sort((a, b) => b.score - a.score)
  const chosenPassive = scoredPassive.slice(0, 8).map((x) => x.sk)

  // Seleciona especializações respeitando orçamento de 100 pontos, grupos exclusivos e coerência de sinergia
  const selectedSpecIds: string[] = []
  let spentPoints = 0
  const usedGroups = new Set<string>()
  const hasPoisonCore = activeCoreIds.has('Perk_EA_04_431') || activeCoreIds.has('Perk_EA_24_431')
  const hasBrutalIncision = chosenActive.some((sk) => /brutal incision|incis[aã]o brutal/i.test(`${sk.nameEn} ${sk.namePt}`))

  const specCandidates: Array<{
    skillId: string
    specId: string
    nameEn: string
    points: number
    groupId: string | null
    priority: number
  }> = []

  for (const sk of chosenActive) {
    const skTxt = `${sk.id} ${sk.namePt} ${sk.nameEn}`
    for (const sp of sk.specializations) {
      const spTxt = `${sp.namePt} ${sp.nameEn} ${sp.effectPt} ${sp.effectEn}`
      let prio = 20

      // 1. Especialização exigida diretamente por Núcleo equipado (+600)
      if (
        coreAnchors.some(
          (a) =>
            a.skillPattern.test(skTxt) &&
            ((a.specHintEn && new RegExp(a.specHintEn, 'i').test(spTxt)) ||
              (a.specHintPt && new RegExp(a.specHintPt, 'i').test(spTxt))),
        )
      ) {
        prio += 600
      }

      // 2. Coerência de Infusão de Raios (Lightning Infusion):
      //    - Nunca marcar se houver núcleo de Veneno equipado (-500)
      //    - Só vale a pena se Incisão Brutal (Thundering Bomb) estiver na barra
      if (/lightning infusion|infus[aã]o de raios/i.test(spTxt)) {
        if (hasPoisonCore || !hasBrutalIncision) {
          prio -= 500
        } else {
          prio += 95
        }
      }

      // 3. Prioridade por tipo real de efeito em PvE vs PvP
      if (/concentration stance|postura de concentra|detonation mark|marca de detona|thundering bomb|bombardeio de trov|fresh blood|sangue fresco|bleed detonation|consecutive use|uso consecutivo|min chain fire|fireball frenzy|dark explosion/i.test(spTxt)) {
        prio += 160
      }
      if (/damage|dano|crit|heavy|pesado|extra hit|golpes adicionais|additional damage|charges? damage|bullseye/i.test(spTxt)) {
        prio += 110
      }
      if (/cooldown|recarga|reset/i.test(spTxt)) {
        prio += 85
      }
      if (/effect duration|dura[cç][aã]o/i.test(spTxt) && (sk.role === 'buff' || sk.role === 'debuff')) {
        prio += 115
      }

      // 4. Penaliza utilidades fracas em PvE DPS (para nunca roubar pontos de Dano/Duração/Sinergia!)
      if (mode === 'pve') {
        if (/mana cost|custo de mana|health concentration recovery|additional health recovery|cura adicional|stamina stagnation|shield removal|remo[cç][aã]o de escudo|mobility|mobilidade|projectile speed|range increase|alcance ▲|evasion decrease/i.test(spTxt)) {
          prio -= 120
        }
      }

      // 5. Evita penalidade de tempo de carga extra se já existe redução de tempo de carga
      if (/charging time ▲/i.test(sp.nameEn)) {
        prio -= 60
      }

      if (metaPreset && metaPreset.preferredSpecPatterns.some((rx) => rx.test(spTxt))) {
        prio += 45
      }
      if (sk.role === 'burst' || sk.role === 'buff' || sk.role === 'debuff') {
        prio += 20
      }

      specCandidates.push({
        skillId: sk.id,
        specId: sp.id,
        nameEn: sp.nameEn,
        points: sp.points,
        groupId: sp.groupId,
        priority: prio,
      })
    }
  }

  specCandidates.sort((a, b) => b.priority - a.priority)
  for (const c of specCandidates) {
    if (c.priority < 0) continue
    if (spentPoints + c.points > 100) continue
    if (c.groupId && usedGroups.has(c.groupId)) continue
    selectedSpecIds.push(c.specId)
    spentPoints += c.points
    if (c.groupId) usedGroups.add(c.groupId)
  }

  return {
    activeSkillIds: chosenActive.map((s) => s.id),
    passiveSkillIds: chosenPassive.map((s) => s.id),
    selectedSpecIds,
    usedMetaPreset: metaPreset,
  }
}

// ─── Analisador em Tempo Real (Sinergias + Opener + Timeline 60s + Pull) ─────

function estimateSkillHits(sk: ArchitectSkill): number {
  const low = `${sk.namePt} ${sk.nameEn} ${sk.descEn}`.toLowerCase()
  if (/barrage|enxurrada|flurry|quick fire|tiro ligeiro|consecutive claws|garras consecutivas/.test(low)) return 5
  if (/strafing|saraivada|thundercloud|bombardeio|touch of despair|toque do desespero|meteor|meteoro|fireball|bola de fogo/.test(low)) return 3
  if (/decisive sniping|disparo preciso|curse explosion|explos[aã]o|one-inch|soquinho|brutal incision|incis[aã]o/.test(low)) return 2
  return 1
}

function estimateBaseCastSec(sk: ArchitectSkill): number {
  if (sk.castSec && sk.castSec >= 0.3 && sk.castSec <= 1.5) return sk.castSec
  if (sk.role === 'buff' || sk.role === 'reset') return 0.5
  const low = `${sk.namePt} ${sk.nameEn}`.toLowerCase()
  if (/sniping|disparo preciso|disparo decisivo|guillotine|guilhotina|meteor|meteoro|barrage|enxurrada/.test(low)) return 1.15
  if (/strafing|saraivada|enfiada lateral|fireball|bola de fogo|death blow|golpe da morte/.test(low)) return 0.9
  return 0.65
}

export function analyzeRotationBar(params: {
  activeSkillIds: string[]
  passiveSkillIds: string[]
  selectedSpecIds: string[]
  skillCores: BuildSkillCores
  cdrPct?: number
  attackSpeedPct?: number
  weaponMain?: string
  weaponOff?: string
  overlayPull?: OverlayPullFingerprint | null
}): RotationAnalysisResult {
  const activeSkills = params.activeSkillIds
    .map((id) => ARCHITECT_SKILL_BY_ID.get(id))
    .filter((s): s is ArchitectSkill => Boolean(s))
  const passiveSkills = params.passiveSkillIds
    .map((id) => ARCHITECT_SKILL_BY_ID.get(id))
    .filter((s): s is ArchitectSkill => Boolean(s))
  const specSet = new Set(params.selectedSpecIds)

  // 1. Custo total de pontos de especialização
  let totalSpecPoints = 0
  for (const sk of activeSkills) {
    for (const sp of sk.specializations) {
      if (specSet.has(sp.id)) totalSpecPoints += sp.points
    }
  }

  // 2. Alertas de Núcleos de Habilidade
  const coreAlerts: CoreAnchorAlert[] = []
  const synergyLinks: SynergyLink[] = []
  const activeCoreIds = [params.skillCores.weapon, params.skillCores.armor, params.skillCores.accessory].filter(Boolean) as string[]
  const pairPool = getActiveSkillsForPair(params.weaponMain ?? '', params.weaponOff ?? '')

  for (const coreId of activeCoreIds) {
    const anchor = CORE_SKILL_ANCHORS.find((a) => a.coreId === coreId)
    if (!anchor) continue
    const coreObj = SKILL_CORE_BY_ID.get(coreId)
    const coreName = coreObj?.namePt ?? coreId
    const matched = activeSkills.find((sk) => anchor.skillPattern.test(`${sk.id} ${sk.namePt} ${sk.nameEn}`))
    if (matched) {
      coreAlerts.push({
        coreId,
        coreName,
        requiredSkillLabel: matched.namePt,
        missing: false,
        notePt: anchor.notePt,
        noteEn: anchor.noteEn,
      })
      synergyLinks.push({
        id: `core_${coreId}`,
        kind: 'core',
        fromLabel: `🔮 ${coreName}`,
        toLabel: matched.namePt,
        reasonPt: anchor.notePt,
        reasonEn: anchor.noteEn,
      })
    } else {
      const suggestion = pairPool.find((sk) => anchor.skillPattern.test(`${sk.id} ${sk.namePt} ${sk.nameEn}`))
      coreAlerts.push({
        coreId,
        coreName,
        requiredSkillLabel: suggestion?.namePt ?? anchor.specHintPt ?? 'Skill âncora',
        missing: true,
        suggestedSkillId: suggestion?.id,
        notePt: `Núcleo "${coreName}" equipado, mas falta "${suggestion?.namePt ?? 'a skill âncora'}" na sua barra!`,
        noteEn: `Core "${coreName}" equipped, but "${suggestion?.nameEn ?? 'anchor skill'}" is missing from your bar!`,
      })
    }
  }

  // 3. Detecção automática de elos de sinergia entre as skills da barra
  const allBar = [...activeSkills, ...passiveSkills]
  const byTag = (tag: string) => activeSkills.filter((s) => s.tags.includes(tag))
  const resets = activeSkills.filter((s) => s.role === 'reset')
  const bursts = activeSkills.filter((s) => s.role === 'burst')
  const detonators = activeSkills.filter((s) => s.tags.includes('detonate'))
  const buffs = activeSkills.filter((s) => s.role === 'buff')
  const seenLinkPairs = new Set<string>()
  const pushLink = (link: SynergyLink) => {
    const key = `${link.fromLabel}::${link.toLabel}`
    if (seenLinkPairs.has(key)) return
    seenLinkPairs.add(key)
    synergyLinks.push(link)
  }

  if (resets.length > 0 && bursts.length > 0) {
    pushLink({
      id: 'reset_burst',
      kind: 'reset_burst',
      fromLabel: resets[0].namePt,
      toLabel: bursts[0].namePt,
      reasonPt: `Reduz ou reseta o cooldown de ${bursts[0].namePt} para encaixar 2× burst na mesma janela.`,
      reasonEn: `Reduces or resets cooldown on ${bursts[0].nameEn} to fit 2× burst inside the same window.`,
    })
  }

  for (const [tag, labelPt, labelEn] of [
    ['bleed', 'Sangramento', 'Bleed'],
    ['poison', 'Veneno', 'Poison'],
    ['curse', 'Maldição', 'Curse'],
    ['burn', 'Queimadura', 'Burn'],
    ['thunder', 'Trovão', 'Thundercloud'],
  ] as const) {
    const appliers = byTag(tag).filter((s) => !s.tags.includes('detonate'))
    const dets = detonators.filter((s) => s.tags.includes(tag) || s.tags.includes('mark'))
    if (appliers.length > 0 && dets.length > 0 && appliers[0].id !== dets[0].id) {
      pushLink({
        id: `dot_det_${tag}`,
        kind: 'debuff_detonate',
        fromLabel: appliers[0].namePt,
        toLabel: dets[0].namePt,
        reasonPt: `${appliers[0].namePt} estaca ${labelPt} no alvo para amplificar a detonação de ${dets[0].namePt}.`,
        reasonEn: `${appliers[0].nameEn} stacks ${labelEn} on target to amplify ${dets[0].nameEn} detonation.`,
      })
    }
  }

  const offhandSources = allBar.filter((s) => s.tags.includes('offhand'))
  if (offhandSources.length >= 2) {
    pushLink({
      id: 'offhand_chain',
      kind: 'offhand',
      fromLabel: offhandSources[0].namePt,
      toLabel: offhandSources[1].namePt,
      reasonPt: 'Combo de Arma Secundária (Off-Hand) multiplicando hits/s e Bônus de Dano.',
      reasonEn: 'Off-Hand attack synergy multiplying hits/s and Bonus Damage procs.',
    })
  }

  if (buffs.length > 0 && bursts.length > 0) {
    pushLink({
      id: 'buff_burst',
      kind: 'buff_window',
      fromLabel: buffs[0].namePt,
      toLabel: bursts[0].namePt,
      reasonPt: `Use ${buffs[0].namePt} antes de abrir o burst com ${bursts[0].namePt} para amplificar toda a janela.`,
      reasonEn: `Use ${buffs[0].nameEn} before opening burst with ${bursts[0].nameEn} to amplify the full window.`,
    })
  }

  // 4. Opener passo a passo (até 6 passos: Buff → Debuff/Marca → Burst #1 → Reset → Burst #2 → Burst #3)
  const openerOrder: Array<{ skill: ArchitectSkill; rolePt: string; roleEn: string; whyPt: string; whyEn: string }> = []
  const usedInOpener = new Set<string>()
  const pushOpener = (sk: ArchitectSkill | undefined, rolePt: string, roleEn: string, whyPt: string, whyEn: string) => {
    if (!sk || usedInOpener.has(sk.id)) return
    usedInOpener.add(sk.id)
    openerOrder.push({ skill: sk, rolePt, roleEn, whyPt, whyEn })
  }

  const debuffs = activeSkills.filter((s) => s.role === 'debuff' || s.tags.includes('mark'))
  pushOpener(buffs[0], '1. Buff / Postura', '1. Buff / Stance', 'Liga o buff/postura principal antes do burst.', 'Activates main buff/stance before burst.')
  pushOpener(buffs[1], '2. Buff Secundário', '2. Secondary Buff', 'Empilha velocidade, off-hand ou virotes extras.', 'Stacks speed, off-hand, or extra bolts.')
  pushOpener(debuffs[0], '3. Debuff / Marca', '3. Debuff / Mark', 'Abre a janela de amplificação/detonação no boss.', 'Opens amplification/detonation window on boss.')
  pushOpener(bursts[0], '4. Burst Principal', '4. Main Burst', 'Solta a skill de maior dano/proc dentro dos buffs.', 'Fires highest-damage/proc skill inside buffs.')
  pushOpener(resets[0], '5. Reset de CD', '5. CD Reset', 'Reseta ou acelera o burst principal imediatamente.', 'Immediately resets or accelerates main burst.')
  pushOpener(bursts[1] ?? activeSkills.find((s) => !usedInOpener.has(s.id) && s.role !== 'sustain'), '6. Follow-up Burst', '6. Follow-up Burst', 'Fecha a janela de burst antes do loop normal.', 'Closes burst window before entering loop.')

  const openerSteps: OpenerStep[] = openerOrder.slice(0, 6).map((o, idx) => ({
    step: idx + 1,
    skill: o.skill,
    roleLabelPt: o.rolePt,
    roleLabelEn: o.roleEn,
    whyPt: o.whyPt,
    whyEn: o.whyEn,
  }))

  // 5. Simulação discreta da Timeline Visual 0–60s + Análise Recursiva de Ganho Marginal (ΔDPS%)
  const cdrPct = params.cdrPct ?? 30
  const attackSpeedPct = params.attackSpeedPct ?? 20
  const rotationSkills = activeSkills.filter((s) => s.role !== 'sustain')
  const coreIdSet = new Set(activeCoreIds)

  const isToggleSkill = (sk: ArchitectSkill) =>
    /WP_GT_EclipseOfBlood|eclipse de sangue|eclipse of blood|mother nature'?s protest|protesto da m[aã]e/i.test(
      `${sk.id} ${sk.namePt} ${sk.nameEn}`,
    )

  const dominantWeapon = detectDominantCoreWeapon(params.skillCores)

  const getSkillBuffInfo = (sk: ArchitectSkill): { multPct: number; durationSec: number; projectileOnly?: boolean } | null => {
    const txt = `${sk.id} ${sk.namePt} ${sk.nameEn}`.toLowerCase()
    if (/WP_GT_EclipseOfBlood|eclipse de sangue|eclipse of blood/i.test(txt)) return { multPct: 24, durationSec: 60 }
    // Protesto da Mãe Natureza SÓ dispara em ataques de projétil (isProjectile === true)!
    if (/mother nature|protesto da m[aã]e/i.test(txt)) return { multPct: 20, durationSec: 60, projectileOnly: true }
    if (/WP_CL_AttackBuff|luar brilhante|brilliant moonlight/i.test(txt)) return { multPct: 12, durationSec: 9 }
    if (/WP_CL_DispelDebuff|colheita da dor|pain harvest/i.test(txt)) return { multPct: 11, durationSec: 8 }
    if (/inject venom|injetar veneno/i.test(txt)) return { multPct: 16, durationSec: 9 }
    if (/high focus|foco elevado/i.test(txt)) return { multPct: 18, durationSec: 12 }
    if (/deadly marker|marcador letal|mortal mark|marca mortal/i.test(txt)) return { multPct: 18, durationSec: 6 }
    if (/willbreaker|quebra-vontade/i.test(txt)) return { multPct: 14, durationSec: 6 }
    if (/blessed barrier|barreira aben/i.test(txt)) return { multPct: coreIdSet.has('core_gear_demonic_contract') ? 10 : 4, durationSec: 9 }
    if (/healing touch|toque curativo|toque de cura/i.test(txt)) return { multPct: coreIdSet.has('core_gear_taut_bowstring') ? 16 : 2, durationSec: 9 }
    if (sk.role === 'buff') return { multPct: 9, durationSec: 8 }
    if (sk.role === 'debuff') return { multPct: 10, durationSec: 6 }
    return null
  }

  const getSkillDirectPower = (sk: ArchitectSkill): number => {
    const txt = `${sk.id} ${sk.namePt} ${sk.nameEn}`.toLowerCase()
    const hits = sk.estHits && sk.estHits > 1 ? sk.estHits : estimateSkillHits(sk)
    let power =
      sk.baseDmgPct && sk.baseDmgPct >= 150
        ? sk.baseDmgPct + hits * 45
        : sk.role === 'burst'
          ? 480 + hits * 95
          : sk.role === 'debuff'
            ? 240 + hits * 40
            : sk.role === 'filler'
              ? 180 + hits * 30
              : 60
    // Se 2+ núcleos concentram o motor numa arma, skills de dano direto da arma suporte têm menor peso relativo
    if (dominantWeapon && sk.weapon !== dominantWeapon && (sk.role === 'burst' || sk.role === 'filler')) {
      power *= 0.62
    }
    // Amplificações reais de Núcleos de Habilidade equipados
    if (/WP_CL_ChainScratch|garras consecutivas/i.test(txt)) {
      power *= 1 + (coreIdSet.has('core_armor_bloodthirsty_claws') ? 0.25 : 0) + (coreIdSet.has('core_gear_laceration_boost') ? 0.28 : 0)
    }
    if (/WP_CL_Burst|explos[aã]o sangrenta/i.test(txt) && coreIdSet.has('Perk_EA_50_431')) power *= 1.18
    if (/decisive sniping|disparo decisivo|disparo preciso/i.test(txt) && coreIdSet.has('Perk_EA_29_431')) power *= 1.85
    if (/fatal stigma|estigma fatal/i.test(txt) && coreIdSet.has('Perk_EA_44_431')) power *= 1.5
    if (/quick fire|fogo r[aá]pido|tiro ligeiro/i.test(txt) && (coreIdSet.has('Perk_crossbow_aa_S1_000') || coreIdSet.has('Perk_EA_63_432'))) power *= 1.35
    if (/merciless barrage|barragem implac/i.test(txt) && coreIdSet.has('Perk_EA_52_431')) power *= 1.3
    return power
  }

  const simulateSubSet60s = (skillsSubset: ArchitectSkill[], recordTimeline = false) => {
    const rolePriority: Record<SkillRole, number> = {
      buff: 10,
      debuff: 9,
      burst: 8,
      reset: 7,
      filler: 4,
      sustain: 2,
      defensive: 1,
      passive: 0,
    }
    const ord = [...skillsSubset].sort((a, b) => {
      if (isToggleSkill(a) !== isToggleSkill(b)) return isToggleSkill(a) ? -1 : 1
      const pa = rolePriority[a.role]
      const pb = rolePriority[b.role]
      if (pa !== pb) return pb - pa
      return getSkillDirectPower(b) / estimateBaseCastSec(b) - getSkillDirectPower(a) / estimateBaseCastSec(a)
    })

    const rAt: Record<string, number> = {}
    const cCnt: Record<string, number> = {}
    const hCnt: Record<string, number> = {}
    const eCd: Record<string, number> = {}
    const eCast: Record<string, number> = {}
    const activeBuffEnd: Record<string, { end: number; multPct: number; projectileOnly?: boolean }> = {}
    const burstsInSet = ord.filter((s) => s.role === 'burst')

    for (const sk of ord) {
      rAt[sk.id] = 0
      cCnt[sk.id] = 0
      hCnt[sk.id] = 0
      const baseCd = isToggleSkill(sk) ? 60 : sk.cooldownSec > 1 ? sk.cooldownSec : sk.role === 'buff' ? 18 : 8
      eCd[sk.id] = isToggleSkill(sk) ? 60 : Number(effectiveCooldown(baseCd, cdrPct).toFixed(2))
      eCast[sk.id] = Number(Math.max(0.28, effectiveCastTime(estimateBaseCastSec(sk), attackSpeedPct)).toFixed(2))
    }

    const evs: TimelineCastEvent[] = []
    let curT = 0
    let totHits = 0
    let totCasts = 0
    let totPower = 0

    while (curT < 60 && ord.length > 0) {
      const chosen = ord.find((sk) => rAt[sk.id] <= curT + 0.01)
      let mult = 1
      for (const b of Object.values(activeBuffEnd)) {
        if (b.end > curT) {
          if (b.projectileOnly && chosen && !chosen.isProjectile) continue
          mult += b.multPct / 100
        }
      }
      if (!chosen) {
        const aaDur = Number(Math.max(0.45, effectiveCastTime(0.8, attackSpeedPct)).toFixed(2))
        totHits += 1
        totPower += 120 * mult
        curT += aaDur
        continue
      }
      const dur = eCast[chosen.id]
      const cd = eCd[chosen.id]
      const hits = chosen.estHits && chosen.estHits > 1 ? chosen.estHits : estimateSkillHits(chosen)

      const buffInfo = getSkillBuffInfo(chosen)
      if (buffInfo) {
        activeBuffEnd[chosen.id] = { end: curT + dur + buffInfo.durationSec, multPct: buffInfo.multPct, projectileOnly: buffInfo.projectileOnly }
      }

      totPower += getSkillDirectPower(chosen) * mult
      cCnt[chosen.id] += 1
      hCnt[chosen.id] += hits
      totCasts += 1
      totHits += hits

      if (recordTimeline) {
        evs.push({
          timeSec: Number(curT.toFixed(2)),
          durationSec: dur,
          skillId: chosen.id,
          skillNamePt: chosen.namePt,
          skillNameEn: chosen.nameEn,
          role: chosen.role,
          iconFile: chosen.iconFile,
          hits,
        })
      }

      if (chosen.role === 'reset' && burstsInSet.length > 0) {
        const targetBurst = burstsInSet.find((b) => (rAt[b.id] ?? 0) > curT + dur)
        if (targetBurst) rAt[targetBurst.id] = curT + dur
      }

      rAt[chosen.id] = curT + dur + cd
      curT += dur
    }

    return { ord, evs, cCnt, hCnt, eCd, eCast, totHits, totCasts, dpsScore: totPower / 60 }
  }

  const fullSim = simulateSubSet60s(rotationSkills, true)
  const timelineEvents = fullSim.evs
  const totalHits60s = fullSim.totHits
  const totalCasts60s = fullSim.totCasts

  // Ganho Marginal Recursivo (ΔDPS% de cada skill ao comparar barra completa vs barra sem ela)
  const marginalBySkillId: Record<string, number> = {}
  for (const sk of fullSim.ord) {
    if (fullSim.ord.length <= 1) {
      marginalBySkillId[sk.id] = 100
      continue
    }
    const withoutSim = simulateSubSet60s(fullSim.ord.filter((x) => x.id !== sk.id), false)
    const deltaPct = withoutSim.dpsScore > 0 ? ((fullSim.dpsScore - withoutSim.dpsScore) / withoutSim.dpsScore) * 100 : 0
    marginalBySkillId[sk.id] = Number(deltaPct.toFixed(1))
  }

  const skillCastCounts = fullSim.ord
    .map((skill) => {
      const m = marginalBySkillId[skill.id] ?? 0
      return {
        skill,
        casts60s: fullSim.cCnt[skill.id] ?? 0,
        hits60s: fullSim.hCnt[skill.id] ?? 0,
        effectiveCd: fullSim.eCd[skill.id] ?? skill.cooldownSec,
        effectiveCast: fullSim.eCast[skill.id] ?? 0.65,
        marginalDpsPct: m,
        skipInLoop: m <= 0.3 && !isToggleSkill(skill),
      }
    })
    .sort((a, b) => b.marginalDpsPct - a.marginalDpsPct || b.hits60s - a.hits60s)

  const hitsPerSec = Number((totalHits60s / 60).toFixed(2))

  // 6. Diagnóstico com Semáforo (🟢 Ótimo / 🟡 Ajustável / 🔴 Gargalo)
  let pullDiagnosis: RotationAnalysisResult['pullDiagnosis'] = null
  const pull = params.overlayPull
  if (pull && pull.durationSec >= 10) {
    const scale60 = 60 / Math.max(1, pull.durationSec)
    const normClean = (s: string) =>
      s
        .replace(/\([^)]*\)/g, ' ')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/\s+/g, ' ')
        .trim()

    // Avalia apenas skills que causam dano direto no log de combate (burst/debuff ofensivo, excluindo buffs/toggles puros)
    const evaluatedSkills = skillCastCounts
      .filter((sc) => (sc.skill.role === 'burst' || sc.skill.role === 'debuff') && !isToggleSkill(sc.skill) && sc.marginalDpsPct >= 2.5)
      .slice(0, 6)

    const SKILL_LOG_ALIASES: Record<string, string[]> = {
      'garras consecutivas': ['garras sanguinarias', 'bloodthirsty claws'],
      'marca mortal': ['marca de detonacao', 'detonation mark'],
      'explosao sangrenta': ['eco carmesim', 'crimson echo'],
      'estigma fatal': ['massacre'],
      'disparo decisivo': ['olho de ventius', 'eye of ventius'],
      'fogo rapido': ['expansao de raios', 'quick fire', 'tiro ligeiro'],
    }

    const rows: PullDiagnosticRow[] = evaluatedSkills.map((sc) => {
      const targetPt = normClean(sc.skill.namePt)
      const targetEn = normClean(sc.skill.nameEn)
      const aliases = SKILL_LOG_ALIASES[targetPt] ?? []
      const candidates = [targetPt, targetEn, ...aliases].filter((x) => x.length >= 4)
      const match = pull.topSkills.find((ps) => {
        const pn = normClean(ps.name)
        return pn.length >= 4 && candidates.some((c) => pn.includes(c) || c.includes(pn))
      })
      const obsHits60 = match ? Math.round(match.hits * scale60) : 0
      const expectedHits = Math.max(1, sc.hits60s)
      const status: PullDiagnosticRow['status'] = !match
        ? 'missing'
        : obsHits60 < expectedHits * 0.6
          ? 'low'
          : 'ok'
      return {
        skillName: sc.skill.namePt,
        expectedCasts60s: sc.casts60s,
        observedHits60s: obsHits60,
        marginalDpsPct: sc.marginalDpsPct,
        status,
        tipPt:
          status === 'ok'
            ? `Cadência ótima (${obsHits60} hits/60s) — continue priorizando assim.`
            : status === 'low'
              ? `Abaixo do potencial para ${cdrPct.toFixed(0)}% CDR (ganho estimado de até +${Math.max(1, Math.round(sc.marginalDpsPct * 0.5))}% DPS).`
              : sc.marginalDpsPct >= 4
                ? `Skill de alto impacto (+${sc.marginalDpsPct.toFixed(1)}% marginal) ausente no Top 15 do pull — vale testar no Boneco.`
                : 'Opcional — se sua rotação atual foca procs/spam da skill #1, não precisa forçar.',
        tipEn:
          status === 'ok'
            ? `Great cadence (${obsHits60} hits/60s) — keep prioritizing it.`
            : status === 'low'
              ? `Below potential for ${cdrPct.toFixed(0)}% CDR (est. +${Math.max(1, Math.round(sc.marginalDpsPct * 0.5))}% DPS gain).`
              : sc.marginalDpsPct >= 4
                ? `High-impact skill (+${sc.marginalDpsPct.toFixed(1)}% marginal) missing from pull Top 15 — worth testing on dummy.`
                : 'Optional — if your current rotation focuses on procs/spam of skill #1, no need to force it.',
      }
    })

    const topActions = rows
      .filter((r) => r.status !== 'ok' && r.marginalDpsPct >= 3)
      .sort((a, b) => b.marginalDpsPct - a.marginalDpsPct)
      .slice(0, 2)
      .map((r) => ({
        skillName: r.skillName,
        gainPct: Number(Math.max(1.5, r.marginalDpsPct * (r.status === 'low' ? 0.5 : 0.75)).toFixed(1)),
        tipPt: r.tipPt,
        tipEn: r.tipEn,
      }))

    const estimatedGainPct = Number(topActions.reduce((acc, a) => acc + a.gainPct, 0).toFixed(1))
    const mainSkillRow = rows[0]
    const highCadenceBonus = pull.hitsPerSec >= hitsPerSec * 1.15

    let verdict: PullVerdictLevel = 'good'
    let verdictTitlePt = ''
    let verdictTitleEn = ''
    let verdictDetailPt = ''
    let verdictDetailEn = ''

    if (mainSkillRow?.status === 'ok' && (estimatedGainPct < 5 || highCadenceBonus)) {
      verdict = 'great'
      verdictTitlePt = '🟢 Você está muito bem — mantenha sua rotação!'
      verdictTitleEn = '🟢 You are doing great — keep your current rotation!'
      verdictDetailPt = highCadenceBonus && topActions.length > 0
        ? `Seu pull real entrega ${pull.hitsPerSec.toFixed(1)} hits/s (alta cadência de procs) com a skill principal alinhada. Só vale testar no Boneco se quiser experimentar ${topActions[0].skillName}.`
        : `Sua skill principal está no ritmo ideal para ${cdrPct.toFixed(0)}% CDR (${pull.hitsPerSec.toFixed(1)} hits/s observados).`
      verdictDetailEn = highCadenceBonus && topActions.length > 0
        ? `Your real pull delivers ${pull.hitsPerSec.toFixed(1)} hits/s (strong proc cadence) with your main skill aligned. Only test ${topActions[0].skillName} on a dummy if you want to experiment.`
        : `Your main skill matches your ${cdrPct.toFixed(0)}% CDR cadence (${pull.hitsPerSec.toFixed(1)} observed hits/s).`
    } else if (mainSkillRow?.status === 'missing' || estimatedGainPct >= 14) {
      verdict = 'bottleneck'
      verdictTitlePt = `🔴 Gargalo detectado — potencial de até +${estimatedGainPct}% DPS`
      verdictTitleEn = `🔴 Bottleneck detected — up to +${estimatedGainPct}% DPS potential`
      verdictDetailPt = `Skills de maior ganho marginal não estão rodando no cooldown esperado para ${cdrPct.toFixed(0)}% CDR. Veja os ajustes prioritários abaixo.`
      verdictDetailEn = `Top marginal-DPS skills are not being cast on cooldown for your ${cdrPct.toFixed(0)}% CDR. Check the priority actions below.`
    } else {
      verdict = 'good'
      verdictTitlePt = `🟡 Boa rotação — possível ganho de ~+${estimatedGainPct}% com 1–2 ajustes`
      verdictTitleEn = `🟡 Solid rotation — potential ~+${estimatedGainPct}% gain with 1–2 tweaks`
      verdictDetailPt = `Sua base está boa (${pull.hitsPerSec.toFixed(1)} hits/s), mas testar os ajustes abaixo no Boneco de 60s pode subir ainda mais seu DPS.`
      verdictDetailEn = `Your baseline is solid (${pull.hitsPerSec.toFixed(1)} hits/s), and testing the tweaks below on a 60s dummy can push your DPS further.`
    }

    const okCount = rows.filter((r) => r.status === 'ok').length
    pullDiagnosis = {
      pullLabel: pull.label,
      verdict,
      verdictTitlePt,
      verdictTitleEn,
      verdictDetailPt,
      verdictDetailEn,
      estimatedGainPct,
      expectedHitsPerSec: hitsPerSec,
      observedHitsPerSec: Number(pull.hitsPerSec.toFixed(2)),
      topRealSkills: pull.topSkills.slice(0, 6),
      topActions,
      rows,
      summaryPt: `${okCount}/${rows.length} skills de alto impacto alinhadas · ${pull.hitsPerSec.toFixed(1)} hits/s reais.`,
      summaryEn: `${okCount}/${rows.length} high-impact skills aligned · ${pull.hitsPerSec.toFixed(1)} real hits/s.`,
    }
  }

  return {
    totalSpecPoints,
    specPointsOverCap: totalSpecPoints > 100,
    synergyLinks,
    coreAlerts,
    openerSteps,
    timelineEvents,
    skillCastCounts,
    totalCasts60s,
    totalHits60s,
    hitsPerSec,
    pullDiagnosis,
  }
}

// ─── Ponte para o Otimizador de BiS (SimulatedSkillDef[]) ────────────────────

export function toSimulatedSkillDefs(activeSkillIds: string[], weaponMain?: string, weaponOff?: string): SimulatedSkillDef[] {
  const pair = new Set([weaponMain, weaponOff].filter(Boolean))
  const allowOffhand = pair.has('Gauntlet') || pair.has('Dagger') || pair.has('Crossbow')
  const activeSkills = activeSkillIds
    .map((id) => ARCHITECT_SKILL_BY_ID.get(id))
    .filter((s): s is ArchitectSkill => Boolean(s) && s.role !== 'sustain')

  const defs: SimulatedSkillDef[] = activeSkills.slice(0, 8).map((sk, idx) => {
    const isBurst = sk.role === 'burst'
    const isDebuff = sk.role === 'debuff'
    const pct = isBurst ? 780 - idx * 35 : isDebuff ? 420 : sk.role === 'buff' ? 220 : 380
    const flat = Math.round(pct * 0.78)
    return {
      id: sk.id,
      name: sk.namePt,
      skillBaseDamagePct: Math.max(180, pct),
      skillBonusBaseDmg: Math.max(120, flat),
      cooldown: sk.cooldownSec > 0 ? sk.cooldownSec : 8,
      castTime: estimateBaseCastSec(sk),
      hits: estimateSkillHits(sk),
      offHandEligible: allowOffhand && (sk.tags.includes('offhand') || sk.weapon === 'Gauntlet' || sk.weapon === 'Dagger' || sk.weapon === 'Crossbow'),
      priority: Math.max(2, 10 - idx),
    }
  })

  // Sempre inclui ataque básico como filler de prioridade 1
  defs.push({
    id: 'aa_custom',
    name: 'Ataque Básico',
    skillBaseDamagePct: 130,
    skillBonusBaseDmg: 55,
    cooldown: 0,
    castTime: 0.8,
    hits: allowOffhand ? 2 : 1,
    offHandEligible: allowOffhand,
    priority: 1,
  })
  return defs
}

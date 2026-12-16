import { calcResult } from './calculator'
import { EQUIPMENT_BY_UID, EQUIPMENT_CATALOG, EQUIPMENT_SETS, WEAPON_CATEGORY_LABELS_PT, getEquipmentSet, getItemTraitGroup, type CatalogEquipmentItem, type DefenseStats, type GearSlotKey } from './equipmentCatalog'
import { SKILL_CORE_BY_ID } from './skillCoresCatalog'
import { evaluateActiveSkillCoreEffects } from './skillCoreEffects'
import { DEFAULT_STATS, type Build, type BuildSkillCores, type BuildStats, type CharacterArtifactPreset, type CharacterBaseLayer, type CharacterMasteryPreset, type CharacterRunePreset, type OwnedEquipmentMeta, type SlotExtraStat } from './types'
import { hasCustomBaseLayer } from './characterLayers'
import { effectiveCritChancePct, effectiveHeavyChancePct } from './upgradeAnalysis'
import {
  simulateTimeline60s,
  type OverlayPullFingerprint,
  type SimulatedSkillDef,
  type SimulationMode,
  type TimelineSimulationResult,
} from './rotationProfile'
import { hasActiveDefenseWeights } from './v3/bisParetoOptimizer'

export interface BisConstraints {
  minCrit?: number
  minHeavy?: number
  minSTR?: number
  minDEX?: number
  minWIS?: number
  minPER?: number
  minCON?: number
  minAttackSpeedPct?: number
  minCdrPct?: number
  minBlockOffhandPct?: number
}

export interface BisPriorityWeights {
  dps: number           // 0..100
  critChance: number    // 0..100
  critDmg: number       // 0..100
  heavyChance: number   // 0..100
  heavyDmg: number      // 0..100
  bonusDmg: number      // 0..100
  attackSpeed: number   // 0..100
  cdr: number           // 0..100
  blockOffhand: number  // 0..100
  attrSTR: number       // 0..100
  attrDEX: number       // 0..100
  attrWIS: number       // 0..100
  attrPER: number       // 0..100
  attrCON: number       // 0..100
  // Defensivos / PvP (padrão = 0; aumente para montar builds PvP ou defensivas)
  meleeEvasion: number      // 0..100
  rangedEvasion: number     // 0..100
  magicEvasion: number      // 0..100
  allEvasion: number        // 0..100
  meleeEndurance: number    // 0..100
  rangedEndurance: number   // 0..100
  magicEndurance: number    // 0..100
  allEndurance: number      // 0..100
  heavyEvasion: number      // 0..100
  damageReduction: number   // 0..100
  skillDamageResist: number // 0..100
  maxHealth: number         // 0..100
}

export const ZERO_DEFENSE_WEIGHTS = {
  meleeEvasion: 0,
  rangedEvasion: 0,
  magicEvasion: 0,
  allEvasion: 0,
  meleeEndurance: 0,
  rangedEndurance: 0,
  magicEndurance: 0,
  allEndurance: 0,
  heavyEvasion: 0,
  damageReduction: 0,
  skillDamageResist: 0,
  maxHealth: 0,
}

export const DEFAULT_BIS_WEIGHTS: BisPriorityWeights = {
  dps: 80,
  critChance: 40,
  critDmg: 50,
  heavyChance: 40,
  heavyDmg: 45,
  bonusDmg: 25,
  attackSpeed: 30,
  cdr: 30,
  blockOffhand: 35,
  attrSTR: 15,
  attrDEX: 25,
  attrWIS: 20,
  attrPER: 10,
  attrCON: 10,
  ...ZERO_DEFENSE_WEIGHTS,
}

export interface BisPreset {
  id: string
  name: string
  description: string
  attackType: 'melee' | 'ranged' | 'magic'
  weaponMainCategory: string
  weaponOffCategory: string
  shortFight60s: boolean
  skillCores: BuildSkillCores
  constraints: BisConstraints
  weights: BisPriorityWeights
}

export const BIS_PRESETS: BisPreset[] = [
  {
    id: 'predator_ambush_120',
    name: 'Predator · Ambush + Prioridade DES / SAB',
    description: 'Prioriza Crítico/Dano Crítico, DES e SAB em lutas ≤ 1 min (ative metas mínimas à esquerda se quiser travar breakpoints exatos).',
    attackType: 'melee',
    weaponMainCategory: 'Gauntlet',
    weaponOffCategory: 'Dagger',
    shortFight60s: true,
    skillCores: {
      weapon: 'Perk_dagger_aa_S1_001',
      armor: 'core_armor_bloodthirsty_claws',
      accessory: 'core_gear_laceration_boost',
    },
    constraints: {},
    weights: {
      dps: 85,
      critChance: 45,
      critDmg: 65,
      heavyChance: 45,
      heavyDmg: 40,
      bonusDmg: 25,
      attackSpeed: 35,
      cdr: 35,
      blockOffhand: 45,
      attrSTR: 20,
      attrDEX: 60,
      attrWIS: 55,
      attrPER: 15,
      attrCON: 10,
      ...ZERO_DEFENSE_WEIGHTS,
    },
  },
  {
    id: 'predator_verdegris_60s',
    name: 'Predator · ≤1 min + Pacto Verde-Gris (Off-Hand ≥ 12%)',
    description: 'Exige 2p Pacto Verde-Gris 2 (+12% Bloqueio → Off-Hand) + Crit ≥ 3.000 para ramp ultrarrápido de Eclipse de Sangue.',
    attackType: 'melee',
    weaponMainCategory: 'Gauntlet',
    weaponOffCategory: 'Dagger',
    shortFight60s: true,
    skillCores: {
      weapon: 'Perk_dagger_aa_S1_001',
      armor: 'core_armor_bloodthirsty_claws',
      accessory: 'core_gear_laceration_boost',
    },
    constraints: {
      minCrit: 3000,
      minBlockOffhandPct: 12,
    },
    weights: {
      dps: 90,
      critChance: 40,
      critDmg: 55,
      heavyChance: 50,
      heavyDmg: 55,
      bonusDmg: 25,
      attackSpeed: 35,
      cdr: 35,
      blockOffhand: 80,
      attrSTR: 35,
      attrDEX: 40,
      attrWIS: 30,
      attrPER: 15,
      attrCON: 10,
      ...ZERO_DEFENSE_WEIGHTS,
    },
  },
  {
    id: 'gs_gauntlet_heavy',
    name: '⚔️ GS + Manopla · Burst Pesado (130 FOR)',
    description: 'Maximiza Força (130), Dano de Ataque Pesado e Chance de Pesado com Onda Cortante + Garras Sanguinárias.',
    attackType: 'melee',
    weaponMainCategory: 'Gauntlet',
    weaponOffCategory: 'Sword2h',
    shortFight60s: true,
    skillCores: {
      armor: 'Perk_EA_21_431',
      accessory: 'core_armor_bloodthirsty_claws',
    },
    constraints: {},
    weights: {
      dps: 90,
      critChance: 35,
      critDmg: 45,
      heavyChance: 65,
      heavyDmg: 75,
      bonusDmg: 15,
      attackSpeed: 25,
      cdr: 35,
      blockOffhand: 35,
      attrSTR: 70,
      attrDEX: 35,
      attrWIS: 25,
      attrPER: 20,
      attrCON: 15,
      ...ZERO_DEFENSE_WEIGHTS,
    },
  },
  {
    id: 'ravager_gs_dagger',
    name: '⚔️ Ravager · GS / Adaga (Burst & Execução)',
    description: 'Foco em Dano Crítico, Ataque Pesado e Dano Base para burst rápido em chefes e PvP.',
    attackType: 'melee',
    weaponMainCategory: 'Sword2h',
    weaponOffCategory: 'Dagger',
    shortFight60s: true,
    skillCores: {
      weapon: 'Perk_sword2h_aa_t2_polymorph_002',
      armor: 'Perk_EA_21_431',
      accessory: 'Perk_EA_53_431',
    },
    constraints: {},
    weights: {
      dps: 90,
      critChance: 50,
      critDmg: 65,
      heavyChance: 55,
      heavyDmg: 55,
      bonusDmg: 15,
      attackSpeed: 25,
      cdr: 30,
      blockOffhand: 0,
      attrSTR: 55,
      attrDEX: 55,
      attrWIS: 20,
      attrPER: 25,
      attrCON: 10,
      ...ZERO_DEFENSE_WEIGHTS,
    },
  },
  {
    id: 'darkseeker_ventius_pve',
    name: '🏹 Darkseeker / Seeker · Arco / Varinha (Olho de Ventius)',
    description: 'Meta PvE S-Tier de Arco + Varinha: Olho de Ventius + Última Tentativa Nobre (Lofty Last Shot) com 120% CDR, Crit à Distância e Dano Pesado.',
    attackType: 'ranged',
    weaponMainCategory: 'Bow',
    weaponOffCategory: 'Wand',
    shortFight60s: false,
    skillCores: {
      weapon: 'Perk_bow_aa_t5_boss_003',
      armor: 'Perk_EA_29_431',
      accessory: 'Perk_EA_38_431',
    },
    constraints: {},
    weights: {
      dps: 95,
      critChance: 55,
      critDmg: 65,
      heavyChance: 55,
      heavyDmg: 60,
      bonusDmg: 15,
      attackSpeed: 30,
      cdr: 60,
      blockOffhand: 0,
      attrSTR: 25,
      attrDEX: 65,
      attrWIS: 45,
      attrPER: 30,
      attrCON: 10,
      ...ZERO_DEFENSE_WEIGHTS,
    },
  },
  {
    id: 'scout_bonus_heavy',
    name: '🏹 Scout · Arco / Balestra (Bônus de Dano + Dano Pesado)',
    description: 'Maximiza Bônus de Dano + Dano de Ataque Pesado para multi-hit da Balestra com Cordy, Barragem Concentrada e Tempestade de Lâminas.',
    attackType: 'ranged',
    weaponMainCategory: 'Bow',
    weaponOffCategory: 'Crossbow',
    shortFight60s: false,
    skillCores: {
      weapon: 'Perk_crossbow_aa_t2_polymorph_002',
      armor: 'Perk_EA_52_431',
      accessory: 'Perk_EA_32_431',
    },
    constraints: {},
    weights: {
      dps: 85,
      critChance: 35,
      critDmg: 40,
      heavyChance: 65,
      heavyDmg: 80,
      bonusDmg: 85,
      attackSpeed: 40,
      cdr: 45,
      blockOffhand: 0,
      attrSTR: 15,
      attrDEX: 60,
      attrWIS: 40,
      attrPER: 35,
      attrCON: 10,
      ...ZERO_DEFENSE_WEIGHTS,
    },
  },
  {
    id: 'liberator_bow_staff',
    name: '🏹 Liberator · Arco / Cajado (Ventius + Trovão)',
    description: 'DPS à distância para raids e chefes combinando Olho de Ventius no Arco com Explosão de Nuvens de Trovão no Cajado.',
    attackType: 'ranged',
    weaponMainCategory: 'Bow',
    weaponOffCategory: 'Staff',
    shortFight60s: false,
    skillCores: {
      weapon: 'Perk_bow_aa_t5_boss_003',
      armor: 'Perk_EA_29_431',
      accessory: 'Perk_EA_47_431',
    },
    constraints: {},
    weights: {
      dps: 95,
      critChance: 50,
      critDmg: 65,
      heavyChance: 50,
      heavyDmg: 55,
      bonusDmg: 15,
      attackSpeed: 30,
      cdr: 55,
      blockOffhand: 0,
      attrSTR: 15,
      attrDEX: 65,
      attrWIS: 50,
      attrPER: 25,
      attrCON: 10,
      ...ZERO_DEFENSE_WEIGHTS,
    },
  },
  {
    id: 'invoker_magic_dps',
    name: '🔮 Invoker · Varinha / Cajado (DPS Mágico PvE)',
    description: 'Combina Fome de Tevent em Fúria + Explosão de Nuvens de Trovão + Círculo Mágico Sagrado com 120% CDR e Dano Pesado.',
    attackType: 'magic',
    weaponMainCategory: 'Wand',
    weaponOffCategory: 'Staff',
    shortFight60s: false,
    skillCores: {
      weapon: 'Perk_wand_aa_t2_polymorph_003',
      armor: 'Perk_EA_47_431',
      accessory: 'Perk_EA_38_431',
    },
    constraints: {},
    weights: {
      dps: 95,
      critChance: 45,
      critDmg: 55,
      heavyChance: 55,
      heavyDmg: 65,
      bonusDmg: 15,
      attackSpeed: 30,
      cdr: 55,
      blockOffhand: 0,
      attrSTR: 15,
      attrDEX: 55,
      attrWIS: 60,
      attrPER: 25,
      attrCON: 10,
      ...ZERO_DEFENSE_WEIGHTS,
    },
  },
  {
    id: 'tank_pve_sns_gs',
    name: '🛡️ Tank PvE · SNS / GS (Mitigação + Aggro)',
    description: 'Linha de frente para Raids e Masmorras: Vida Máxima, Redução de Dano, CDR e Escudo Urrante mantendo dano para segurar ameaça.',
    attackType: 'melee',
    weaponMainCategory: 'Sword',
    weaponOffCategory: 'Sword2h',
    shortFight60s: false,
    skillCores: {
      weapon: 'Perk_sword_aa_t1_normal_009',
      armor: 'Perk_EA_54_431',
      accessory: 'Perk_EA_34_431',
    },
    constraints: {},
    weights: {
      dps: 45,
      critChance: 15,
      critDmg: 15,
      heavyChance: 35,
      heavyDmg: 25,
      bonusDmg: 10,
      attackSpeed: 20,
      cdr: 55,
      blockOffhand: 40,
      attrSTR: 70,
      attrDEX: 15,
      attrWIS: 20,
      attrPER: 25,
      attrCON: 65,
      meleeEvasion: 20,
      rangedEvasion: 20,
      magicEvasion: 20,
      allEvasion: 25,
      meleeEndurance: 55,
      rangedEndurance: 55,
      magicEndurance: 55,
      allEndurance: 65,
      heavyEvasion: 60,
      damageReduction: 80,
      skillDamageResist: 75,
      maxHealth: 85,
    },
  },
  {
    id: 'tank_pvp_sns_gs',
    name: '🛡️ Tank PvP / GvG · SNS / GS (Resistência + Peel)',
    description: 'Muralha para Cerco/GvG: Resistência Crítica, Evasão Pesada, Resist. a Habilidade e Vida Máxima com Escudo Urrante + Grilhões.',
    attackType: 'melee',
    weaponMainCategory: 'Sword',
    weaponOffCategory: 'Sword2h',
    shortFight60s: false,
    skillCores: {
      weapon: 'Perk_sword_aa_t2_polymorph_002',
      armor: 'Perk_EA_54_431',
      accessory: 'Perk_EA_34_431',
    },
    constraints: {},
    weights: {
      dps: 20,
      critChance: 10,
      critDmg: 10,
      heavyChance: 20,
      heavyDmg: 15,
      bonusDmg: 5,
      attackSpeed: 15,
      cdr: 45,
      blockOffhand: 50,
      attrSTR: 60,
      attrDEX: 10,
      attrWIS: 15,
      attrPER: 35,
      attrCON: 85,
      meleeEvasion: 35,
      rangedEvasion: 35,
      magicEvasion: 35,
      allEvasion: 40,
      meleeEndurance: 85,
      rangedEndurance: 85,
      magicEndurance: 85,
      allEndurance: 95,
      heavyEvasion: 90,
      damageReduction: 85,
      skillDamageResist: 90,
      maxHealth: 90,
    },
  },
  {
    id: 'healer_pve_seeker',
    name: '💚 Healer PvE · Varinha / Arco (Cura + Buff PT)',
    description: 'Máximo CDR (120%), Sabedoria, Vida e Núcleos de suporte (Círculo Mágico Sagrado + Estrela Redentora) para Raids e Masmorras.',
    attackType: 'magic',
    weaponMainCategory: 'Wand',
    weaponOffCategory: 'Bow',
    shortFight60s: false,
    skillCores: {
      weapon: 'Perk_wand_aa_S1_arch_001',
      armor: 'Perk_EA_38_431',
      accessory: 'Perk_EA_56_431',
    },
    constraints: {},
    weights: {
      dps: 30,
      critChance: 20,
      critDmg: 15,
      heavyChance: 45,
      heavyDmg: 20,
      bonusDmg: 5,
      attackSpeed: 35,
      cdr: 95,
      blockOffhand: 0,
      attrSTR: 45,
      attrDEX: 20,
      attrWIS: 85,
      attrPER: 35,
      attrCON: 40,
      meleeEvasion: 20,
      rangedEvasion: 20,
      magicEvasion: 20,
      allEvasion: 25,
      meleeEndurance: 45,
      rangedEndurance: 45,
      magicEndurance: 45,
      allEndurance: 55,
      heavyEvasion: 50,
      damageReduction: 55,
      skillDamageResist: 60,
      maxHealth: 75,
    },
  },
  {
    id: 'healer_pvp_seeker',
    name: '💚 Healer PvP · Varinha / Arco (Cleanse + Sobrevivência)',
    description: 'Sobrevivência extrema sob foco inimigo (Resist. Crítica, Evasão Pesada, Vida, CDR) com Estrela Purificadora + Orquestra dos Pesadelos.',
    attackType: 'magic',
    weaponMainCategory: 'Wand',
    weaponOffCategory: 'Bow',
    shortFight60s: false,
    skillCores: {
      weapon: 'Perk_wand_aa_t2_polymorph_002',
      armor: 'Perk_EA_06_431',
      accessory: 'Perk_EA_58_431',
    },
    constraints: {},
    weights: {
      dps: 15,
      critChance: 10,
      critDmg: 10,
      heavyChance: 35,
      heavyDmg: 10,
      bonusDmg: 5,
      attackSpeed: 25,
      cdr: 80,
      blockOffhand: 0,
      attrSTR: 50,
      attrDEX: 15,
      attrWIS: 65,
      attrPER: 30,
      attrCON: 75,
      meleeEvasion: 60,
      rangedEvasion: 60,
      magicEvasion: 60,
      allEvasion: 70,
      meleeEndurance: 85,
      rangedEndurance: 85,
      magicEndurance: 85,
      allEndurance: 95,
      heavyEvasion: 90,
      damageReduction: 80,
      skillDamageResist: 85,
      maxHealth: 90,
    },
  },
  {
    id: 'predator_pvp',
    name: '⚔️ [PvP] Predator · Manopla / Adaga (Esquiva + Gravação Carmesim)',
    description: 'PvP Small-Scale/GvG: Gravação Carmesim (dano fixo ignorando defesa) + Esquiva, Resist. Crítica e Vida.',
    attackType: 'melee',
    weaponMainCategory: 'Gauntlet',
    weaponOffCategory: 'Dagger',
    shortFight60s: false,
    skillCores: {
      armor: 'Perk_EA_60_431',
      accessory: 'Perk_EA_53_431',
    },
    constraints: {},
    weights: {
      dps: 55, critChance: 35, critDmg: 35, heavyChance: 35, heavyDmg: 25, bonusDmg: 10, attackSpeed: 25, cdr: 25, blockOffhand: 25,
      attrSTR: 35, attrDEX: 45, attrWIS: 10, attrPER: 35, attrCON: 45,
      meleeEvasion: 70, rangedEvasion: 70, magicEvasion: 70, allEvasion: 80,
      meleeEndurance: 65, rangedEndurance: 65, magicEndurance: 65, allEndurance: 75,
      heavyEvasion: 70, damageReduction: 55, skillDamageResist: 70, maxHealth: 65,
    },
  },
  {
    id: 'gs_gauntlet_pvp',
    name: '⚔️ [PvP] Mauler · GS / Manopla (Bruiser + Gravação Carmesim)',
    description: 'Bruiser de linha de frente PvP: Gravação Carmesim + Onda Cortante com Resistência Crítica, Evasão Pesada e Vida.',
    attackType: 'melee',
    weaponMainCategory: 'Gauntlet',
    weaponOffCategory: 'Sword2h',
    shortFight60s: false,
    skillCores: {
      armor: 'Perk_EA_60_431',
      accessory: 'Perk_EA_21_431',
    },
    constraints: {},
    weights: {
      dps: 50, critChance: 25, critDmg: 25, heavyChance: 45, heavyDmg: 35, bonusDmg: 10, attackSpeed: 20, cdr: 30, blockOffhand: 30,
      attrSTR: 60, attrDEX: 20, attrWIS: 15, attrPER: 35, attrCON: 65,
      meleeEvasion: 45, rangedEvasion: 45, magicEvasion: 45, allEvasion: 50,
      meleeEndurance: 80, rangedEndurance: 80, magicEndurance: 80, allEndurance: 90,
      heavyEvasion: 85, damageReduction: 75, skillDamageResist: 80, maxHealth: 85,
    },
  },
  {
    id: 'ravager_pvp',
    name: '⚔️ [PvP] Ravager · GS / Adaga (Dive Assassin)',
    description: 'Assassino de mergulho PvP: Execução + Pântano Venenoso com Esquiva, Percepção (Acerto) e Burst Pesado.',
    attackType: 'melee',
    weaponMainCategory: 'Sword2h',
    weaponOffCategory: 'Dagger',
    shortFight60s: false,
    skillCores: {
      weapon: 'Perk_sword2h_aa_t2_polymorph_002',
      armor: 'Perk_EA_23_431',
      accessory: 'Perk_EA_53_431',
    },
    constraints: {},
    weights: {
      dps: 60, critChance: 45, critDmg: 45, heavyChance: 45, heavyDmg: 35, bonusDmg: 10, attackSpeed: 25, cdr: 25, blockOffhand: 0,
      attrSTR: 45, attrDEX: 50, attrWIS: 10, attrPER: 45, attrCON: 35,
      meleeEvasion: 75, rangedEvasion: 75, magicEvasion: 75, allEvasion: 85,
      meleeEndurance: 50, rangedEndurance: 50, magicEndurance: 50, allEndurance: 60,
      heavyEvasion: 65, damageReduction: 50, skillDamageResist: 65, maxHealth: 60,
    },
  },
  {
    id: 'spear_dagger_pve',
    name: '⚔️ [PvE] Shadowdancer · Lança / Adaga (DPS Cleave & Boss)',
    description: 'Lança + Adaga PvE: Fome de Bellandir + Pântano Venenoso com Crítico, Dano Pesado e Vel. de Ataque.',
    attackType: 'melee',
    weaponMainCategory: 'Spear',
    weaponOffCategory: 'Dagger',
    shortFight60s: true,
    skillCores: {
      weapon: 'Perk_spear_aa_t1_Arch_005',
      armor: 'Perk_EA_53_431',
      accessory: 'Perk_EA_33_431',
    },
    constraints: {},
    weights: {
      dps: 95, critChance: 55, critDmg: 65, heavyChance: 55, heavyDmg: 55, bonusDmg: 20, attackSpeed: 40, cdr: 35, blockOffhand: 0,
      attrSTR: 45, attrDEX: 60, attrWIS: 25, attrPER: 25, attrCON: 10,
      ...ZERO_DEFENSE_WEIGHTS,
    },
  },
  {
    id: 'spear_dagger_pvp',
    name: '⚔️ [PvP] Shadowdancer · Lança / Adaga (Skirmisher)',
    description: 'PvP móvel com Lança + Adaga: Fome de Bellandir + Massacre com Esquiva alta e Burst.',
    attackType: 'melee',
    weaponMainCategory: 'Spear',
    weaponOffCategory: 'Dagger',
    shortFight60s: false,
    skillCores: {
      weapon: 'Perk_spear_aa_t1_Arch_005',
      armor: 'Perk_EA_33_431',
      accessory: 'Perk_EA_53_431',
    },
    constraints: {},
    weights: {
      dps: 60, critChance: 45, critDmg: 45, heavyChance: 40, heavyDmg: 30, bonusDmg: 10, attackSpeed: 30, cdr: 25, blockOffhand: 0,
      attrSTR: 35, attrDEX: 55, attrWIS: 10, attrPER: 45, attrCON: 35,
      meleeEvasion: 75, rangedEvasion: 75, magicEvasion: 75, allEvasion: 85,
      meleeEndurance: 55, rangedEndurance: 55, magicEndurance: 55, allEndurance: 65,
      heavyEvasion: 65, damageReduction: 50, skillDamageResist: 65, maxHealth: 60,
    },
  },
  {
    id: 'gladiator_pve',
    name: '⚔️ [PvE] Gladiator · Lança / GS (Bruiser DPS)',
    description: 'Lança + Espada Grande PvE: 130 FOR, Dano Pesado e Cleave com Fome de Bellandir + Onda Cortante.',
    attackType: 'melee',
    weaponMainCategory: 'Spear',
    weaponOffCategory: 'Sword2h',
    shortFight60s: false,
    skillCores: {
      weapon: 'Perk_spear_aa_t1_Arch_005',
      armor: 'Perk_EA_21_431',
      accessory: 'Perk_EA_23_431',
    },
    constraints: {},
    weights: {
      dps: 90, critChance: 40, critDmg: 50, heavyChance: 65, heavyDmg: 70, bonusDmg: 15, attackSpeed: 30, cdr: 35, blockOffhand: 0,
      attrSTR: 70, attrDEX: 40, attrWIS: 20, attrPER: 25, attrCON: 15,
      ...ZERO_DEFENSE_WEIGHTS,
    },
  },
  {
    id: 'gladiator_pvp',
    name: '⚔️ [PvP] Gladiator · Lança / GS (Frontline Bruiser)',
    description: 'Bruiser de linha de frente em GvG/Cerco: Resistência Crítica, Evasão Pesada, Vida + Onda Cortante e Execução.',
    attackType: 'melee',
    weaponMainCategory: 'Spear',
    weaponOffCategory: 'Sword2h',
    shortFight60s: false,
    skillCores: {
      weapon: 'Perk_spear_aa_S1_000',
      armor: 'Perk_EA_21_431',
      accessory: 'Perk_EA_23_431',
    },
    constraints: {},
    weights: {
      dps: 45, critChance: 25, critDmg: 25, heavyChance: 45, heavyDmg: 35, bonusDmg: 10, attackSpeed: 20, cdr: 30, blockOffhand: 0,
      attrSTR: 60, attrDEX: 20, attrWIS: 15, attrPER: 40, attrCON: 65,
      meleeEvasion: 45, rangedEvasion: 45, magicEvasion: 45, allEvasion: 50,
      meleeEndurance: 80, rangedEndurance: 80, magicEndurance: 80, allEndurance: 90,
      heavyEvasion: 85, damageReduction: 75, skillDamageResist: 80, maxHealth: 85,
    },
  },
  {
    id: 'scout_pvp',
    name: '🏹 [PvP] Scout · Arco / Balestra (Skirmisher Móvel)',
    description: 'PvP móvel de Arco + Balestra: Cordy + Tempestade de Lâminas + Tiro Perfurante com Esquiva e Burst.',
    attackType: 'ranged',
    weaponMainCategory: 'Bow',
    weaponOffCategory: 'Crossbow',
    shortFight60s: false,
    skillCores: {
      weapon: 'Perk_crossbow_aa_t2_polymorph_002',
      armor: 'Perk_EA_32_431',
      accessory: 'Perk_EA_49_431',
    },
    constraints: {},
    weights: {
      dps: 60, critChance: 40, critDmg: 40, heavyChance: 40, heavyDmg: 35, bonusDmg: 40, attackSpeed: 35, cdr: 35, blockOffhand: 0,
      attrSTR: 20, attrDEX: 55, attrWIS: 20, attrPER: 45, attrCON: 35,
      meleeEvasion: 70, rangedEvasion: 70, magicEvasion: 70, allEvasion: 80,
      meleeEndurance: 55, rangedEndurance: 55, magicEndurance: 55, allEndurance: 65,
      heavyEvasion: 65, damageReduction: 50, skillDamageResist: 65, maxHealth: 60,
    },
  },
  {
    id: 'scorpion_pve',
    name: '🏹 [PvE] Scorpion · Balestra / Adaga (Single-Target Boss)',
    description: 'Rei de Bônus de Dano em alvo único: Fragmento de Akman em Fúria + Barragem Concentrada + Pântano Venenoso.',
    attackType: 'ranged',
    weaponMainCategory: 'Crossbow',
    weaponOffCategory: 'Dagger',
    shortFight60s: true,
    skillCores: {
      weapon: 'Perk_crossbow_aa_S1_000',
      armor: 'Perk_EA_52_431',
      accessory: 'Perk_EA_53_431',
    },
    constraints: {},
    weights: {
      dps: 90, critChance: 45, critDmg: 50, heavyChance: 60, heavyDmg: 65, bonusDmg: 90, attackSpeed: 45, cdr: 40, blockOffhand: 0,
      attrSTR: 15, attrDEX: 65, attrWIS: 35, attrPER: 30, attrCON: 10,
      ...ZERO_DEFENSE_WEIGHTS,
    },
  },
  {
    id: 'scorpion_pvp',
    name: '🏹 [PvP] Scorpion · Balestra / Adaga (Assassino Backline)',
    description: 'Rei do PvP Small-Scale: Cordy + Tempestade de Lâminas + Pântano Venenoso com Esquiva máxima e burst.',
    attackType: 'ranged',
    weaponMainCategory: 'Crossbow',
    weaponOffCategory: 'Dagger',
    shortFight60s: false,
    skillCores: {
      weapon: 'Perk_crossbow_aa_t2_polymorph_002',
      armor: 'Perk_EA_32_431',
      accessory: 'Perk_EA_53_431',
    },
    constraints: {},
    weights: {
      dps: 60, critChance: 45, critDmg: 45, heavyChance: 40, heavyDmg: 30, bonusDmg: 50, attackSpeed: 35, cdr: 30, blockOffhand: 0,
      attrSTR: 15, attrDEX: 60, attrWIS: 15, attrPER: 45, attrCON: 30,
      meleeEvasion: 80, rangedEvasion: 80, magicEvasion: 80, allEvasion: 90,
      meleeEndurance: 45, rangedEndurance: 45, magicEndurance: 45, allEndurance: 55,
      heavyEvasion: 60, damageReduction: 45, skillDamageResist: 65, maxHealth: 55,
    },
  },
  {
    id: 'infiltrator_pve',
    name: '🏹 [PvE] Infiltrator · Arco / Adaga (Olho de Ventius + Crit)',
    description: 'Arco + Adaga PvE: Olho de Ventius + Última Tentativa Nobre + Massacre para explosões de Crítico à distância.',
    attackType: 'ranged',
    weaponMainCategory: 'Bow',
    weaponOffCategory: 'Dagger',
    shortFight60s: false,
    skillCores: {
      weapon: 'Perk_bow_aa_t5_boss_003',
      armor: 'Perk_EA_29_431',
      accessory: 'Perk_EA_33_431',
    },
    constraints: {},
    weights: {
      dps: 95, critChance: 60, critDmg: 75, heavyChance: 50, heavyDmg: 55, bonusDmg: 15, attackSpeed: 30, cdr: 55, blockOffhand: 0,
      attrSTR: 15, attrDEX: 70, attrWIS: 35, attrPER: 30, attrCON: 10,
      ...ZERO_DEFENSE_WEIGHTS,
    },
  },
  {
    id: 'infiltrator_pvp',
    name: '🏹 [PvP] Infiltrator · Arco / Adaga (Pick Assassin)',
    description: 'Sniper furtivo PvP: Bombardeio de Tevent + Tiro Perfurante + Massacre com Esquiva e Acerto à distância.',
    attackType: 'ranged',
    weaponMainCategory: 'Bow',
    weaponOffCategory: 'Dagger',
    shortFight60s: false,
    skillCores: {
      weapon: 'Perk_bow_aa_t1_nomal_009',
      armor: 'Perk_EA_49_431',
      accessory: 'Perk_EA_33_431',
    },
    constraints: {},
    weights: {
      dps: 60, critChance: 50, critDmg: 50, heavyChance: 35, heavyDmg: 30, bonusDmg: 10, attackSpeed: 25, cdr: 35, blockOffhand: 0,
      attrSTR: 15, attrDEX: 60, attrWIS: 15, attrPER: 50, attrCON: 30,
      meleeEvasion: 75, rangedEvasion: 75, magicEvasion: 75, allEvasion: 85,
      meleeEndurance: 50, rangedEndurance: 50, magicEndurance: 50, allEndurance: 60,
      heavyEvasion: 60, damageReduction: 45, skillDamageResist: 65, maxHealth: 55,
    },
  },
  {
    id: 'liberator_pvp',
    name: '🏹 [PvP] Liberator · Arco / Cajado (Sniper GvG)',
    description: 'Sniper de longo alcance para GvG/Cerco: Tevent + Tiro Perfurante + Zero Absoluto com Resist. Crítica e Vida.',
    attackType: 'ranged',
    weaponMainCategory: 'Bow',
    weaponOffCategory: 'Staff',
    shortFight60s: false,
    skillCores: {
      weapon: 'Perk_bow_aa_t1_nomal_009',
      armor: 'Perk_EA_49_431',
      accessory: 'Perk_EA_07_431',
    },
    constraints: {},
    weights: {
      dps: 55, critChance: 45, critDmg: 45, heavyChance: 40, heavyDmg: 35, bonusDmg: 10, attackSpeed: 25, cdr: 45, blockOffhand: 0,
      attrSTR: 25, attrDEX: 55, attrWIS: 30, attrPER: 45, attrCON: 40,
      meleeEvasion: 55, rangedEvasion: 55, magicEvasion: 55, allEvasion: 65,
      meleeEndurance: 75, rangedEndurance: 75, magicEndurance: 75, allEndurance: 85,
      heavyEvasion: 75, damageReduction: 60, skillDamageResist: 75, maxHealth: 70,
    },
  },
  {
    id: 'spellblade_pve',
    name: '🔮 [PvE] Spellblade · Cajado / Adaga (Burst Mágico)',
    description: 'Cajado + Adaga PvE: Fúria de Daigon + Explosão de Nuvens de Trovão + Pântano Venenoso com alto Dano Crítico.',
    attackType: 'magic',
    weaponMainCategory: 'Staff',
    weaponOffCategory: 'Dagger',
    shortFight60s: false,
    skillCores: {
      weapon: 'Perk_staff_aa_S1_000',
      armor: 'Perk_EA_47_431',
      accessory: 'Perk_EA_53_431',
    },
    constraints: {},
    weights: {
      dps: 95, critChance: 55, critDmg: 70, heavyChance: 55, heavyDmg: 55, bonusDmg: 15, attackSpeed: 30, cdr: 50, blockOffhand: 0,
      attrSTR: 15, attrDEX: 65, attrWIS: 50, attrPER: 25, attrCON: 10,
      ...ZERO_DEFENSE_WEIGHTS,
    },
  },
  {
    id: 'spellblade_pvp',
    name: '🔮 [PvP] Spellblade · Cajado / Adaga (Burst & Gelo)',
    description: 'Caster assassino PvP: Bellandir/Daigon + Zero Absoluto + Explosão Gélida com Esquiva e Burst Mágico.',
    attackType: 'magic',
    weaponMainCategory: 'Staff',
    weaponOffCategory: 'Dagger',
    shortFight60s: false,
    skillCores: {
      weapon: 'Perk_staff_aa_t1_nomal_009',
      armor: 'Perk_EA_07_431',
      accessory: 'Perk_EA_57_431',
    },
    constraints: {},
    weights: {
      dps: 60, critChance: 45, critDmg: 45, heavyChance: 40, heavyDmg: 35, bonusDmg: 10, attackSpeed: 25, cdr: 40, blockOffhand: 0,
      attrSTR: 15, attrDEX: 55, attrWIS: 30, attrPER: 45, attrCON: 35,
      meleeEvasion: 75, rangedEvasion: 75, magicEvasion: 75, allEvasion: 85,
      meleeEndurance: 55, rangedEndurance: 55, magicEndurance: 55, allEndurance: 65,
      heavyEvasion: 65, damageReduction: 50, skillDamageResist: 70, maxHealth: 60,
    },
  },
  {
    id: 'invoker_pvp',
    name: '🔮 [PvP] Invoker · Varinha / Cajado (Controle & Burst)',
    description: 'Invoker PvP/GvG: Zero Absoluto + Orquestra dos Pesadelos com Resistência Crítica, Evasão Pesada e CDR.',
    attackType: 'magic',
    weaponMainCategory: 'Wand',
    weaponOffCategory: 'Staff',
    shortFight60s: false,
    skillCores: {
      weapon: 'Perk_wand_aa_t2_polymorph_003',
      armor: 'Perk_EA_07_431',
      accessory: 'Perk_EA_58_431',
    },
    constraints: {},
    weights: {
      dps: 50, critChance: 35, critDmg: 35, heavyChance: 40, heavyDmg: 35, bonusDmg: 10, attackSpeed: 25, cdr: 55, blockOffhand: 0,
      attrSTR: 25, attrDEX: 35, attrWIS: 45, attrPER: 40, attrCON: 50,
      meleeEvasion: 55, rangedEvasion: 55, magicEvasion: 55, allEvasion: 65,
      meleeEndurance: 75, rangedEndurance: 75, magicEndurance: 75, allEndurance: 85,
      heavyEvasion: 80, damageReduction: 65, skillDamageResist: 80, maxHealth: 75,
    },
  },
  {
    id: 'battleweaver_pve',
    name: '🔮 [PvE] Battleweaver · Balestra / Cajado (Híbrido Multi-hit)',
    description: 'Balestra + Cajado PvE: Fragmento de Akman + Barragem Concentrada + Nuvens de Trovão (Bônus de Dano + CDR).',
    attackType: 'ranged',
    weaponMainCategory: 'Crossbow',
    weaponOffCategory: 'Staff',
    shortFight60s: false,
    skillCores: {
      weapon: 'Perk_crossbow_aa_S1_000',
      armor: 'Perk_EA_52_431',
      accessory: 'Perk_EA_47_431',
    },
    constraints: {},
    weights: {
      dps: 90, critChance: 45, critDmg: 50, heavyChance: 55, heavyDmg: 60, bonusDmg: 70, attackSpeed: 40, cdr: 50, blockOffhand: 0,
      attrSTR: 15, attrDEX: 60, attrWIS: 45, attrPER: 30, attrCON: 10,
      ...ZERO_DEFENSE_WEIGHTS,
    },
  },
  {
    id: 'battleweaver_pvp',
    name: '🔮 [PvP] Battleweaver · Balestra / Cajado (Skirmisher)',
    description: 'PvP versátil: Cordy + Tempestade de Lâminas + Zero Absoluto com Esquiva e controle.',
    attackType: 'ranged',
    weaponMainCategory: 'Crossbow',
    weaponOffCategory: 'Staff',
    shortFight60s: false,
    skillCores: {
      weapon: 'Perk_crossbow_aa_t2_polymorph_002',
      armor: 'Perk_EA_32_431',
      accessory: 'Perk_EA_07_431',
    },
    constraints: {},
    weights: {
      dps: 55, critChance: 40, critDmg: 40, heavyChance: 40, heavyDmg: 30, bonusDmg: 40, attackSpeed: 30, cdr: 40, blockOffhand: 0,
      attrSTR: 20, attrDEX: 55, attrWIS: 25, attrPER: 45, attrCON: 35,
      meleeEvasion: 70, rangedEvasion: 70, magicEvasion: 70, allEvasion: 80,
      meleeEndurance: 55, rangedEndurance: 55, magicEndurance: 55, allEndurance: 65,
      heavyEvasion: 65, damageReduction: 50, skillDamageResist: 65, maxHealth: 60,
    },
  },
  {
    id: 'wand_orb_healer_pve',
    name: '💚 [PvE] Healer · Varinha / Orbe (Cura Pura + Buff PT)',
    description: 'Healer PvE S-Tier para Raids: 120% CDR, Sabedoria, Vida + Círculo Mágico Sagrado e Eco de Nébula (+5% cura).',
    attackType: 'magic',
    weaponMainCategory: 'Wand',
    weaponOffCategory: 'Orb',
    shortFight60s: false,
    skillCores: {
      weapon: 'Perk_wand_aa_S1_arch_001',
      armor: 'Perk_EA_38_431',
      accessory: 'Perk_EA_36_431',
    },
    constraints: {},
    weights: {
      dps: 25, critChance: 15, critDmg: 10, heavyChance: 45, heavyDmg: 15, bonusDmg: 5, attackSpeed: 35, cdr: 95, blockOffhand: 0,
      attrSTR: 45, attrDEX: 15, attrWIS: 90, attrPER: 30, attrCON: 45,
      meleeEvasion: 20, rangedEvasion: 20, magicEvasion: 20, allEvasion: 25,
      meleeEndurance: 45, rangedEndurance: 45, magicEndurance: 45, allEndurance: 55,
      heavyEvasion: 50, damageReduction: 55, skillDamageResist: 65, maxHealth: 75,
    },
  },
  {
    id: 'wand_orb_healer_pvp',
    name: '💚 [PvP] Healer · Varinha / Orbe (Cleanse & Imortal)',
    description: 'Healer PvP/GvG: Estrela Purificadora + Pulsação de Nébula com Resistência Crítica, Evasão Pesada e Vida Máxima.',
    attackType: 'magic',
    weaponMainCategory: 'Wand',
    weaponOffCategory: 'Orb',
    shortFight60s: false,
    skillCores: {
      weapon: 'Perk_wand_aa_t2_polymorph_002',
      armor: 'Perk_EA_06_431',
      accessory: 'Perk_EA_46_431',
    },
    constraints: {},
    weights: {
      dps: 10, critChance: 10, critDmg: 5, heavyChance: 35, heavyDmg: 10, bonusDmg: 0, attackSpeed: 25, cdr: 85, blockOffhand: 0,
      attrSTR: 50, attrDEX: 10, attrWIS: 70, attrPER: 25, attrCON: 80,
      meleeEvasion: 55, rangedEvasion: 55, magicEvasion: 55, allEvasion: 65,
      meleeEndurance: 85, rangedEndurance: 85, magicEndurance: 85, allEndurance: 95,
      heavyEvasion: 90, damageReduction: 85, skillDamageResist: 90, maxHealth: 95,
    },
  },
  {
    id: 'templar_pve',
    name: '🛡️ [PvE] Templar · SNS / Varinha (Sustain Tank)',
    description: 'Tank de sustentação para Raids: Escudo Urrante + Círculo Mágico Sagrado + Vida, Redução de Dano e CDR.',
    attackType: 'melee',
    weaponMainCategory: 'Sword',
    weaponOffCategory: 'Wand',
    shortFight60s: false,
    skillCores: {
      weapon: 'Perk_sword_aa_t1_normal_009',
      armor: 'Perk_EA_54_431',
      accessory: 'Perk_EA_38_431',
    },
    constraints: {},
    weights: {
      dps: 30, critChance: 10, critDmg: 10, heavyChance: 35, heavyDmg: 15, bonusDmg: 5, attackSpeed: 20, cdr: 75, blockOffhand: 45,
      attrSTR: 65, attrDEX: 10, attrWIS: 50, attrPER: 25, attrCON: 75,
      meleeEvasion: 20, rangedEvasion: 20, magicEvasion: 20, allEvasion: 25,
      meleeEndurance: 65, rangedEndurance: 65, magicEndurance: 65, allEndurance: 75,
      heavyEvasion: 70, damageReduction: 85, skillDamageResist: 85, maxHealth: 90,
    },
  },
  {
    id: 'templar_pvp',
    name: '🛡️ [PvP] Templar · SNS / Varinha (Cerco / Imortal)',
    description: 'Rei de Cerco e GvG: Escudo Urrante + Orquestra dos Pesadelos com mitigação, Resist. Crítica e Evasão Pesada máximas.',
    attackType: 'melee',
    weaponMainCategory: 'Sword',
    weaponOffCategory: 'Wand',
    shortFight60s: false,
    skillCores: {
      weapon: 'Perk_sword_aa_t2_polymorph_002',
      armor: 'Perk_EA_54_431',
      accessory: 'Perk_EA_58_431',
    },
    constraints: {},
    weights: {
      dps: 10, critChance: 5, critDmg: 5, heavyChance: 20, heavyDmg: 10, bonusDmg: 0, attackSpeed: 15, cdr: 65, blockOffhand: 55,
      attrSTR: 55, attrDEX: 10, attrWIS: 40, attrPER: 30, attrCON: 90,
      meleeEvasion: 35, rangedEvasion: 35, magicEvasion: 35, allEvasion: 40,
      meleeEndurance: 90, rangedEndurance: 90, magicEndurance: 90, allEndurance: 100,
      heavyEvasion: 95, damageReduction: 90, skillDamageResist: 95, maxHealth: 95,
    },
  },
  {
    id: 'pvp_defensivo',
    name: '🛡️ PvP / Defensivo (Esquiva + Resist. Crítica + Vida)',
    description: 'Prioriza Esquivas, Resistência Crítica, Evasão Pesada, Resist. a Habilidade e Vida Máxima mantendo dano competitivo.',
    attackType: 'melee',
    weaponMainCategory: 'Gauntlet',
    weaponOffCategory: 'Dagger',
    shortFight60s: false,
    skillCores: {},
    constraints: {},
    weights: {
      dps: 40,
      critChance: 25,
      critDmg: 25,
      heavyChance: 25,
      heavyDmg: 25,
      bonusDmg: 10,
      attackSpeed: 20,
      cdr: 20,
      blockOffhand: 25,
      attrSTR: 25,
      attrDEX: 25,
      attrWIS: 10,
      attrPER: 25,
      attrCON: 40,
      meleeEvasion: 70,
      rangedEvasion: 70,
      magicEvasion: 70,
      allEvasion: 85,
      meleeEndurance: 75,
      rangedEndurance: 75,
      magicEndurance: 75,
      allEndurance: 85,
      heavyEvasion: 80,
      damageReduction: 60,
      skillDamageResist: 75,
      maxHealth: 65,
    },
  },
  {
    id: 'pure_dps',
    name: 'DPS Puro (Engine · Sem Metas Obrigatórias)',
    description: 'Maximiza o DPS real da engine livremente respeitando o cap de 130 atributos e 1 Heroico por categoria.',
    attackType: 'melee',
    weaponMainCategory: 'Gauntlet',
    weaponOffCategory: 'Dagger',
    shortFight60s: false,
    skillCores: {},
    constraints: {},
    weights: {
      dps: 100,
      critChance: 10,
      critDmg: 15,
      heavyChance: 10,
      heavyDmg: 15,
      bonusDmg: 10,
      attackSpeed: 10,
      cdr: 10,
      blockOffhand: 10,
      attrSTR: 0,
      attrDEX: 0,
      attrWIS: 0,
      attrPER: 0,
      attrCON: 0,
      ...ZERO_DEFENSE_WEIGHTS,
    },
  },
]

export interface ConstraintCheck {
  key: keyof BisConstraints
  label: string
  target: number
  actual: number
  unit: string
  met: boolean
}

export interface CoreActivationStatus {
  slot: 'weapon' | 'armor' | 'accessory'
  coreName: string
  requiredWeaponCategory?: string
  active: boolean
  reason: string
}

export interface ArsenalOptimizeOptions {
  ownedEquipment: Record<number, OwnedEquipmentMeta>
  /** 'owned' = apenas peças do Meu Arsenal; 'all' = todos os itens Épico II / Heroico do catálogo do jogo */
  poolMode?: 'owned' | 'all'
  attackType?: 'melee' | 'ranged' | 'magic'
  weaponMainCategory?: string // ex.: 'Gauntlet'
  weaponOffCategory?: string  // ex.: 'Dagger'
  /** Foco em lutas <= 1 min (valoriza +12% Block -> Off-Hand em Eclipse de Sangue) */
  shortFight60s?: boolean
  /** Metas obrigatórias (thresholds mínimos) */
  constraints?: BisConstraints
  /** Prioridades / pesos de otimização (0..100) */
  weights?: Partial<BisPriorityWeights>
  /** Núcleos de Habilidade definidos para esta build (Arma / Armadura / Acessório) */
  skillCores?: BuildSkillCores
  /** Quando true, exige que a Arma/Armadura/Acessório Heroico atenda os requisitos dos Núcleos selecionados */
  requireCoreActivation?: boolean
  /** Base de atributos antes das 14 peças e dos pontos distribuíveis (padrão: 10 em cada; pode somar Maestrias/Runas/Artefatos) */
  baseAttrs?: Partial<Record<'STR' | 'DEX' | 'WIS' | 'PER' | 'CON', number>>
  /** Total de pontos de atributo distribuíveis (padrão Nv. 60 = 59; custa 1 pt até +20 investidos e 2 pts acima de +20) */
  statPointsPool?: number
  /** Build Real importada do jogo usada como base de Delta (subtrai as 14 peças atuais para obter o chassi exato de Maestrias/Runas/Artefatos/Passivas) */
  baseBuild?: Build | null
  /** Camada 0 (Base Zerada do Personagem: Nv. 60 + Caminho Estelar, Coleções, Títulos, Amitoi, Guilda). Usada quando baseBuild não é informada. */
  baseLayer?: CharacterBaseLayer | null
  /** Camada 1 (Preset de Maestrias ativo do Personagem). Somada sobre a Camada 0 quando baseBuild não é informada. */
  masteryPreset?: CharacterMasteryPreset | null
  /** Camada 2 (Preset de Artefatos ativo do Personagem). Somada sobre Camada 0 + 1 quando baseBuild não é informada. */
  artifactPreset?: CharacterArtifactPreset | null
  /** Camada 3 (Preset de Runas & Sinergias ativo do Personagem). Somada sobre Camada 0 + 1 + 2 quando baseBuild não é informada. */
  runePreset?: CharacterRunePreset | null
  /** Modo de simulação: 'timeline60s' (Skills + Procs 60s), 'overlayPull' (Híbrido c/ Pull Real) ou 'singleSkill' */
  simulationMode?: SimulationMode
  /** Impressão digital extraída de um pull real do Overlay (dummy/boss) */
  overlayPull?: OverlayPullFingerprint | null
  /** Rotação customizada salva pelo usuário no Arquiteto de Skills & Rotação */
  customRotation?: {
    label: string
    skills: SimulatedSkillDef[]
    activeSkillIds?: string[]
    passiveSkillIds?: string[]
    selectedSpecIds?: string[]
  } | null
  /** Bônus extras explícitos fora de equipamentos (Maestrias / Runas / Passivas / Artefatos). Tudo 0 por padrão! */
  extraCharStats?: Partial<Pick<BuildStats,
    | 'critHitChance'
    | 'critDmgPct'
    | 'heavyAttackChance'
    | 'heavyAttackDmgComp'
    | 'bonusDmg'
    | 'attackSpeedPct'
    | 'cdrPct'
    | 'skillDmgBoost'
  >>
}

export interface ArsenalOptimizeResult {
  equippedSlots: Record<string, number>
  slotExtraStats: Record<string, SlotExtraStat[]>
  skillCores: BuildSkillCores
  stats: BuildStats
  defense: DefenseStats
  attrs: Record<'STR' | 'DEX' | 'WIS' | 'PER' | 'CON', number>
  /** Quantos graus foram investidos via pontos de atributo em cada stat */
  allocatedAttrs: Record<'STR' | 'DEX' | 'WIS' | 'PER' | 'CON', number>
  /** Pontos de atributo gastos (considerando custo 1 até +20 e custo 2 acima de +20) */
  pointsSpent: number
  pointsTotal: number
  activeBonuses: string[]
  coreStatuses: CoreActivationStatus[]
  trueDps: number
  eclipseAdjustedDps: number
  avgDamage: number
  totalDmg60s: number
  critPct: number
  heavyPct: number
  blockOffhandPct: number
  filledSlots: number
  score: number
  allConstraintsMet: boolean
  constraintChecks: ConstraintCheck[]
  /** Quando calibrado a partir de uma Build Base (Ficha Real), guarda o DPS de referência da ficha */
  baseBuildDps?: number
  calibratedFromBase?: boolean
  /** Resultado detalhado da Simulação Híbrida 60s (Skills + Procs + Maestria Geral + Pull Real) */
  timelineSim?: TimelineSimulationResult
}

const ATTR_CAP = 130
const DEFAULT_STAT_POINTS_POOL = 59
export const DEFAULT_BASE_ATTRS: Record<'STR' | 'DEX' | 'WIS' | 'PER' | 'CON', number> = {
  STR: 10,
  DEX: 10,
  WIS: 10,
  PER: 10,
  CON: 10,
}

type AttrKey = 'STR' | 'DEX' | 'WIS' | 'PER' | 'CON'
const ATTR_KEYS: AttrKey[] = ['STR', 'DEX', 'WIS', 'PER', 'CON']

/**
 * Distribui os pontos de atributo respeitando a regra real do Throne and Liberty:
 * - Primeiros 20 graus investidos em um atributo custam 1 ponto por grau;
 * - A partir do 21º grau investido no mesmo atributo, custa 2 pontos por grau;
 * - Teto absoluto de 130 por atributo.
 */
function allocateStatPoints(
  gearAttrs: Record<AttrKey, number>,
  pool: number,
  constraints: BisConstraints,
  weights: BisPriorityWeights,
): {
  attrs: Record<AttrKey, number>
  allocatedAttrs: Record<AttrKey, number>
  pointsSpent: number
} {
  const attrs: Record<AttrKey, number> = {
    STR: Math.min(ATTR_CAP, gearAttrs.STR),
    DEX: Math.min(ATTR_CAP, gearAttrs.DEX),
    WIS: Math.min(ATTR_CAP, gearAttrs.WIS),
    PER: Math.min(ATTR_CAP, gearAttrs.PER),
    CON: Math.min(ATTR_CAP, gearAttrs.CON),
  }
  const invested: Record<AttrKey, number> = { STR: 0, DEX: 0, WIS: 0, PER: 0, CON: 0 }
  let remaining = Math.max(0, Math.floor(pool))

  const stepCost = (k: AttrKey) => (invested[k] < 20 ? 1 : 2)

  // 1) Cumprir metas mínimas obrigatórias (ex.: DES >= 120, SAB >= 120)
  const minTargets: Record<AttrKey, number> = {
    STR: Math.min(ATTR_CAP, constraints.minSTR ?? 0),
    DEX: Math.min(ATTR_CAP, constraints.minDEX ?? 0),
    WIS: Math.min(ATTR_CAP, constraints.minWIS ?? 0),
    PER: Math.min(ATTR_CAP, constraints.minPER ?? 0),
    CON: Math.min(ATTR_CAP, constraints.minCON ?? 0),
  }

  let progress = true
  while (remaining > 0 && progress) {
    progress = false
    // Prioriza quem está abaixo da meta e tem menor custo por grau (1 pt antes de 2 pts)
    const needy = ATTR_KEYS
      .filter((k) => attrs[k] < minTargets[k] && attrs[k] < ATTR_CAP && remaining >= stepCost(k))
      .sort((a, b) => {
        const ca = stepCost(a)
        const cb = stepCost(b)
        if (ca !== cb) return ca - cb
        const wa = weights[`attr${a}` as keyof BisPriorityWeights]
        const wb = weights[`attr${b}` as keyof BisPriorityWeights]
        return wb - wa
      })
    if (needy.length > 0) {
      const k = needy[0]
      const c = stepCost(k)
      attrs[k] += 1
      invested[k] += 1
      remaining -= c
      progress = true
    }
  }

  // 2) Investir os pontos restantes maximizando retorno por ponto gasto (peso / custo)
  const effectiveWeight = (k: AttrKey): number => {
    const baseW = weights[`attr${k}` as keyof BisPriorityWeights]
    // Mesmo se o peso explícito do atributo for baixo, DES/STR/WIS/PER/CON dão stats ofensivos reais
    const synergy =
      k === 'DEX' ? (weights.critChance * 0.25 + weights.dps * 0.2) :
      k === 'STR' ? (weights.dps * 0.22 + weights.heavyDmg * 0.15) :
      k === 'WIS' ? (weights.cdr * 0.2 + weights.dps * 0.14) :
      k === 'PER' ? (weights.dps * 0.16) :
      (weights.dps * 0.12 + weights.maxHealth * 0.1)
    return baseW + synergy + 1
  }

  while (remaining > 0) {
    // Regra de eficiência real do jogo: sempre gastar todos os graus de custo 1 (<= +20 investidos)
    // nos atributos úteis antes de pagar 2 pontos por 1 grau em qualquer atributo!
    const cheapCandidates = ATTR_KEYS.filter((k) => attrs[k] < ATTR_CAP && stepCost(k) === 1)
    const poolKeys = cheapCandidates.length > 0 ? cheapCandidates : ATTR_KEYS

    let bestK: AttrKey | null = null
    let bestRatio = -1
    for (const k of poolKeys) {
      if (attrs[k] >= ATTR_CAP) continue
      const c = stepCost(k)
      if (remaining < c) continue
      const ratio = effectiveWeight(k) / c
      if (ratio > bestRatio) {
        bestRatio = ratio
        bestK = k
      }
    }
    if (!bestK) break
    const c = stepCost(bestK)
    attrs[bestK] += 1
    invested[bestK] += 1
    remaining -= c
  }

  return {
    attrs,
    allocatedAttrs: invested,
    pointsSpent: Math.max(0, Math.floor(pool)) - remaining,
  }
}

// Chassi 100% puro (ZERO números inventados de Maestrias/Runas/Passivas):
// apenas a skill de referência para o motor de DPS. Todo stat vem das 14 peças + conjuntos + 59 pts + núcleos
// (mais eventual extraCharStats preenchido explicitamente pelo usuário).
const PURE_SKILL_CHASSIS: BuildStats = {
  ...DEFAULT_STATS,
  skillBaseDamagePct: 595,
  skillBonusBaseDmg: 602,
  skillCooldown: 12,
  skillCastTime: 2,
  minWeaponDmg: 0,
  maxWeaponDmg: 0,
  critHitChance: 0,
  bossCritChance: 0,
  heavyAttackChance: 0,
  bossHeavyChance: 0,
  heavyAttackDmgComp: 0,
  critDmgPct: 0,
  skillDmgBoost: 0,
  bonusDmg: 0,
  speciesDmgBoost: 0,
  cdrPct: 0,
  attackSpeedPct: 0,
  monsterDmgBoostPct: 120,
  dmgBuffPct: 120,
}

/**
 * Calibra o chassi real do personagem a partir de uma Build importada do jogo (Ficha Real + 14 peças atuais):
 *   chassi = FichaReal − ContribuiçãoDas14PeçasAtuais
 * Assim, avaliar as mesmas 14 peças devolve exatamente os números reais da ficha (DPS, Crit, Heavy, CritDmg, etc.),
 * e qualquer troca proposta pelo BiS reflete o ganho/perda real na mesma régua do Comparador!
 */
function calibrateFromBaseBuild(
  baseBuild: Build,
  owned: Record<number, OwnedEquipmentMeta>,
  attackType: 'melee' | 'ranged' | 'magic',
  statPointsPool: number,
): { chassis: BuildStats; baseAttrs: Record<AttrKey, number>; referenceDps: number } {
  const equipped = baseBuild.equippedSlots ?? {}
  const gearStats: Partial<Record<keyof BuildStats, number>> = {}
  const gearAttrs: Record<AttrKey, number> = { STR: 0, DEX: 0, WIS: 0, PER: 0, CON: 0 }
  const setCounts: Record<string, number> = {}

  const addG = (k: keyof BuildStats, v: number) => {
    if (!v) return
    gearStats[k] = Number(((gearStats[k] ?? 0) + v).toFixed(3))
  }

  const mainItem = equipped.weaponMain ? EQUIPMENT_BY_UID.get(equipped.weaponMain) : null
  if (mainItem) {
    if (mainItem.stats.minWeaponDmg) addG('minWeaponDmg', mainItem.stats.minWeaponDmg)
    if (mainItem.stats.maxWeaponDmg) addG('maxWeaponDmg', mainItem.stats.maxWeaponDmg)
  }

  for (const [slotKey, uid] of Object.entries(equipped)) {
    const it = EQUIPMENT_BY_UID.get(uid)
    if (!it) continue
    if (it.setId) setCounts[it.setId] = (setCounts[it.setId] ?? 0) + 1
    for (const [ak, av] of Object.entries(it.attributes || {})) {
      if (ak in gearAttrs) gearAttrs[ak as AttrKey] += av
    }
    for (const [sk, sv] of Object.entries(it.stats || {})) {
      const k = sk as keyof BuildStats
      if (k === 'minWeaponDmg' || k === 'maxWeaponDmg' || typeof sv !== 'number') continue
      if (!isStatValidForFamily(it, k, attackType)) continue
      addG(k, sv)
    }
    const extra = baseBuild.slotExtraStats?.[slotKey] ?? owned[uid]?.extraStats
    if (extra) {
      for (const row of extra) {
        if (row.stat === 'attrSTR') gearAttrs.STR += row.value
        else if (row.stat === 'attrDEX') gearAttrs.DEX += row.value
        else if (row.stat === 'attrWIS') gearAttrs.WIS += row.value
        else if (row.stat === 'attrPER') gearAttrs.PER += row.value
        else if (row.stat === 'attrCON') gearAttrs.CON += row.value
        else if (row.stat in DEFAULT_STATS) addG(row.stat as keyof BuildStats, row.value)
      }
    }
    const meta = owned[uid]
    if (meta && ((meta.traits && meta.traits.length > 0) || meta.uniqueTrait)) {
      const tg = getItemTraitGroup(it)
      if (tg) {
        const chosenIds = [...(meta.traits ?? []), ...(meta.uniqueTrait ? [meta.uniqueTrait] : [])]
        const pool = [...tg.normal, ...(tg.unique ?? [])]
        for (const tid of chosenIds) {
          const tOpt = pool.find((o) => o.id === tid)
          if (!tOpt || !tOpt.stat || !tOpt.value) continue
          if (tOpt.stat === 'attrSTR') gearAttrs.STR += tOpt.value
          else if (tOpt.stat === 'attrDEX') gearAttrs.DEX += tOpt.value
          else if (tOpt.stat === 'attrWIS') gearAttrs.WIS += tOpt.value
          else if (tOpt.stat === 'attrPER') gearAttrs.PER += tOpt.value
          else if (tOpt.stat === 'attrCON') gearAttrs.CON += tOpt.value
          else if (tOpt.stat in DEFAULT_STATS) addG(tOpt.stat as keyof BuildStats, tOpt.value)
        }
      }
    }
  }

  // Atributos totais da ficha real (ex.: STR 120, DEX 130, WIS 123, PER 19, CON 14)
  const sheetAttrs: Record<AttrKey, number> = {
    STR: baseBuild.rawAttributes?.Strength?.total ?? 10,
    DEX: baseBuild.rawAttributes?.Dexterity?.total ?? 10,
    WIS: baseBuild.rawAttributes?.Wisdom?.total ?? 10,
    PER: baseBuild.rawAttributes?.Perception?.total ?? 10,
    CON: baseBuild.rawAttributes?.Fortitude?.total ?? 10,
  }

  // Efeitos derivados dos atributos da ficha (serão somados novamente pelo avaliador)
  const exDex = Math.max(0, sheetAttrs.DEX - 10)
  const exStr = Math.max(0, sheetAttrs.STR - 10)
  const exWis = Math.max(0, sheetAttrs.WIS - 10)
  const exPer = Math.max(0, sheetAttrs.PER - 10)
  const exCon = Math.max(0, sheetAttrs.CON - 10)
  addG('critHitChance', exDex * 5)
  addG('attackSpeedPct', Number((exDex * 0.15).toFixed(2)))
  addG('minWeaponDmg', Math.round(exStr * 0.8 + exPer * 1.0 + exCon * 1.0))
  addG('maxWeaponDmg', Math.round(exStr * 1.5 + exDex * 1.2 + exWis * 0.8 + exPer * 1.2 + exCon * 1.0))
  addG('cdrPct', Number((exWis * 0.25).toFixed(2)))

  // Subtrai bônus de conjuntos atualmente ativos na ficha
  for (const [sid, count] of Object.entries(setCounts)) {
    const setDef = getEquipmentSet(sid)
    if (!setDef) continue
    for (const bonus of setDef.bonuses) {
      if (count < bonus.count) continue
      for (const eff of bonus.effects) {
        if (eff.scope && eff.scope !== attackType) continue
        if (eff.stat === 'blockOffhandPct' || !(eff.stat in DEFAULT_STATS)) continue
        let delta = eff.value
        if (eff.perAttr && eff.perStep) {
          const av = Math.min(eff.maxAttr ?? ATTR_CAP, sheetAttrs[eff.perAttr])
          delta = Number((Math.floor(av / eff.perStep) * eff.value).toFixed(2))
        }
        addG(eff.stat as keyof BuildStats, delta)
      }
    }
  }

  // Se a ficha real já está com a Adaga Emboscada (dagger_aa_S1_001) ou Adaga Heroica + Núcleo Emboscada e Crit >= 3000,
  // os +35% de Dano Crítico da passiva já estão refletidos na ficha real; subtraímos aqui para evitar contagem dupla!
  const baseWeapons = [baseBuild.equippedSlots?.weaponMain, baseBuild.equippedSlots?.weaponOff]
    .map((u) => (u ? EQUIPMENT_BY_UID.get(u) : null))
    .filter((i): i is CatalogEquipmentItem => Boolean(i))
  const baseHasAmbushActive =
    (baseBuild.stats.critHitChance ?? 0) >= 3000 &&
    (baseWeapons.some((w) => w.symbol === 'dagger_aa_S1_001') ||
      (baseBuild.skillCores?.weapon === 'Perk_dagger_aa_S1_001' &&
        baseWeapons.some((w) => w.grade === 'Heroico' && w.category === 'Dagger')))
  if (baseHasAmbushActive) {
    addG('critDmgPct', 35)
  }

  // Chassi residual = Ficha Real − Contribuição das 14 peças/conjuntos/atributos atuais
  const chassis: BuildStats = { ...baseBuild.stats }
  const subtractKeys: Array<keyof BuildStats> = [
    'minWeaponDmg', 'maxWeaponDmg', 'critHitChance', 'heavyAttackChance',
    'critDmgPct', 'heavyAttackDmgComp', 'skillDmgBoost', 'bonusDmg',
    'speciesDmgBoost', 'cdrPct', 'attackSpeedPct',
  ]
  for (const k of subtractKeys) {
    chassis[k] = Number(((baseBuild.stats[k] ?? 0) - (gearStats[k] ?? 0)).toFixed(3))
  }

  // Estima baseAttrs sem os 59 pontos distribuíveis (distribuindo a remoção proporcionalmente nos 3 maiores atributos)
  const rawWithoutGear: Record<AttrKey, number> = {
    STR: Math.max(10, sheetAttrs.STR - gearAttrs.STR),
    DEX: Math.max(10, sheetAttrs.DEX - gearAttrs.DEX),
    WIS: Math.max(10, sheetAttrs.WIS - gearAttrs.WIS),
    PER: Math.max(10, sheetAttrs.PER - gearAttrs.PER),
    CON: Math.max(10, sheetAttrs.CON - gearAttrs.CON),
  }
  let toRemove = Math.max(0, Math.floor(statPointsPool))
  const sortedBySurplus = ATTR_KEYS.slice().sort((a, b) => rawWithoutGear[b] - rawWithoutGear[a])
  for (const k of sortedBySurplus) {
    if (toRemove <= 0) break
    const surplus = Math.max(0, rawWithoutGear[k] - 10)
    const take = Math.min(20, surplus, toRemove)
    rawWithoutGear[k] -= take
    toRemove -= take
  }

  return {
    chassis,
    baseAttrs: rawWithoutGear,
    referenceDps: calcResult(baseBuild.stats).trueDps,
  }
}

function isStatValidForFamily(
  item: CatalogEquipmentItem,
  statKey: keyof BuildStats,
  attackType: 'melee' | 'ranged' | 'magic',
): boolean {
  const scope = item.statScopes?.[statKey]
  if (!scope) return true
  return scope === attackType
}

function checkConstraints(
  stats: BuildStats,
  attrs: Record<'STR' | 'DEX' | 'WIS' | 'PER' | 'CON', number>,
  blockOffhandPct: number,
  constraints: BisConstraints,
): { checks: ConstraintCheck[]; allMet: boolean; penalty: number } {
  const checks: ConstraintCheck[] = []
  let penalty = 0

  const add = (key: keyof BisConstraints, label: string, target: number | undefined, actual: number, unit = '') => {
    if (target == null || !Number.isFinite(target) || target <= 0) return
    const met = actual >= target - 1e-6
    checks.push({ key, label, target, actual: Number(actual.toFixed(1)), unit, met })
    if (!met) {
      const ratio = (target - actual) / Math.max(1, target)
      penalty += 5000 + ratio * 15000
    }
  }

  add('minCrit', 'Chance de Crítico', constraints.minCrit, stats.critHitChance + (stats.bossCritChance || 0))
  add('minHeavy', 'Ataque Pesado', constraints.minHeavy, stats.heavyAttackChance + (stats.bossHeavyChance || 0))
  add('minSTR', 'Força (FOR)', constraints.minSTR, attrs.STR)
  add('minDEX', 'Destreza (DES)', constraints.minDEX, attrs.DEX)
  add('minWIS', 'Sabedoria (SAB)', constraints.minWIS, attrs.WIS)
  add('minPER', 'Percepção (PER)', constraints.minPER, attrs.PER)
  add('minCON', 'Fortaleza (CON)', constraints.minCON, attrs.CON)
  add('minAttackSpeedPct', 'Vel. de Ataque', constraints.minAttackSpeedPct, stats.attackSpeedPct, '%')
  add('minCdrPct', 'Vel. de Recarga (CDR)', constraints.minCdrPct, stats.cdrPct, '%')
  add('minBlockOffhandPct', 'Bloqueio / Off-Hand', constraints.minBlockOffhandPct, blockOffhandPct, '%')

  return { checks, allMet: checks.every((c) => c.met), penalty }
}

function emptyDefense(): DefenseStats {
  return {
    meleeEvasion: 0, rangedEvasion: 0, magicEvasion: 0, allEvasion: 0,
    meleeEndurance: 0, rangedEndurance: 0, magicEndurance: 0, allEndurance: 0,
    heavyEvasion: 0, damageReduction: 0, skillDamageResist: 0,
    maxHealth: 0, meleeDef: 0, rangedDef: 0, magicDef: 0,
  }
}

function addDefenseStat(def: DefenseStats, key: string, val: number) {
  if (!val) return
  if (key === 'allEvasion') {
    def.allEvasion += val
    def.meleeEvasion += val
    def.rangedEvasion += val
    def.magicEvasion += val
  } else if (key === 'allEndurance') {
    def.allEndurance += val
    def.meleeEndurance += val
    def.rangedEndurance += val
    def.magicEndurance += val
  } else if (key in def) {
    const dk = key as keyof DefenseStats
    def[dk] = Number((def[dk] + val).toFixed(2))
  }
}

function computePriorityScore(
  stats: BuildStats,
  defense: DefenseStats,
  attrs: Record<'STR' | 'DEX' | 'WIS' | 'PER' | 'CON', number>,
  eclipseAdjustedDps: number,
  blockOffhandPct: number,
  weights: BisPriorityWeights,
  penalty: number,
  referenceDps = 0,
): number {
  // Escalas calibradas: DPS Real é o eixo principal (normalizado pelo referenceDps quando calibrado por Ficha Real)
  const dpsScale = referenceDps > 10000 ? 0.65 : 1.8
  const weighted =
    (weights.dps / 100) * (eclipseAdjustedDps * dpsScale) +
    (weights.critChance / 100) * ((stats.critHitChance + (stats.bossCritChance || 0)) * 0.55) +
    (weights.critDmg / 100) * (stats.critDmgPct * 28) +
    (weights.heavyChance / 100) * ((stats.heavyAttackChance + (stats.bossHeavyChance || 0)) * 0.65) +
    (weights.heavyDmg / 100) * (stats.heavyAttackDmgComp * 32) +
    (weights.bonusDmg / 100) * (stats.bonusDmg * 2.5) +
    (weights.attackSpeed / 100) * (stats.attackSpeedPct * 18) +
    (weights.cdr / 100) * (stats.cdrPct * 18) +
    (weights.blockOffhand / 100) * (blockOffhandPct * 55) +
    (weights.attrSTR / 100) * (attrs.STR * 8) +
    (weights.attrDEX / 100) * (attrs.DEX * 8) +
    (weights.attrWIS / 100) * (attrs.WIS * 8) +
    (weights.attrPER / 100) * (attrs.PER * 8) +
    (weights.attrCON / 100) * (attrs.CON * 8) +
    (weights.meleeEvasion / 100) * (defense.meleeEvasion * 0.9) +
    (weights.rangedEvasion / 100) * (defense.rangedEvasion * 0.9) +
    (weights.magicEvasion / 100) * (defense.magicEvasion * 0.9) +
    (weights.allEvasion / 100) * (defense.allEvasion * 1.2) +
    (weights.meleeEndurance / 100) * (defense.meleeEndurance * 0.9) +
    (weights.rangedEndurance / 100) * (defense.rangedEndurance * 0.9) +
    (weights.magicEndurance / 100) * (defense.magicEndurance * 0.9) +
    (weights.allEndurance / 100) * (defense.allEndurance * 1.2) +
    (weights.heavyEvasion / 100) * (defense.heavyEvasion * 1.0) +
    (weights.damageReduction / 100) * (defense.damageReduction * 4.0) +
    (weights.skillDamageResist / 100) * (defense.skillDamageResist * 1.4) +
    (weights.maxHealth / 100) * (defense.maxHealth * 0.12)

  return Number((weighted - penalty).toFixed(2))
}

function evaluateCandidate(
  slotMap: Record<string, number>,
  owned: Record<number, OwnedEquipmentMeta>,
  attackType: 'melee' | 'ranged' | 'magic',
  shortFight60s: boolean,
  constraints: BisConstraints,
  weights: BisPriorityWeights,
  configuredCores: BuildSkillCores,
  requireCoreActivation: boolean,
  baseAttrs: Record<AttrKey, number>,
  statPointsPool: number,
  extraCharStats: NonNullable<ArsenalOptimizeOptions['extraCharStats']>,
  chassisStats: BuildStats = PURE_SKILL_CHASSIS,
  referenceDps = 0,
): ArsenalOptimizeResult {
  const stats: BuildStats = { ...chassisStats }
  for (const [k, v] of Object.entries(extraCharStats)) {
    if (typeof v === 'number' && Number.isFinite(v) && v !== 0 && k in stats) {
      const sk = k as keyof BuildStats
      stats[sk] = Number(((stats[sk] ?? 0) + v).toFixed(3))
    }
  }
  const defense: DefenseStats = emptyDefense()
  const rawAttrs: Record<AttrKey, number> = { ...baseAttrs }

  const mainItem = slotMap.weaponMain ? EQUIPMENT_BY_UID.get(slotMap.weaponMain) : null
  if (mainItem) {
    if (mainItem.stats.minWeaponDmg) stats.minWeaponDmg = Math.max(1, stats.minWeaponDmg + mainItem.stats.minWeaponDmg)
    if (mainItem.stats.maxWeaponDmg) stats.maxWeaponDmg = Math.max(stats.minWeaponDmg, stats.maxWeaponDmg + mainItem.stats.maxWeaponDmg)
  }
  const slotExtraStats: Record<string, SlotExtraStat[]> = {}
  const setCounts: Record<string, number> = {}
  const skillCores: BuildSkillCores = { ...configuredCores }
  let heroicWeaponItem: CatalogEquipmentItem | null = null
  let hasHeroicArmor = false
  let hasHeroicAccessory = false
  let hasAmbushDagger = false
  const equippedWeaponCategories = new Set<string>()

  for (const [slotKey, uid] of Object.entries(slotMap)) {
    const it = EQUIPMENT_BY_UID.get(uid)
    if (!it) continue
    if (it.setId) setCounts[it.setId] = (setCounts[it.setId] ?? 0) + 1
    // Arma original que possui o Perk oficial selecionado (ex.: dagger_aa_S1_001 -> Perk_dagger_aa_S1_001)
    if (it.symbol === 'dagger_aa_S1_001') {
      hasAmbushDagger = true
    }

    for (const [ak, av] of Object.entries(it.attributes || {})) {
      if (ak in rawAttrs) rawAttrs[ak as keyof typeof rawAttrs] += av
    }
    for (const [sk, sv] of Object.entries(it.stats || {})) {
      const k = sk as keyof BuildStats
      if (k === 'minWeaponDmg' || k === 'maxWeaponDmg' || typeof sv !== 'number') continue
      if (!isStatValidForFamily(it, k, attackType)) continue
      stats[k] = Number(((stats[k] ?? 0) + sv).toFixed(3))
    }
    for (const [dk, dv] of Object.entries(it.defenseStats || {})) {
      if (typeof dv === 'number') addDefenseStat(defense, dk, dv)
    }

    const meta = owned[uid]
    if (meta?.extraStats && meta.extraStats.length > 0) {
      slotExtraStats[slotKey] = meta.extraStats
      for (const row of meta.extraStats) {
        if (row.stat === 'attrSTR') rawAttrs.STR += row.value
        else if (row.stat === 'attrDEX') rawAttrs.DEX += row.value
        else if (row.stat === 'attrWIS') rawAttrs.WIS += row.value
        else if (row.stat === 'attrPER') rawAttrs.PER += row.value
        else if (row.stat === 'attrCON') rawAttrs.CON += row.value
        else if (row.stat in stats) {
          const k = row.stat as keyof BuildStats
          stats[k] = Number(((stats[k] ?? 0) + row.value).toFixed(3))
        } else {
          addDefenseStat(defense, row.stat, row.value)
        }
      }
    }

    // Soma Características (Traits) oficiais configuradas nesta peça no Meu Arsenal
    if (meta && ((meta.traits && meta.traits.length > 0) || meta.uniqueTrait)) {
      const tg = getItemTraitGroup(it)
      if (tg) {
        const chosenIds = [...(meta.traits ?? []), ...(meta.uniqueTrait ? [meta.uniqueTrait] : [])]
        const pool = [...tg.normal, ...(tg.unique ?? [])]
        for (const tid of chosenIds) {
          const tOpt = pool.find((o) => o.id === tid)
          if (!tOpt || !tOpt.stat || !tOpt.value) continue
          if (tOpt.stat === 'attrSTR') rawAttrs.STR += tOpt.value
          else if (tOpt.stat === 'attrDEX') rawAttrs.DEX += tOpt.value
          else if (tOpt.stat === 'attrWIS') rawAttrs.WIS += tOpt.value
          else if (tOpt.stat === 'attrPER') rawAttrs.PER += tOpt.value
          else if (tOpt.stat === 'attrCON') rawAttrs.CON += tOpt.value
          else if (tOpt.stat in stats) {
            const k = tOpt.stat as keyof BuildStats
            stats[k] = Number(((stats[k] ?? 0) + tOpt.value).toFixed(3))
          } else {
            addDefenseStat(defense, tOpt.stat, tOpt.value)
          }
        }
      }
    }

    if (it.slot === 'weapon') {
      equippedWeaponCategories.add(it.category)
      if (it.grade === 'Heroico') heroicWeaponItem = it
    } else if (it.grade === 'Heroico') {
      if (ARMOR_SLOTS.includes(slotKey as GearSlotKey)) hasHeroicArmor = true
      else if (ACCESSORY_SLOTS.includes(slotKey as GearSlotKey)) hasHeroicAccessory = true
    }
  }

  // Distribuição real dos pontos de atributo (custo 1 até +20 investidos, custo 2 acima de +20, teto 130)
  const { attrs, allocatedAttrs, pointsSpent } = allocateStatPoints(rawAttrs, statPointsPool, constraints, weights)

  const extraDex = Math.max(0, attrs.DEX - 10)
  const extraStr = Math.max(0, attrs.STR - 10)
  const extraWis = Math.max(0, attrs.WIS - 10)
  const extraPer = Math.max(0, attrs.PER - 10)
  const extraCon = Math.max(0, attrs.CON - 10)
  stats.critHitChance += extraDex * 5
  stats.attackSpeedPct += Number((extraDex * 0.15).toFixed(2))
  stats.minWeaponDmg += Math.round(extraStr * 0.8 + extraPer * 1.0 + extraCon * 1.0)
  stats.maxWeaponDmg += Math.round(extraStr * 1.5 + extraDex * 1.2 + extraWis * 0.8 + extraPer * 1.2 + extraCon * 1.0)
  stats.cdrPct += Number((extraWis * 0.25).toFixed(2))

  const activeBonuses: string[] = []
  let extraBlockOffhandPct = 0
  // Regra oficial: efeitos marcados como "não acumulável" (ex.: Ordem Secreta, Conjunto Mortal)
  // não acumulam com outros conjuntos de Dano Crítico ou Dano de Ataque Pesado — prevalece o maior.
  let stackingCritDmg = 0
  let nonStackingCritDmg = 0
  let stackingHeavyDmg = 0
  let nonStackingHeavyDmg = 0

  const isNonStackingStat = (desc: string | undefined, stat: string): boolean => {
    if (!desc) return false
    const d = desc.toLowerCase()
    if (!d.includes('não acumulável') && !d.includes('não pode ser aplicado enquanto outro')) return false
    if (stat === 'critDmgPct') return d.includes('dano crítico')
    if (stat === 'heavyAttackDmgComp') return d.includes('dano de ataque pesado')
    return false
  }

  // Bônus de Conjuntos 100% lidos da tabela oficial (TLItemSetBonus + TLFormulaParameterNew -> equipmentSets.json)
  for (const [sid, count] of Object.entries(setCounts)) {
    const setDef = getEquipmentSet(sid)
    if (!setDef) continue
    for (const bonus of setDef.bonuses) {
      if (count < bonus.count) continue
      let appliedAny = false
      const summaryParts: string[] = []
      for (const eff of bonus.effects) {
        if (eff.scope && eff.scope !== attackType) continue
        let delta = eff.value
        if (eff.perAttr && eff.perStep) {
          const attrVal = Math.min(eff.maxAttr ?? ATTR_CAP, attrs[eff.perAttr])
          delta = Number((Math.floor(attrVal / eff.perStep) * eff.value).toFixed(2))
        }
        if (!delta) continue
        appliedAny = true
        if (eff.stat === 'blockOffhandPct') {
          extraBlockOffhandPct = Number((extraBlockOffhandPct + delta).toFixed(2))
          summaryParts.push(`+${delta}% Bloqueio/Off-Hand`)
        } else if (eff.stat === 'critDmgPct') {
          if (isNonStackingStat(bonus.descriptionPt, 'critDmgPct')) {
            nonStackingCritDmg = Math.max(nonStackingCritDmg, delta)
            summaryParts.push(`+${delta}% Dano Crítico (não acumulável)`)
          } else {
            stackingCritDmg = Number((stackingCritDmg + delta).toFixed(3))
            summaryParts.push(`+${delta}% Dano Crítico`)
          }
        } else if (eff.stat === 'heavyAttackDmgComp') {
          if (isNonStackingStat(bonus.descriptionPt, 'heavyAttackDmgComp')) {
            nonStackingHeavyDmg = Math.max(nonStackingHeavyDmg, delta)
            summaryParts.push(`+${delta}% Dano Pesado (não acumulável)`)
          } else {
            stackingHeavyDmg = Number((stackingHeavyDmg + delta).toFixed(3))
            summaryParts.push(`+${delta}% Dano Pesado`)
          }
        } else if (eff.stat in stats) {
          const k = eff.stat as keyof BuildStats
          stats[k] = Number(((stats[k] ?? 0) + delta).toFixed(3))
          if (k === 'critHitChance') summaryParts.push(`${delta > 0 ? '+' : ''}${delta} Crit`)
          else if (k === 'heavyAttackChance') summaryParts.push(`${delta > 0 ? '+' : ''}${delta} Heavy`)
          else if (k === 'attackSpeedPct') summaryParts.push(`+${delta}% Vel. Atk`)
          else if (k === 'cdrPct') summaryParts.push(`+${delta}% CDR`)
          else if (k === 'skillDmgBoost') summaryParts.push(`+${delta} Amplif. Skill`)
          else if (k === 'bonusDmg') summaryParts.push(`+${delta} Dano Bônus`)
          else if (k === 'dmgBuffPct') summaryParts.push(`+${delta}% Amplif. Dano`)
        } else if (eff.stat in defense) {
          addDefenseStat(defense, eff.stat, delta)
          if (eff.stat === 'maxHealth') summaryParts.push(`+${delta} Vida Máx.`)
          else if (eff.stat === 'damageReduction') summaryParts.push(`+${delta} Red. Dano`)
          else if (eff.stat === 'skillDamageResist') summaryParts.push(`+${delta} Resist. Skill`)
          else if (eff.stat === 'allEndurance') summaryParts.push(`+${delta} Resist. Crítica`)
          else if (eff.stat === 'heavyEvasion') summaryParts.push(`+${delta} Evasão Pesada`)
          else if (eff.stat === 'allEvasion') summaryParts.push(`+${delta} Esquiva`)
        }
      }
      if (appliedAny) {
        activeBonuses.push(`${setDef.namePt} (${bonus.count}p): ${summaryParts.join(' · ')}`)
      }
    }
  }
  if (stackingCritDmg > 0 || nonStackingCritDmg > 0) {
    stats.critDmgPct = Number(((stats.critDmgPct ?? 0) + Math.max(stackingCritDmg, nonStackingCritDmg)).toFixed(3))
  }
  if (stackingHeavyDmg > 0 || nonStackingHeavyDmg > 0) {
    stats.heavyAttackDmgComp = Number(((stats.heavyAttackDmgComp ?? 0) + Math.max(stackingHeavyDmg, nonStackingHeavyDmg)).toFixed(3))
  }

  stats.cdrPct = Math.min(120, Number(stats.cdrPct.toFixed(1)))
  stats.attackSpeedPct = Math.min(150, Number(stats.attackSpeedPct.toFixed(1)))
  stats.critHitChance = Number(stats.critHitChance.toFixed(1))
  stats.heavyAttackChance = Number(stats.heavyAttackChance.toFixed(1))
  stats.critDmgPct = Number(stats.critDmgPct.toFixed(1))
  stats.heavyAttackDmgComp = Number(stats.heavyAttackDmgComp.toFixed(1))

  // Validação real dos 3 Núcleos de Habilidade (exige peça Heroica do espaço + categoria de arma compatível)
  const coreStatuses: CoreActivationStatus[] = []
  let corePenalty = 0

  if (skillCores.weapon) {
    const wc = SKILL_CORE_BY_ID.get(skillCores.weapon)
    const reqCat = wc?.weaponCategory
    const reqLabel = reqCat ? (WEAPON_CATEGORY_LABELS_PT[reqCat] ?? reqCat) : 'Arma'
    const isAmbush = skillCores.weapon === 'Perk_dagger_aa_S1_001'
    const heroicMatches = Boolean(heroicWeaponItem && (!reqCat || heroicWeaponItem.category === reqCat))
    const originalWeaponMatch = Object.values(slotMap).some((u) => {
      const sym = EQUIPMENT_BY_UID.get(u)?.symbol
      return Boolean(sym && `Perk_${sym}`.toLowerCase() === skillCores.weapon!.toLowerCase())
    })
    const active = heroicMatches || originalWeaponMatch
    coreStatuses.push({
      slot: 'weapon',
      coreName: wc?.namePt ?? skillCores.weapon,
      requiredWeaponCategory: reqCat,
      active,
      reason: active
        ? (heroicMatches ? `Ativo via ${heroicWeaponItem!.namePt}` : 'Ativo via arma original do Núcleo')
        : `DESATIVADO — requer ${reqLabel} Heroica ou arma original`,
    })
    if (!active && requireCoreActivation) corePenalty += 12000

    // Núcleo Emboscada (Ambush): só ativa +35% Crit Dmg se Adaga Heroica (ou Adaga original) E Crit >= 3000
    if (isAmbush && active && stats.critHitChance >= 3000) {
      stats.critDmgPct = Number((stats.critDmgPct + 35).toFixed(1))
      activeBonuses.push('Núcleo Emboscada (Adaga Heroica + Crit ≥ 3000): +35% Dano Crítico')
    }
  } else if (hasAmbushDagger && stats.critHitChance >= 3000) {
    stats.critDmgPct = Number((stats.critDmgPct + 35).toFixed(1))
    activeBonuses.push('Adaga Emboscada (Crit ≥ 3000): +35% Dano Crítico')
  }

  if (skillCores.armor) {
    const ac = SKILL_CORE_BY_ID.get(skillCores.armor)
    const reqCat = ac?.weaponCategory
    const reqLabel = reqCat ? (WEAPON_CATEGORY_LABELS_PT[reqCat] ?? reqCat) : undefined
    const weaponOk = !reqCat || equippedWeaponCategories.has(reqCat)
    const active = hasHeroicArmor && weaponOk
    coreStatuses.push({
      slot: 'armor',
      coreName: ac?.namePt ?? skillCores.armor,
      requiredWeaponCategory: reqCat,
      active,
      reason: active
        ? 'Ativo (Armadura Heroica equipada)'
        : !hasHeroicArmor
          ? 'DESATIVADO — requer Armadura Heroica'
          : `DESATIVADO — requer ${reqLabel} equipada`,
    })
    if (!active && requireCoreActivation) corePenalty += 8000
  } else if (requireCoreActivation && !hasHeroicArmor) {
    // Armadura Heroica é sempre obrigatória para habilitar o Núcleo de Armadura (ex.: Olho de Ventius)
    coreStatuses.push({
      slot: 'armor',
      coreName: 'Núcleo de Armadura',
      active: false,
      reason: 'DESATIVADO — requer 1 Armadura Heroica equipada',
    })
    corePenalty += 8000
  }

  if (skillCores.accessory) {
    const xc = SKILL_CORE_BY_ID.get(skillCores.accessory)
    const reqCat = xc?.weaponCategory
    const reqLabel = reqCat ? (WEAPON_CATEGORY_LABELS_PT[reqCat] ?? reqCat) : undefined
    const weaponOk = !reqCat || equippedWeaponCategories.has(reqCat)
    const active = hasHeroicAccessory && weaponOk
    coreStatuses.push({
      slot: 'accessory',
      coreName: xc?.namePt ?? skillCores.accessory,
      requiredWeaponCategory: reqCat,
      active,
      reason: active
        ? 'Ativo (Acessório Heroico equipado)'
        : !hasHeroicAccessory
          ? 'DESATIVADO — requer Acessório Heroico'
          : `DESATIVADO — requer ${reqLabel} equipada`,
    })
    if (!active && requireCoreActivation) corePenalty += 8000
  } else if (requireCoreActivation && !hasHeroicAccessory) {
    // Acessório Heroico é sempre obrigatório para habilitar o Núcleo de Acessório
    coreStatuses.push({
      slot: 'accessory',
      coreName: 'Núcleo de Acessório',
      active: false,
      reason: 'DESATIVADO — requer 1 Acessório Heroico equipado',
    })
    corePenalty += 8000
  }

  // Conversão de Chance de Bloqueio -> Chance de Golpe Off-Hand (Manoplas / Eclipse de Sangue)
  // e perfil de Multi-Hit por categoria de arma entram diretamente na Engine v2 (calculator.ts)
  const hasGauntlet = equippedWeaponCategories.has('Gauntlet')
  const effectiveOffhandFromBlock = hasGauntlet ? extraBlockOffhandPct : 0
  if (effectiveOffhandFromBlock > 0) {
    stats.offHandChancePct = Number(((stats.offHandChancePct ?? 0) + effectiveOffhandFromBlock).toFixed(2))
    stats.offHandDmgRatio = shortFight60s ? 0.65 : 0.55
  }
  if (!stats.hitsPerCast) {
    if (equippedWeaponCategories.has('Crossbow')) stats.hitsPerCast = 4
    else if (equippedWeaponCategories.has('Dagger') || hasGauntlet) stats.hitsPerCast = 3
    else if (equippedWeaponCategories.has('Staff') || equippedWeaponCategories.has('Bow') || equippedWeaponCategories.has('Spear')) stats.hitsPerCast = 2
    else stats.hitsPerCast = 1
  }

  // Aplica efeitos reais dos Núcleos de Habilidade ativos (ex.: Olho de Ventius, Barragem Concentrada, Círculo Mágico Sagrado, Cordy, Tevent)
  const activeCoreIds: string[] = []
  for (const cs of coreStatuses) {
    if (!cs.active) continue
    const id = cs.slot === 'weapon' ? skillCores.weapon : cs.slot === 'armor' ? skillCores.armor : skillCores.accessory
    if (id) activeCoreIds.push(id)
  }
  const coreContext: 'pve' | 'pvp' = (weights.pvpDefense ?? 0) >= 40 ? 'pvp' : 'pve'
  const coreEffects = evaluateActiveSkillCoreEffects(activeCoreIds, equippedWeaponCategories, coreContext)
  for (const [k, v] of Object.entries(coreEffects.statDeltas)) {
    if (typeof v === 'number' && v !== 0 && k in stats) {
      const sk = k as keyof BuildStats
      stats[sk] = Number(((stats[sk] ?? 0) + v).toFixed(3))
    }
  }
  stats.cdrPct = Math.min(120, Number(stats.cdrPct.toFixed(1)))
  for (const s of coreEffects.summaries) activeBonuses.push(s)

  const res = calcResult(stats)
  const eclipseAdjustedDps = Number((res.trueDps * coreEffects.dpsMultiplier).toFixed(1))

  const { checks, allMet, penalty } = checkConstraints(stats, attrs, effectiveOffhandFromBlock, constraints)
  const allCoresOk = !requireCoreActivation || coreStatuses.every((c) => c.active)
  const score = computePriorityScore(stats, defense, attrs, eclipseAdjustedDps, effectiveOffhandFromBlock, weights, penalty + corePenalty, referenceDps)

  return {
    equippedSlots: { ...slotMap },
    slotExtraStats,
    skillCores,
    stats,
    defense,
    attrs,
    allocatedAttrs,
    pointsSpent,
    pointsTotal: statPointsPool,
    activeBonuses,
    coreStatuses,
    trueDps: res.trueDps,
    eclipseAdjustedDps,
    avgDamage: res.avgDamage,
    totalDmg60s: res.totalDmg60s,
    critPct: effectiveCritChancePct(stats),
    heavyPct: effectiveHeavyChancePct(stats),
    blockOffhandPct: effectiveOffhandFromBlock,
    filledSlots: Object.keys(slotMap).length,
    score,
    allConstraintsMet: allMet && allCoresOk,
    constraintChecks: checks,
  }
}

const ARMOR_SLOTS: GearSlotKey[] = ['head', 'cloak', 'chest', 'hands', 'legs', 'feet']
const ACCESSORY_SLOTS: GearSlotKey[] = ['necklace', 'bracelet', 'ring1', 'ring2', 'earring', 'belt', 'brooch']
const ALL_SLOTS: GearSlotKey[] = ['weaponMain', 'weaponOff', ...ARMOR_SLOTS, ...ACCESSORY_SLOTS]

const SLOT_TO_CAT: Record<GearSlotKey, string> = {
  weaponMain: 'weapon', weaponOff: 'weapon',
  head: 'head', cloak: 'cloak', chest: 'chest', hands: 'hands', legs: 'legs', feet: 'feet',
  necklace: 'necklace', bracelet: 'bracelet', ring1: 'ring', ring2: 'ring', earring: 'earring', belt: 'belt', brooch: 'brooch',
}

function countHeroicsInSlots(slotMap: Record<string, number>, keys: GearSlotKey[]): number {
  let count = 0
  for (const k of keys) {
    const uid = slotMap[k]
    if (!uid) continue
    if (EQUIPMENT_BY_UID.get(uid)?.grade === 'Heroico') count += 1
  }
  return count
}

function runCoordinateAscent(
  seedMap: Record<string, number>,
  lockedSlots: Set<GearSlotKey>,
  bySlot: Record<string, CatalogEquipmentItem[]>,
  mainWeapons: CatalogEquipmentItem[],
  offWeapons: CatalogEquipmentItem[],
  ownedEquipment: Record<number, OwnedEquipmentMeta>,
  attackType: 'melee' | 'ranged' | 'magic',
  shortFight60s: boolean,
  constraints: BisConstraints,
  weights: BisPriorityWeights,
  skillCores: BuildSkillCores,
  requireCoreActivation: boolean,
  baseAttrs: Record<AttrKey, number>,
  statPointsPool: number,
  extraCharStats: NonNullable<ArsenalOptimizeOptions['extraCharStats']>,
  chassisStats: BuildStats,
  referenceDps: number,
): ArsenalOptimizeResult {
  const slotMap: Record<string, number> = { ...seedMap }
  const weapons = bySlot.weapon ?? []

  for (let pass = 0; pass < 3; pass++) {
    for (const sk of ALL_SLOTS) {
      if (lockedSlots.has(sk)) continue
      const pool =
        sk === 'weaponMain'
          ? (mainWeapons.length ? mainWeapons : weapons)
          : sk === 'weaponOff'
            ? (offWeapons.length ? offWeapons : weapons)
            : (bySlot[SLOT_TO_CAT[sk]] ?? [])
      if (pool.length === 0) continue

      let bestUid = slotMap[sk]
      let bestScore = bestUid
        ? evaluateCandidate(slotMap, ownedEquipment, attackType, shortFight60s, constraints, weights, skillCores, requireCoreActivation, baseAttrs, statPointsPool, extraCharStats, chassisStats, referenceDps).score
        : -Infinity

      for (const cand of pool) {
        if (sk === 'weaponOff' && cand.uid === slotMap.weaponMain) continue
        if (sk === 'weaponMain' && cand.uid === slotMap.weaponOff) continue
        if (sk === 'ring2' && cand.uid === slotMap.ring1) continue
        if (sk === 'ring1' && cand.uid === slotMap.ring2) continue

        const trial = { ...slotMap, [sk]: cand.uid }
        if (countHeroicsInSlots(trial, ['weaponMain', 'weaponOff']) > 1) continue
        if (countHeroicsInSlots(trial, ARMOR_SLOTS) > 1) continue
        if (countHeroicsInSlots(trial, ACCESSORY_SLOTS) > 1) continue

        const ev = evaluateCandidate(trial, ownedEquipment, attackType, shortFight60s, constraints, weights, skillCores, requireCoreActivation, baseAttrs, statPointsPool, extraCharStats, chassisStats, referenceDps)
        if (ev.score > bestScore) {
          bestScore = ev.score
          bestUid = cand.uid
        }
      }
      if (bestUid) slotMap[sk] = bestUid
    }
  }

  return evaluateCandidate(slotMap, ownedEquipment, attackType, shortFight60s, constraints, weights, skillCores, requireCoreActivation, baseAttrs, statPointsPool, extraCharStats, chassisStats, referenceDps)
}

function resolveCharacterChassis(options: Pick<
  ArsenalOptimizeOptions,
  'ownedEquipment' | 'attackType' | 'statPointsPool' | 'baseBuild' | 'baseLayer' | 'masteryPreset' | 'artifactPreset' | 'runePreset' | 'baseAttrs'
>) {
  const {
    ownedEquipment,
    attackType = 'melee',
    statPointsPool = DEFAULT_STAT_POINTS_POOL,
    baseBuild = null,
    baseLayer = null,
    masteryPreset = null,
    artifactPreset = null,
    runePreset = null,
  } = options

  const calibration =
    baseBuild && baseBuild.equippedSlots && Object.keys(baseBuild.equippedSlots).length > 0
      ? calibrateFromBaseBuild(baseBuild, ownedEquipment, attackType, statPointsPool)
      : null

  const useBaseLayer = !calibration && hasCustomBaseLayer(baseLayer) && baseLayer
  const useMastery = !calibration && masteryPreset && masteryPreset.weapons.length > 0 ? masteryPreset : null
  const useArtifact = !calibration && artifactPreset && (Object.keys(artifactPreset.artifactStats).length > 0 || Object.keys(artifactPreset.setBonuses).length > 0) ? artifactPreset : null
  const useRune = !calibration && runePreset && Object.keys(runePreset.slots).length > 0 ? runePreset : null
  const sumOff = (k: keyof CharacterBaseLayer['offensive']) =>
    (useBaseLayer ? useBaseLayer.offensive[k] || 0 : 0) +
    (useMastery ? useMastery.offensive[k] || 0 : 0) +
    (useArtifact ? useArtifact.offensive[k] || 0 : 0) +
    (useRune ? useRune.offensive[k] || 0 : 0)

  const chassisStats: BuildStats = calibration
    ? calibration.chassis
    : useBaseLayer || useMastery || useArtifact || useRune
      ? {
          ...PURE_SKILL_CHASSIS,
          minWeaponDmg: PURE_SKILL_CHASSIS.minWeaponDmg + sumOff('minWeaponDmg'),
          maxWeaponDmg: PURE_SKILL_CHASSIS.maxWeaponDmg + sumOff('maxWeaponDmg'),
          critHitChance: PURE_SKILL_CHASSIS.critHitChance + sumOff('critHitChance'),
          bossCritChance: PURE_SKILL_CHASSIS.bossCritChance + sumOff('bossCritChance'),
          critDmgPct: PURE_SKILL_CHASSIS.critDmgPct + sumOff('critDmgPct'),
          heavyAttackChance: PURE_SKILL_CHASSIS.heavyAttackChance + sumOff('heavyAttackChance'),
          bossHeavyChance: PURE_SKILL_CHASSIS.bossHeavyChance + sumOff('bossHeavyChance'),
          heavyAttackDmgComp: PURE_SKILL_CHASSIS.heavyAttackDmgComp + sumOff('heavyAttackDmgComp'),
          skillDmgBoost: PURE_SKILL_CHASSIS.skillDmgBoost + sumOff('skillDmgBoost'),
          bonusDmg: PURE_SKILL_CHASSIS.bonusDmg + sumOff('bonusDmg'),
          speciesDmgBoost: PURE_SKILL_CHASSIS.speciesDmgBoost + sumOff('speciesDmgBoost'),
          attackSpeedPct: PURE_SKILL_CHASSIS.attackSpeedPct + sumOff('attackSpeedPct'),
          cdrPct: PURE_SKILL_CHASSIS.cdrPct + sumOff('cdrPct'),
        }
      : PURE_SKILL_CHASSIS

  const baseAttrs: Record<AttrKey, number> = calibration
    ? { ...calibration.baseAttrs }
    : useBaseLayer || useMastery || useArtifact || useRune
      ? {
          STR: (useBaseLayer ? useBaseLayer.attrs.STR : 10) + (useMastery?.attrs.STR ?? 0) + (useArtifact?.attrs.STR ?? 0) + (useRune?.attrs.STR ?? 0),
          DEX: (useBaseLayer ? useBaseLayer.attrs.DEX : 10) + (useMastery?.attrs.DEX ?? 0) + (useArtifact?.attrs.DEX ?? 0) + (useRune?.attrs.DEX ?? 0),
          WIS: (useBaseLayer ? useBaseLayer.attrs.WIS : 10) + (useMastery?.attrs.WIS ?? 0) + (useArtifact?.attrs.WIS ?? 0) + (useRune?.attrs.WIS ?? 0),
          PER: (useBaseLayer ? useBaseLayer.attrs.PER : 10) + (useMastery?.attrs.PER ?? 0) + (useArtifact?.attrs.PER ?? 0) + (useRune?.attrs.PER ?? 0),
          CON: (useBaseLayer ? useBaseLayer.attrs.CON : 10) + (useMastery?.attrs.CON ?? 0) + (useArtifact?.attrs.CON ?? 0) + (useRune?.attrs.CON ?? 0),
        }
      : {
          ...DEFAULT_BASE_ATTRS,
          ...(options.baseAttrs ?? {}),
        }

  return {
    calibration,
    chassisStats,
    baseAttrs,
    referenceDps: calibration ? calibration.referenceDps : 0,
  }
}

/**
 * Motor unificado de avaliação para qualquer conjunto fixo de equipamentos (ex.: Conjuntos do Jogo / Perfis de Combate).
 * Usa exatamente o mesmo chassi (Camadas 0–3 ou Ficha Real) e a mesma função `evaluateCandidate` do Otimizador BiS.
 */
export function evaluateEquipmentBuild(
  equippedSlots: Record<string, number>,
  options: Omit<ArsenalOptimizeOptions, 'weaponMainCategory' | 'weaponOffCategory'>,
): ArsenalOptimizeResult {
  const {
    ownedEquipment,
    poolMode = 'owned',
    attackType = 'melee',
    shortFight60s = true,
    constraints = {},
    skillCores = {},
    requireCoreActivation = false,
    statPointsPool = DEFAULT_STAT_POINTS_POOL,
    extraCharStats = {},
  } = options

  const { calibration, chassisStats, baseAttrs, referenceDps } = resolveCharacterChassis(options)
  const weights: BisPriorityWeights = { ...DEFAULT_BIS_WEIGHTS, ...(options.weights ?? {}) }
  const effectiveOwned =
    poolMode === 'all'
      ? buildTheoreticalOwnedMeta(
          Object.values(equippedSlots)
            .map((uid) => EQUIPMENT_BY_UID.get(uid))
            .filter((it): it is CatalogEquipmentItem => Boolean(it)),
          ownedEquipment,
          weights,
        )
      : ownedEquipment
  const res = evaluateCandidate(
    equippedSlots,
    effectiveOwned,
    attackType,
    shortFight60s,
    constraints,
    weights,
    skillCores,
    requireCoreActivation,
    baseAttrs,
    statPointsPool,
    extraCharStats,
    chassisStats,
    referenceDps,
  )
  return {
    ...res,
    baseBuildDps: calibration ? referenceDps : undefined,
    calibratedFromBase: Boolean(calibration),
  }
}

function scoreTraitOptionForBiS(
  stat: string | undefined,
  value: number | undefined,
  weights: BisPriorityWeights,
): number {
  if (!stat || !value) return 0
  const isPvpDef = hasActiveDefenseWeights(weights)
  const isBonusFocus = (weights.bonusDmg ?? 0) >= 75 && !isPvpDef
  if (stat === 'bonusDmg') return value * (isBonusFocus ? 18 : 1.5)
  if (stat === 'critHitChance') return value * (isPvpDef ? 0.5 : 1.4)
  if (stat === 'heavyAttackChance') return value * (isPvpDef ? 0.7 : 1.7)
  if (stat === 'critDmgPct') return value * 18
  if (stat === 'heavyAttackDmgComp') return value * 18
  if (stat === 'attackSpeedPct') return value * (isBonusFocus ? 25 : 14)
  if (stat === 'cdrPct') return value * 14
  if (stat === 'skillDmgBoost') return value * 1.2
  if (stat === 'speciesDmgBoost') return value * 1.4
  if (stat === 'attrDEX' || stat === 'attrSTR' || stat === 'attrWIS' || stat === 'attrPER') return value * 16
  if (stat === 'maxHealth') return value * (isPvpDef ? 0.15 : 0.04)
  if (stat === 'allEndurance' || stat === 'meleeEndurance' || stat === 'rangedEndurance' || stat === 'magicEndurance') {
    return value * (isPvpDef ? 2.2 : 0.02)
  }
  if (stat === 'heavyEvasion' || stat === 'skillDamageResist' || stat === 'damageReduction') {
    return value * (isPvpDef ? 2.5 : 0.03)
  }
  return value * 0.01
}

/**
 * No modo BiS Teórico ('all'), atribui automaticamente os 3 melhores Traits oficiais
 * + Efeitos Heroicos BiS para itens que ainda não estão no Arsenal do jogador,
 * garantindo comparação justa (full-traitado vs full-traitado)!
 */
function buildTheoreticalOwnedMeta(
  items: CatalogEquipmentItem[],
  baseOwned: Record<number, OwnedEquipmentMeta>,
  weights: BisPriorityWeights,
): Record<number, OwnedEquipmentMeta> {
  const out: Record<number, OwnedEquipmentMeta> = { ...baseOwned }
  const isPvpDef = hasActiveDefenseWeights(weights)
  const isBonusFocus = (weights.bonusDmg ?? 0) >= 75 && !isPvpDef

  for (const it of items) {
    const existing = out[it.uid]
    const hasTraits = Boolean(existing?.traits && existing.traits.length >= 3)
    const hasExtra = Boolean(existing?.extraStats && existing.extraStats.length > 0)
    if (hasTraits && (it.grade !== 'Heroico' || hasExtra)) continue

    let traits = existing?.traits ? [...existing.traits] : []
    if (traits.length < 3) {
      const tg = getItemTraitGroup(it)
      if (tg && tg.normal.length > 0) {
        traits = tg.normal
          .slice()
          .sort((a, b) => scoreTraitOptionForBiS(b.stat, b.value, weights) - scoreTraitOptionForBiS(a.stat, a.value, weights))
          .slice(0, 3)
          .map((o) => o.id)
      }
    }

    let extraStats: SlotExtraStat[] | undefined = existing?.extraStats
    if (it.grade === 'Heroico' && (!extraStats || extraStats.length === 0)) {
      if (it.slot === 'weapon') {
        extraStats = isBonusFocus
          ? [
              { stat: 'attrPER', value: 14 },
              { stat: 'attrDEX', value: 14 },
              { stat: 'attackSpeedPct', value: 8 },
            ]
          : [
              { stat: 'attrDEX', value: 14 },
              { stat: 'attrWIS', value: 14 },
              { stat: 'critHitChance', value: 280 },
            ]
      } else if (isBonusFocus) {
        extraStats = [
          { stat: 'bonusDmg', value: 48 },
          { stat: 'attrDEX', value: 8 },
        ]
      } else if (isPvpDef) {
        extraStats = [
          { stat: 'allEndurance', value: 160 },
          { stat: 'attrSTR', value: 8 },
        ]
      } else {
        extraStats = [
          { stat: 'critHitChance', value: 160 },
          { stat: 'attrDEX', value: 8 },
        ]
      }
    }

    out[it.uid] = {
      ...(existing ?? { uid: it.uid, owned: false, enchantLevel: it.enchantMax || 12 }),
      traits,
      ...(extraStats ? { extraStats } : {}),
    }
  }
  return out
}

/**
 * Otimiza e retorna até Top 3 combinações distintas usando o Arsenal do Personagem,
 * respeitando Metas Obrigatórias (hard constraints) e Prioridades/Pesos definidos pelo jogador.
 */
export function optimizeTopBisFromArsenal(options: ArsenalOptimizeOptions, topN = 3): ArsenalOptimizeResult[] {
  const {
    ownedEquipment: rawOwnedEquipment,
    poolMode = 'owned',
    attackType = 'melee',
    weaponMainCategory = '',
    weaponOffCategory = '',
    shortFight60s = true,
    constraints = {},
    skillCores = {},
    requireCoreActivation = true,
    statPointsPool = DEFAULT_STAT_POINTS_POOL,
    extraCharStats = {},
    baseBuild = null,
  } = options

  const { calibration, chassisStats, baseAttrs, referenceDps } = resolveCharacterChassis(options)

  const weights: BisPriorityWeights = { ...DEFAULT_BIS_WEIGHTS, ...(options.weights ?? {}) }

  const candidateItems: CatalogEquipmentItem[] =
    poolMode === 'all'
      ? EQUIPMENT_CATALOG.filter(
          (i) =>
            (i.grade === 'Épico II' || i.grade === 'Heroico') &&
            !i.symbol.includes('_extract_only'),
        )
      : Object.keys(rawOwnedEquipment)
          .map((k) => EQUIPMENT_BY_UID.get(Number(k)))
          .filter((i): i is CatalogEquipmentItem => Boolean(i))

  // No modo BiS Teórico ('all'), aplica Auto-Traits + Efeitos Heroicos BiS em peças não possuídas!
  const ownedEquipment: Record<number, OwnedEquipmentMeta> =
    poolMode === 'all'
      ? buildTheoreticalOwnedMeta(candidateItems, rawOwnedEquipment, weights)
      : rawOwnedEquipment

  const bySlot: Record<string, CatalogEquipmentItem[]> = {}
  for (const it of candidateItems) {
    if (!bySlot[it.slot]) bySlot[it.slot] = []
    bySlot[it.slot].push(it)
  }

  const weapons = bySlot.weapon ?? []
  const mainWeapons = weaponMainCategory ? weapons.filter((w) => w.category === weaponMainCategory) : weapons
  const offWeapons = weaponOffCategory ? weapons.filter((w) => w.category === weaponOffCategory) : weapons

  // Multi-start: build base atual (se houver) + seed livre + 1 seed fixando cada Arma Heroica válida na Main/Off + 1 seed por Armadura Heroica + sets T4
  const seeds: Array<{ map: Record<string, number>; locks: Set<GearSlotKey> }> = [
    ...(baseBuild?.equippedSlots && Object.keys(baseBuild.equippedSlots).length > 0
      ? [{ map: { ...baseBuild.equippedSlots }, locks: new Set<GearSlotKey>() }]
      : []),
    { map: {}, locks: new Set() },
  ]

  for (const hw of (mainWeapons.length ? mainWeapons : weapons).filter((w) => w.grade === 'Heroico')) {
    seeds.push({ map: { weaponMain: hw.uid }, locks: new Set(['weaponMain']) })
  }
  for (const hw of (offWeapons.length ? offWeapons : weapons).filter((w) => w.grade === 'Heroico')) {
    seeds.push({ map: { weaponOff: hw.uid }, locks: new Set(['weaponOff']) })
  }

  for (const sk of ARMOR_SLOTS) {
    const heroics = (bySlot[SLOT_TO_CAT[sk]] ?? []).filter((i) => i.grade === 'Heroico')
    for (const h of heroics) {
      seeds.push({ map: { [sk]: h.uid }, locks: new Set([sk]) })
    }
  }

  // Seeds dinâmicos para TODOS os conjuntos ofensivos oficiais (equipmentSets.json) presentes no pool
  const offensiveSetIds = Object.values(EQUIPMENT_SETS)
    .filter((s) =>
      s.bonuses.some((b) =>
        b.effects.some((e) => e.value > 0 && (!e.scope || e.scope === attackType)),
      ),
    )
    .map((s) => s.id)

  const twoPieceSeeds: Array<{ sid: string; map: Record<string, number>; locks: Set<GearSlotKey> }> = []
  for (const sid of offensiveSetIds) {
    const pieces = candidateItems.filter((i) => i.setId === sid && ARMOR_SLOTS.includes(i.slot as GearSlotKey))
    if (pieces.length < 2) continue
    const sDef = EQUIPMENT_SETS[sid]
    const counts = new Set(sDef.bonuses.map((b) => b.count))

    if (counts.has(2)) {
      const sMap: Record<string, number> = {}
      const sLocks = new Set<GearSlotKey>()
      for (const it of pieces) {
        const sk = it.slot as GearSlotKey
        if (!sMap[sk]) {
          sMap[sk] = it.uid
          sLocks.add(sk)
          if (sLocks.size === 2) break
        }
      }
      if (sLocks.size === 2) {
        seeds.push({ map: sMap, locks: sLocks })
        twoPieceSeeds.push({ sid, map: sMap, locks: sLocks })
      }
    }
    if (counts.has(4) && pieces.length >= 4) {
      const sMap4: Record<string, number> = {}
      const sLocks4 = new Set<GearSlotKey>()
      for (const it of pieces) {
        const sk = it.slot as GearSlotKey
        if (!sMap4[sk]) {
          sMap4[sk] = it.uid
          sLocks4.add(sk)
          if (sLocks4.size === 4) break
        }
      }
      if (sLocks4.size === 4) seeds.push({ map: sMap4, locks: sLocks4 })
    }
  }

  // Seeds combinados 2p + 2p entre conjuntos T4 sem sobreposição de slots (ex.: Pacto Verde-Gris 1 + 2)
  const t4TwoSeeds = twoPieceSeeds.filter((x) => x.sid.toLowerCase().includes('t4'))
  for (let i = 0; i < t4TwoSeeds.length; i++) {
    for (let j = i + 1; j < t4TwoSeeds.length; j++) {
      const a = t4TwoSeeds[i]
      const b = t4TwoSeeds[j]
      let overlap = false
      for (const sk of a.locks) {
        if (b.locks.has(sk)) { overlap = true; break }
      }
      if (!overlap) {
        seeds.push({
          map: { ...a.map, ...b.map },
          locks: new Set([...a.locks, ...b.locks]),
        })
      }
    }
  }

  const seenSigs = new Set<string>()
  const results: ArsenalOptimizeResult[] = []
  const addResult = (res: ArsenalOptimizeResult) => {
    const sig = ALL_SLOTS.map((k) => res.equippedSlots[k] ?? 0).join(',')
    if (!seenSigs.has(sig)) {
      seenSigs.add(sig)
      results.push(res)
    }
  }

  for (const s of seeds) {
    const res = runCoordinateAscent(
      s.map,
      s.locks,
      bySlot,
      mainWeapons,
      offWeapons,
      ownedEquipment,
      attackType,
      shortFight60s,
      constraints,
      weights,
      skillCores,
      requireCoreActivation,
      baseAttrs,
      statPointsPool,
      extraCharStats,
      chassisStats,
      referenceDps,
    )
    addResult(res)
  }

  // ── Modelo Estatístico Vencedor do Benchmark: Cross-Entropy Method (CEM) ──
  // Aprende a distribuição categórica P_s(item) por slot via elite top-15% (determinístico via Mulberry32)
  const slotPools: Record<GearSlotKey, CatalogEquipmentItem[]> = {
    weaponMain: mainWeapons.length ? mainWeapons : weapons,
    weaponOff: offWeapons.length ? offWeapons : weapons,
    head: bySlot.head ?? [],
    cloak: bySlot.cloak ?? [],
    chest: bySlot.chest ?? [],
    hands: bySlot.hands ?? [],
    legs: bySlot.legs ?? [],
    feet: bySlot.feet ?? [],
    necklace: bySlot.necklace ?? [],
    bracelet: bySlot.bracelet ?? [],
    ring1: bySlot.ring ?? [],
    ring2: bySlot.ring ?? [],
    earring: bySlot.earring ?? [],
    belt: bySlot.belt ?? [],
    brooch: bySlot.brooch ?? [],
  }

  let rngState = 42 >>> 0
  const rng = () => {
    rngState |= 0
    rngState = (rngState + 0x6D2B79F5) | 0
    let t = Math.imul(rngState ^ (rngState >>> 15), 1 | rngState)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }

  const repairSample = (m: Record<string, number>): Record<string, number> => {
    const out = { ...m }
    if (out.weaponMain && out.weaponMain === out.weaponOff) {
      const alt = slotPools.weaponOff.find((i) => i.uid !== out.weaponMain && i.grade !== 'Heroico')
        ?? slotPools.weaponOff.find((i) => i.uid !== out.weaponMain)
      if (alt) out.weaponOff = alt.uid
    }
    if (out.ring1 && out.ring1 === out.ring2) {
      const alt = slotPools.ring2.find((i) => i.uid !== out.ring1 && i.grade !== 'Heroico')
        ?? slotPools.ring2.find((i) => i.uid !== out.ring1)
      if (alt) out.ring2 = alt.uid
    }
    for (const group of [['weaponMain', 'weaponOff'] as GearSlotKey[], ARMOR_SLOTS, ACCESSORY_SLOTS]) {
      const heroSlots = group.filter((sk) => out[sk] && EQUIPMENT_BY_UID.get(out[sk])?.grade === 'Heroico')
      if (heroSlots.length > 1) {
        const keep = heroSlots[Math.floor(rng() * heroSlots.length)]
        for (const sk of heroSlots) {
          if (sk === keep) continue
          const nonH = slotPools[sk].filter((i) => i.grade !== 'Heroico' && i.uid !== out.weaponMain && i.uid !== out.ring1)
          if (nonH.length > 0) out[sk] = nonH[Math.floor(rng() * nonH.length)].uid
        }
      }
    }
    return out
  }

  const probs: Record<string, number[]> = {}
  const uidToIdx: Record<string, Map<number, number>> = {}
  for (const sk of ALL_SLOTS) {
    const p = slotPools[sk]
    probs[sk] = p.length > 0 ? new Array(p.length).fill(1 / p.length) : []
    uidToIdx[sk] = new Map(p.map((it, idx) => [it.uid, idx]))
  }

  const CEM_SAMPLES = 96
  const CEM_ELITE = 15
  const CEM_ITERS = 18
  const CEM_ALPHA = 0.65
  const cemBestList: ArsenalOptimizeResult[] = []

  const sampleIndex = (arr: number[]): number => {
    const r = rng()
    let acc = 0
    for (let i = 0; i < arr.length; i++) {
      acc += arr[i]
      if (r <= acc) return i
    }
    return arr.length - 1
  }

  for (let iter = 0; iter < CEM_ITERS; iter++) {
    const batch: ArsenalOptimizeResult[] = []
    for (let s = 0; s < CEM_SAMPLES; s++) {
      const m: Record<string, number> = {}
      for (const sk of ALL_SLOTS) {
        const p = slotPools[sk]
        if (p.length > 0) m[sk] = p[sampleIndex(probs[sk])].uid
      }
      const fixed = repairSample(m)
      const ev = evaluateCandidate(
        fixed, ownedEquipment, attackType, shortFight60s, constraints,
        weights, skillCores, requireCoreActivation, baseAttrs, statPointsPool, extraCharStats,
        chassisStats, referenceDps,
      )
      batch.push(ev)
    }
    batch.sort((a, b) => (a.allConstraintsMet !== b.allConstraintsMet ? (a.allConstraintsMet ? -1 : 1) : b.score - a.score))
    const elites = batch.slice(0, CEM_ELITE)
    if (elites[0]) cemBestList.push(elites[0])

    for (const sk of ALL_SLOTS) {
      const n = slotPools[sk].length
      if (n === 0) continue
      const counts = new Array<number>(n).fill(0)
      const idxMap = uidToIdx[sk]
      for (const e of elites) {
        const idx = idxMap.get(e.equippedSlots[sk])
        if (idx != null) counts[idx] += 1
      }
      let sum = 0
      for (let i = 0; i < n; i++) {
        probs[sk][i] = (1 - CEM_ALPHA) * probs[sk][i] + CEM_ALPHA * (counts[i] / CEM_ELITE) + 0.002
        sum += probs[sk][i]
      }
      for (let i = 0; i < n; i++) probs[sk][i] /= sum
    }
  }

  // Polimento determinístico nos melhores candidatos do CEM
  cemBestList.sort((a, b) => (a.allConstraintsMet !== b.allConstraintsMet ? (a.allConstraintsMet ? -1 : 1) : b.score - a.score))
  for (const cand of cemBestList.slice(0, 3)) {
    const polished = runCoordinateAscent(
      cand.equippedSlots, new Set(), bySlot, mainWeapons, offWeapons, ownedEquipment,
      attackType, shortFight60s, constraints, weights, skillCores, requireCoreActivation,
      baseAttrs, statPointsPool, extraCharStats, chassisStats, referenceDps,
    )
    addResult(polished)
  }

  // ── Polimento 2-Opt Pairwise Swaps (trocas simultâneas de pares de Armadura e Armas) ──
  results.sort((a, b) => (a.allConstraintsMet !== b.allConstraintsMet ? (a.allConstraintsMet ? -1 : 1) : b.score - a.score))
  if (results.length > 0) {
    let cur = results[0]
    const topForSlot: Record<string, CatalogEquipmentItem[]> = {}
    for (const sk of [...ARMOR_SLOTS, 'weaponMain' as GearSlotKey, 'weaponOff' as GearSlotKey]) {
      topForSlot[sk] = slotPools[sk].slice().sort((a, b) => {
        const sa = evaluateCandidate({ ...cur.equippedSlots, [sk]: a.uid }, ownedEquipment, attackType, shortFight60s, constraints, weights, skillCores, requireCoreActivation, baseAttrs, statPointsPool, extraCharStats, chassisStats, referenceDps).score
        const sb = evaluateCandidate({ ...cur.equippedSlots, [sk]: b.uid }, ownedEquipment, attackType, shortFight60s, constraints, weights, skillCores, requireCoreActivation, baseAttrs, statPointsPool, extraCharStats, chassisStats, referenceDps).score
        return sb - sa
      }).slice(0, 10)
    }

    for (let i = 0; i < ARMOR_SLOTS.length; i++) {
      for (let j = i + 1; j < ARMOR_SLOTS.length; j++) {
        const s1 = ARMOR_SLOTS[i]
        const s2 = ARMOR_SLOTS[j]
        for (const a of topForSlot[s1] ?? []) {
          for (const b of topForSlot[s2] ?? []) {
            const trial = { ...cur.equippedSlots, [s1]: a.uid, [s2]: b.uid }
            if (countHeroicsInSlots(trial, ARMOR_SLOTS) > 1) continue
            const ev = evaluateCandidate(trial, ownedEquipment, attackType, shortFight60s, constraints, weights, skillCores, requireCoreActivation, baseAttrs, statPointsPool, extraCharStats, chassisStats, referenceDps)
            if ((ev.allConstraintsMet && !cur.allConstraintsMet) || (ev.allConstraintsMet === cur.allConstraintsMet && ev.score > cur.score + 0.01)) {
              cur = ev
              addResult(ev)
            }
          }
        }
      }
    }
    for (const a of topForSlot.weaponMain ?? []) {
      for (const b of topForSlot.weaponOff ?? []) {
        if (a.uid === b.uid) continue
        const trial = { ...cur.equippedSlots, weaponMain: a.uid, weaponOff: b.uid }
        if (countHeroicsInSlots(trial, ['weaponMain', 'weaponOff']) > 1) continue
        const ev = evaluateCandidate(trial, ownedEquipment, attackType, shortFight60s, constraints, weights, skillCores, requireCoreActivation, baseAttrs, statPointsPool, extraCharStats, chassisStats, referenceDps)
        if ((ev.allConstraintsMet && !cur.allConstraintsMet) || (ev.allConstraintsMet === cur.allConstraintsMet && ev.score > cur.score + 0.01)) {
          cur = ev
          addResult(ev)
        }
      }
    }
  }

  results.sort((a, b) => {
    if (a.allConstraintsMet !== b.allConstraintsMet) return a.allConstraintsMet ? -1 : 1
    return b.score - a.score
  })

  const mode = options.simulationMode ?? (options.overlayPull ? 'overlayPull' : 'timeline60s')
  const pull = mode === 'overlayPull' ? (options.overlayPull ?? null) : null

  // Âncora de referência para o modo Híbrido: usa a build base (ou o candidato #1) para mapear
  // a proporção exata da Engine v2 + delta de Bonus Damage × hits/s reais sobre o DPS observado no pull!
  let anchorRefTimelineDps: number | undefined
  let anchorRefBonusDmg: number | undefined
  if (pull && results.length > 0) {
    const refStats = baseBuild?.stats ?? results[0].stats
    const refWMain = baseBuild?.equippedSlots?.weaponMain
      ? EQUIPMENT_BY_UID.get(baseBuild.equippedSlots.weaponMain)?.category
      : (results[0].equippedSlots.weaponMain ? EQUIPMENT_BY_UID.get(results[0].equippedSlots.weaponMain)?.category : weaponMainCategory)
    const refWOff = baseBuild?.equippedSlots?.weaponOff
      ? EQUIPMENT_BY_UID.get(baseBuild.equippedSlots.weaponOff)?.category
      : (results[0].equippedSlots.weaponOff ? EQUIPMENT_BY_UID.get(results[0].equippedSlots.weaponOff)?.category : weaponOffCategory)
    const refSim = simulateTimeline60s(refStats, {
      weaponMainCategory: refWMain || undefined,
      weaponOffCategory: refWOff || undefined,
      skillCores: results[0].skillCores,
      unifiedMasteryNodes: options.masteryPreset?.unifiedNodes,
      overlayPull: null,
      customSkills: options.customRotation?.skills,
      customProfileLabel: options.customRotation?.label,
      dynamicBar: options.customRotation?.activeSkillIds?.length
        ? {
            activeSkillIds: options.customRotation.activeSkillIds,
            passiveSkillIds: options.customRotation.passiveSkillIds,
            selectedSpecIds: options.customRotation.selectedSpecIds,
            labelPt: options.customRotation.label,
          }
        : undefined,
    })
    anchorRefTimelineDps = refSim.dps
    anchorRefBonusDmg = refStats.bonusDmg ?? 0
  }

  const finalTop = results.slice(0, Math.max(topN, 12)).map((r) => {
    if (mode === 'singleSkill') {
      return {
        ...r,
        baseBuildDps: calibration ? referenceDps : undefined,
        calibratedFromBase: Boolean(calibration),
      }
    }
    const wMain = r.equippedSlots.weaponMain ? EQUIPMENT_BY_UID.get(r.equippedSlots.weaponMain)?.category : weaponMainCategory
    const wOff = r.equippedSlots.weaponOff ? EQUIPMENT_BY_UID.get(r.equippedSlots.weaponOff)?.category : weaponOffCategory
    const timelineSim = simulateTimeline60s(r.stats, {
      weaponMainCategory: wMain || undefined,
      weaponOffCategory: wOff || undefined,
      skillCores: r.skillCores,
      unifiedMasteryNodes: options.masteryPreset?.unifiedNodes,
      overlayPull: pull,
      anchorRefTimelineDps,
      anchorRefBonusDmg,
      customSkills: options.customRotation?.skills,
      customProfileLabel: options.customRotation?.label,
      dynamicBar: options.customRotation?.activeSkillIds?.length
        ? {
            activeSkillIds: options.customRotation.activeSkillIds,
            passiveSkillIds: options.customRotation.passiveSkillIds,
            selectedSpecIds: options.customRotation.selectedSpecIds,
            labelPt: options.customRotation.label,
          }
        : undefined,
    })
    return {
      ...r,
      baseBuildDps: pull ? pull.observedDps : (calibration ? referenceDps : undefined),
      calibratedFromBase: Boolean(pull || calibration),
      timelineSim,
    }
  })

  // Engine v3 DPS-First (sem dupla contagem de sliders em PvE puro):
  // Quando não há pesos defensivos PvP ativos, a ordem final é 100% pelo DPS Real da Engine v3 APL!
  const isPurePveDps = mode !== 'singleSkill' && !hasActiveDefenseWeights(weights)
  if (pull || isPurePveDps) {
    finalTop.sort((a, b) => {
      if (a.allConstraintsMet !== b.allConstraintsMet) return a.allConstraintsMet ? -1 : 1
      return (b.timelineSim?.dps ?? b.trueDps) - (a.timelineSim?.dps ?? a.trueDps)
    })
  }

  return finalTop.slice(0, topN)
}

/** Compatibilidade: retorna o #1 BiS. */
export function optimizeFromArsenal(options: ArsenalOptimizeOptions): ArsenalOptimizeResult {
  const top = optimizeTopBisFromArsenal(options, 1)
  if (top.length > 0) return top[0]
  return evaluateCandidate(
    {},
    options.ownedEquipment,
    options.attackType ?? 'melee',
    options.shortFight60s ?? true,
    options.constraints ?? {},
    { ...DEFAULT_BIS_WEIGHTS, ...(options.weights ?? {}) },
    options.skillCores ?? {},
    options.requireCoreActivation ?? true,
    { ...DEFAULT_BASE_ATTRS, ...(options.baseAttrs ?? {}) },
    options.statPointsPool ?? DEFAULT_STAT_POINTS_POOL,
    options.extraCharStats ?? {},
  )
}

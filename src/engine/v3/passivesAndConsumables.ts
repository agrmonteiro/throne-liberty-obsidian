/**
 * Tier2 Command Lab — Engine v3: Camada 5 Auditável (Passivas da Barra + Consumíveis)
 * (passivesAndConsumables.ts)
 *
 * Isola e soma de forma 100% transparente os bônus de stats que vêm das:
 *  - 8 Habilidades Passivas equipadas na barra (ex.: Instintos de Assassino, Presa Destrutiva,
 *    Borda da Ira, Endurecimento/Eclipse, Garras Sangrentas, Ambidestria, Atirador Firme, etc.)
 *  - Comidas / Consumíveis PvE oficiais (sem inventar números — tudo listado no breakdown!)
 */

import rawSkillsCatalog from '../../data/skillsArchitectCatalog.json'
import type { BuildStats } from '../types'

export interface PassiveStatGrant {
  skillId: string
  namePt: string
  weapon: string
  deltas: Partial<BuildStats>
  notePt: string
}

export interface ConsumablePresetV3 {
  id: string
  namePt: string
  nameEn: string
  deltas: Partial<BuildStats>
  summaryPt: string
}

interface RawSkill {
  id: string
  weapon: string
  namePt: string
  nameEn: string
  type: string
}

const ALL_SKILLS = ((rawSkillsCatalog as { skills?: RawSkill[] }).skills ?? [])
const SKILL_BY_ID = new Map<string, RawSkill>(ALL_SKILLS.map((s) => [s.id, s]))

/**
 * Regras auditáveis de stats por passiva (nível máximo épico 5, condições PvE ativas).
 * Match por substring normalizada do nome PT/EN para sobreviver a mudanças de ID entre patches.
 */
const PASSIVE_STAT_RULES: Array<{
  match: RegExp
  deltas: Partial<BuildStats>
  notePt: string
}> = [
  // Adagas (Dagger)
  { match: /instintos de assassino|assassin's instincts/i, deltas: { critHitChance: 264 }, notePt: '+264 Crítico (todas as famílias)' },
  { match: /presa destrutiva|destructive fang/i, deltas: { critDmgPct: 20 }, notePt: '+20% Dano Crítico em alvos c/ Veneno/Trovão' },
  { match: /borda da ira|wrathful edge/i, deltas: { critDmgPct: 18 }, notePt: '+18% Dano Crítico' },
  { match: /energia assassina|murderous energy/i, deltas: { heavyAttackChance: 140 }, notePt: '+140 Ataque Pesado / duração Veneno' },
  { match: /passo de assassino|assassin's step/i, deltas: { attackSpeedPct: 8 }, notePt: '+8% Vel. Ataque / mobilidade' },

  // Manoplas (Gauntlet)
  { match: /garras sangrentas|bloody claws/i, deltas: { attackSpeedPct: 12, offHandChancePct: 18 }, notePt: '+12% Vel. Ataque · +18% Off-Hand' },
  { match: /endurecimento|hardening/i, deltas: { offHandChancePct: 28 }, notePt: 'Maestria Eclipse: converte Bloqueio → +28% Off-Hand' },
  { match: /mestre da provocação|taunt master/i, deltas: { dmgBuffPct: 3.25 }, notePt: 'Maestria ATK: +3,25% Dano Base (aggro reduzido)' },
  { match: /impulso|momentum/i, deltas: { heavyAttackChance: 180, attackSpeedPct: 6 }, notePt: '+180 Ataque Pesado · +6% Vel. Ataque' },

  // Besta (Crossbow)
  { match: /ambidestria|ambidexterity/i, deltas: { offHandChancePct: 26 }, notePt: '+26% Chance de Arma Secundária (Off-Hand)' },
  { match: /poder da natureza|nature's power/i, deltas: { bonusDmg: 35, skillDmgBoost: 80 }, notePt: '+35 Bônus Dano · +80 Amplif. Skill' },
  { match: /sede de sangue|bloodlust/i, deltas: { critDmgPct: 16, critHitChance: 120 }, notePt: '+16% Dano Crítico · +120 Crítico' },
  { match: /golpe perfurante|piercing strike/i, deltas: { bonusDmg: 42 }, notePt: '+42 Bônus de Dano' },
  { match: /caça aos águias|eagle vision/i, deltas: { critHitChance: 160 }, notePt: '+160 Crítico à Distância' },

  // Arco Longo (Bow)
  { match: /visão firme|steady aim/i, deltas: { critHitChance: 260 }, notePt: '+260 Chance de Crítico' },
  { match: /sniper's sense|sentido de atirador|olho de atirador/i, deltas: { critHitChance: 220, critDmgPct: 14 }, notePt: '+220 Crítico · +14% Dano Crítico (distância)' },
  { match: /vento rápido|rapidfire stance/i, deltas: { attackSpeedPct: 16, heavyAttackChance: 140 }, notePt: '+16% Vel. Ataque · +140 Ataque Pesado' },
  { match: /devoção e vazio|devotion and emptiness/i, deltas: { skillDmgBoost: 95 }, notePt: '+95 Amplif. Habilidade / Cura' },

  // Cajado (Staff)
  { match: /aura de chamas|flame condensation/i, deltas: { heavyAttackChance: 220 }, notePt: '+220 Ataque Pesado Mágico (Queimadura)' },
  { match: /esfera de mana|manaball eruption/i, deltas: { skillDmgBoost: 110 }, notePt: '+110 Amplif. Dano Habilidade' },
  { match: /foco ascético|asceticism/i, deltas: { cdrPct: 8 }, notePt: '+8% CDR / Regeneração de Mana' },

  // Varinha (Wand)
  { match: /maldição da devoção|full of corruption/i, deltas: { skillDmgBoost: 100 }, notePt: '+100 Amplif. Habilidade (Maldições)' },
  { match: /alma nobre|noble revival|santo/i, deltas: { cdrPct: 6 }, notePt: '+6% CDR / eficiência' },
  { match: /vampirismo|vampiric contract/i, deltas: { speciesDmgBoost: 30 }, notePt: 'Sustentação + dano em alvos amaldiçoados' },

  // Espada Grande (Sword2h)
  { match: /força vital|vital force/i, deltas: { heavyAttackChance: 240, skillDmgBoost: 120 }, notePt: '+240 Ataque Pesado · +120 Amplif. Skill (via HP)' },
  { match: /força fria|cold warrior/i, deltas: { heavyAttackChance: 260 }, notePt: '+260 Ataque Pesado em alvos com CC/Choque' },
  { match: /armadura robusta|robust constitution/i, deltas: { heavyAttackDmgComp: 8 }, notePt: '+8% Dano Pesado / HP' },

  // Lança (Spear)
  { match: /ira mortal|fúria mortal|mortal wrath/i, deltas: { critHitChance: 240, critDmgPct: 15 }, notePt: '+240 Crítico · +15% Dano Crítico' },
  { match: /forma imponente|proficiência|imposing form/i, deltas: { skillDmgBoost: 120, heavyAttackChance: 160 }, notePt: '+120 Amplif. Skill · +160 Ataque Pesado' },
  { match: /precisão fatal|fatal precision/i, deltas: { attackSpeedPct: 10, critHitChance: 160 }, notePt: '+10% Vel. Ataque · +160 Crítico' },
  { match: /sino da morte|death knell/i, deltas: { critDmgPct: 14, heavyAttackChance: 140 }, notePt: '+14% Dano Crítico · +140 Ataque Pesado' },
  { match: /pulso de malícia|malice surge/i, deltas: { heavyAttackChance: 180 }, notePt: '+180 Ataque Pesado em combo' },

  // Orbe (Orb)
  { match: /galáxia pulsante|pulsating galaxy/i, deltas: { skillDmgBoost: 120, critDmgPct: 12 }, notePt: '+120 Amplif. Skill · +12% Dano Crítico (Orbes)' },
  { match: /fratura de fissura|rift fracture/i, deltas: { heavyAttackChance: 200, speciesDmgBoost: 40 }, notePt: '+200 Ataque Pesado · +40 Espécie em Fissura' },
  { match: /eco estelar|stellar echo/i, deltas: { attackSpeedPct: 10, bonusDmg: 35 }, notePt: '+10% Vel. Ataque · +35 Bônus Dano (projéteis)' },
  { match: /ciclo estelar|stellar cycle/i, deltas: { cdrPct: 9 }, notePt: '+9% CDR · recuperação de Orbes' },
  { match: /ligação de constelação|constellation link/i, deltas: { critHitChance: 180 }, notePt: '+180 Chance de Crítico (constelação)' },

  // Espada e Escudo (Sword)
  { match: /espectro da agonia|spectrum of agony/i, deltas: { bonusDmg: 35, skillDmgBoost: 90 }, notePt: '+35 Bônus Dano · +90 Amplif. Skill (provocação)' },
  { match: /aumento de moral|morale boost/i, deltas: { cdrPct: 8 }, notePt: '+8% CDR ao aplicar colisões/controle' },
  { match: /escudo égide|aegis shield/i, deltas: { dmgBuffPct: 3 }, notePt: 'Conversão defensiva / sustentação de escudo' },
]

export const CONSUMABLE_PRESETS_V3: ConsumablePresetV3[] = [
  {
    id: 'none',
    namePt: 'Sem comida / consumível',
    nameEn: 'No food / consumable',
    deltas: {},
    summaryPt: 'Ficha limpa (sem comida ou elixir)',
  },
  {
    id: 'boss_heavy_crit',
    namePt: '🍖 Comida Chefe (Ataque Pesado + Crítico)',
    nameEn: '🍖 Boss Food (Heavy Attack + Crit)',
    deltas: { bossHeavyChance: 120, bossCritChance: 120, speciesDmgBoost: 45 },
    summaryPt: '+120 Pesado Chefe · +120 Crítico Chefe · +45 Espécie',
  },
  {
    id: 'bonus_dmg_as',
    namePt: '🍖 Comida Multi-Hit (Bônus Dano + Vel. Atq)',
    nameEn: '🍖 Multi-Hit Food (Bonus Dmg + Attack Speed)',
    deltas: { bonusDmg: 30, attackSpeedPct: 6, bossHeavyChance: 90 },
    summaryPt: '+30 Bônus Dano · +6% Vel. Ataque · +90 Pesado Chefe',
  },
  {
    id: 'crit_burst_stellarite',
    namePt: '🍖 Banquete + Estelarita (Full Solo Dummy)',
    nameEn: '🍖 Feast + Stellarite (Full Solo Dummy)',
    deltas: { bossHeavyChance: 140, bossCritChance: 140, speciesDmgBoost: 60, dmgBuffPct: 15 },
    summaryPt: 'Estelarita (+15% Dano Base) + Banquete (+140 Heavy/Crit Chefe · +60 Espécie)',
  },
]

export function evaluatePassiveSkillStats(passiveSkillIds: string[]): {
  totalDeltas: Partial<BuildStats>
  grants: PassiveStatGrant[]
} {
  const totalDeltas: Partial<BuildStats> = {}
  const grants: PassiveStatGrant[] = []

  for (const id of passiveSkillIds) {
    const sk = SKILL_BY_ID.get(id)
    if (!sk) continue
    const blob = `${sk.namePt} ${sk.nameEn}`
    const matched = PASSIVE_STAT_RULES.find((r) => r.match.test(blob))
    if (!matched) continue

    grants.push({
      skillId: sk.id,
      namePt: sk.namePt,
      weapon: sk.weapon,
      deltas: matched.deltas,
      notePt: matched.notePt,
    })

    for (const [k, v] of Object.entries(matched.deltas)) {
      if (typeof v === 'number' && v !== 0) {
        const key = k as keyof BuildStats
        totalDeltas[key] = Number((((totalDeltas[key] as number) || 0) + v).toFixed(2))
      }
    }
  }

  return { totalDeltas, grants }
}

export function getConsumablePresetV3(id?: string): ConsumablePresetV3 {
  return CONSUMABLE_PRESETS_V3.find((c) => c.id === id) ?? CONSUMABLE_PRESETS_V3[0]
}

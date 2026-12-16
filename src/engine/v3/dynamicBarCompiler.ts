/**
 * Tier2 Command Lab — Engine v3: Compilador Dinâmico de Barra, Especializações & Núcleos
 * (dynamicBarCompiler.ts)
 *
 * Converte QUALQUER configuração escolhida pelo jogador em Skills & Rotação:
 *   - Barra de skills ativas (`activeSkillIds`)
 *   - Passivas (`passiveSkillIds`)
 *   - Especializações marcadas (`selectedSpecIds`)
 *   - Núcleos de Habilidade (`skillCores` — todos os 149 efeitos de `skillCoreEffects.ts`)
 * em um `CompiledDynamicApl` pronto para rodar no simulador `simulateApl60s` (M10).
 *
 * Benefício direto:
 *   - Tirar/colocar uma skill filler altera conflitos de cast/GCD em 60s.
 *   - Ligar/desligar especializações (ex.: `Dano ▲` execute do Estigma Fatal,
 *     `Velocidade de Conjuração ▲`, `Recarga ▼`, `Sangue Fresco ▲`) muda o DPS na hora.
 *   - Trocar qualquer núcleo de Arma/Armadura/Acessório muda stats e procs sem dupla contagem.
 */

import rawSkillsCatalog from '../../data/skillsArchitectCatalog.json'
import { evaluateActiveSkillCoreEffects } from '../skillCoreEffects'
import type { BuildSkillCores, BuildStats } from '../types'
import type { AplArchetypeConfig, AplProcDef, AplSkillDef } from './aplCombatSim'
import { resolveArchetypeKeyV3, type TargetTypeV3 } from './tlDamageKernel'

export interface DynamicBarInput {
  activeSkillIds: string[]
  passiveSkillIds?: string[]
  selectedSpecIds?: string[]
  skillCores?: BuildSkillCores
  weaponMain?: string
  weaponOff?: string
  targetType?: TargetTypeV3
  labelPt?: string
}

export interface CompiledDynamicApl {
  config: AplArchetypeConfig
  /** Bônus diretos de stats provenientes dos 149 núcleos catalogados (ex.: +60 Species) */
  coreStatBonuses: Partial<BuildStats>
  /** Multiplicador adicional dos núcleos genéricos que não têm proc dedicado na timeline */
  genericCoreDpsMult: number
  /** Resumo dos efeitos aplicados (para auditoria/UI) */
  appliedNotes: string[]
}

interface RawSpec {
  id: string
  namePt: string
  nameEn: string
  points: number
  effectPt: string
  effectEn: string
}

interface RawSkill {
  id: string
  weapon: string
  namePt: string
  nameEn: string
  type: string
  role: string
  cooldownSec: number
  manaCost: number
  baseDmgPct?: number
  estHits?: number
  damageType?: string
  isProjectile?: boolean
  castSec?: number
  tags?: string[]
  specializations?: RawSpec[]
}

const ALL_SKILLS = ((rawSkillsCatalog as { skills?: RawSkill[] }).skills ?? [])
const SKILL_BY_ID = new Map<string, RawSkill>(ALL_SKILLS.map((s) => [s.id, s]))

// Núcleos que já possuem simulação dedicada de eventos no aplCombatSim.ts (evita dupla contagem)
const DEDICATED_EVENT_CORE_IDS = new Set([
  'Perk_EA_29_431',               // Olho de Ventius (4.5 aftershocks no Disparo Preciso)
  'Perk_EA_33_431',               // Massacre (+60% Estigma Fatal vs monstros)
  'Perk_EA_53_431',               // Pântano Venenoso (proc on_crit)
  'core_armor_bloodthirsty_claws',// Garras Sanguinárias (+14% nas Garras)
  'core_weapon_lofty_last_shot',  // Última Tentativa Nobre (+500 Crit / -3s CD no Disparo Preciso)
])

/**
 * Compila a barra do usuário (skills + especializações + núcleos) em um perfil APL v3.
 */
export function compileDynamicBarToApl(input: DynamicBarInput): CompiledDynamicApl {
  const selectedSpecs = new Set(input.selectedSpecIds ?? [])
  const activeSkillsRaw = input.activeSkillIds
    .map((id) => SKILL_BY_ID.get(id))
    .filter((s): s is RawSkill => Boolean(s))
  const passiveSkillsRaw = (input.passiveSkillIds ?? [])
    .map((id) => SKILL_BY_ID.get(id))
    .filter((s): s is RawSkill => Boolean(s))

  const targetType: TargetTypeV3 = input.targetType ?? 'dummy'
  const isPvp = targetType === 'pvp'
  const archKey = resolveArchetypeKeyV3(input.weaponMain, input.weaponOff)
  const weapons = [input.weaponMain, input.weaponOff].filter(Boolean) as string[]
  const hasOffhandWeapon = weapons.includes('Dagger') || weapons.includes('Crossbow') || weapons.includes('Gauntlet')

  const appliedNotes: string[] = []

  // Detecta toggles/buffs ativos na barra do usuário
  const nameBlob = activeSkillsRaw.map((s) => `${s.namePt} ${s.nameEn}`.toLowerCase()).join(' | ')
  const hasEclipse = nameBlob.includes('eclipse de sangue') || nameBlob.includes('blood eclipse')
  const hasUmbral = nameBlob.includes('espírito umbral') || nameBlob.includes('umbral spirit')
  const hasInjectVenom = nameBlob.includes('injetar veneno') || nameBlob.includes('inject venom') || nameBlob.includes('injeção letal')
  const hasMothersProtest = nameBlob.includes('protesto da mãe natureza') || nameBlob.includes("mother nature's protest")
  const hasTouchOfDespair = nameBlob.includes('toque de desespero') || nameBlob.includes('toque do desespero') || nameBlob.includes('touch of despair')

  // Buff multiplier base derivado de buffs ativos e passivas selecionadas
  let buffMult = 1.28
  const buffSkillsCount = activeSkillsRaw.filter((s) => s.role === 'buff' || s.role === 'debuff').length
  buffMult += Math.min(0.32, buffSkillsCount * 0.08)
  if (hasEclipse) {
    buffMult += 0.14
    appliedNotes.push('Eclipse de Sangue ativo (habilidades de Manopla transformadas)')
  }
  const offensivePassives = passiveSkillsRaw.filter((p) => {
    const t = `${p.namePt} ${p.nameEn} ${(p.tags ?? []).join(' ')}`.toLowerCase()
    return !t.includes('evasion') && !t.includes('esquiva') && !t.includes('block') && !t.includes('bloqueio')
  }).length
  buffMult += Math.min(0.16, offensivePassives * 0.025)

  // Compila cada skill ativa da barra (ignorando toggles puros de 0 dano como Eclipse/Protesto)
  const compiledSkills: AplSkillDef[] = []
  let resetCdBonus = 0

  for (const sk of activeSkillsRaw) {
    const lowName = `${sk.namePt} ${sk.nameEn}`.toLowerCase()
    const isToggleOnly =
      lowName.includes('eclipse de sangue') ||
      lowName.includes('blood eclipse') ||
      lowName.includes('protesto da mãe natureza') ||
      lowName.includes("mother nature's protest")
    if (isToggleOnly) continue

    if (sk.role === 'reset_cd') {
      resetCdBonus += 0.10
      appliedNotes.push(`${sk.namePt}: acelera recarga da rotação (+10% cadência)`)
      continue
    }

    // Valores base vindos do datamine (build 27405975)
    let pct = sk.baseDmgPct && sk.baseDmgPct > 0 ? sk.baseDmgPct : (sk.role === 'buff' || sk.role === 'debuff' ? 180 : 480)
    let flat = Math.round(pct * 0.68)
    let cd = Math.max(2.5, sk.cooldownSec || 10)
    let cast = Math.max(0.28, sk.castSec || 0.55)
    let hits = Math.max(1, sk.estHits || 1)
    let executeMaxBonusPct: number | undefined
    let detonatePct: number | undefined

    const isStigma = lowName.includes('estigma fatal') || lowName.includes('fatal stigma')
    const isMark = lowName.includes('marca mortal') || lowName.includes('marca de detonação') || lowName.includes('mortal mark')
    const isCurseDet = lowName.includes('explosão de maldição') || lowName.includes('maldição explosiva') || lowName.includes('curse explosion')
    const isCurseBuilder = lowName.includes('toque de desespero') || lowName.includes('toque do desespero') || lowName.includes('touch of despair')
    const isSniping = (lowName.includes('disparo') && lowName.includes('decisivo')) || lowName.includes('decisive sniping')
    const isClaws = lowName.includes('garras consecutivas') || lowName.includes('golpe em cadeia') || lowName.includes('garras sanguinárias')

    if (isStigma) {
      // Escala com stacks de veneno (+7.2% × ~20 stacks) se Injetar Veneno estiver na barra
      if (hasInjectVenom) pct = Math.round(pct * 2.44)
    }
    if (isMark) detonatePct = 0.28
    if (isCurseDet) detonatePct = 0.35
    if (isClaws && hasEclipse) {
      pct = Math.max(pct, 1280)
      hits = Math.max(hits, 6)
      cd = Math.min(cd, 5.2)
    }

    // Aplica TODAS as especializações marcadas pelo jogador nesta skill!
    for (const sp of sk.specializations ?? []) {
      if (!selectedSpecs.has(sp.id)) continue
      const spTxt = `${sp.namePt} ${sp.nameEn} ${sp.effectPt} ${sp.effectEn}`.toLowerCase()

      if (spTxt.includes('missing health') || spTxt.includes('vida perdida') || spTxt.includes('vida restante')) {
        executeMaxBonusPct = (executeMaxBonusPct ?? 0) + 80
        appliedNotes.push(`${sk.namePt} [${sp.namePt}]: execute até +80% por vida perdida`)
      } else if (spTxt.includes('cooldown') || spTxt.includes('recarga')) {
        cd *= 0.85
      } else if (spTxt.includes('casting speed') || spTxt.includes('velocidade de conjuração') || spTxt.includes('charge') || spTxt.includes('carregamento')) {
        cast *= 0.82
      } else if (spTxt.includes('consecutive') || spTxt.includes('additional hit') || spTxt.includes('extra') || spTxt.includes('projétil adicional')) {
        hits += 1
        pct *= 1.12
      } else if (spTxt.includes('damage') || spTxt.includes('dano') || spTxt.includes('monster') || spTxt.includes('chefe') || spTxt.includes('boss')) {
        const boost = sp.points >= 5 ? 1.18 : 1.11
        pct *= boost
      } else if (spTxt.includes('sangue fresco') || spTxt.includes('bleed') || spTxt.includes('poison') || spTxt.includes('burn') || spTxt.includes('curse')) {
        pct *= 1.12
      } else if (spTxt.includes('duration') || spTxt.includes('duração') || spTxt.includes('buff')) {
        buffMult += 0.03
      }
    }

    // Prioridade baseada no DPS/cast real da skill (para a APL priorizar burst forte primeiro)
    const isBuffOrDebuff = sk.role === 'buff' || sk.role === 'debuff'
    const priority = isCurseDet || isMark || isStigma || isSniping || isClaws
      ? 10
      : isBuffOrDebuff
        ? 6
        : Math.max(3, Math.min(9, Math.round(pct / 160)))

    compiledSkills.push({
      id: sk.id,
      namePt: sk.namePt,
      pct: Math.round(pct),
      flat,
      cd: Number((cd / (1 + resetCdBonus)).toFixed(2)),
      cast: Number(cast.toFixed(3)),
      hits,
      offhand: hasOffhandWeapon && (sk.damageType === 'melee' || sk.weapon === 'Crossbow' || sk.weapon === 'Dagger' || sk.weapon === 'Gauntlet'),
      isDot: false,
      priority,
      detonatePct,
      isCurseBuilder,
      isCurseDetonator: isCurseDet,
      isSniping,
      isMarkDetonator: isMark,
      isStigma,
      executeMaxBonusPct,
    })
  }

  // Ordena por prioridade (maior primeiro) e adiciona Ataque Básico como filler
  compiledSkills.sort((a, b) => b.priority - a.priority || b.pct - a.pct)
  compiledSkills.push({
    id: 'aa_dynamic',
    namePt: 'Ataque Básico',
    pct: hasOffhandWeapon ? 180 : 140,
    flat: 75,
    cd: 0,
    cast: hasOffhandWeapon ? 0.58 : 0.78,
    hits: hasOffhandWeapon ? 2 : 1,
    offhand: hasOffhandWeapon,
    isDot: false,
    priority: 1,
  })

  // Monta Procs estritamente ligados às skills presentes na barra!
  const procs: AplProcDef[] = []
  if (hasUmbral) {
    procs.push({ id: 'umbral', namePt: 'Espírito Umbral (On-Hit)', trigger: 'on_hit', chance: 1.35, icdSec: 0, pct: 85, flat: 55, canCrit: true, canHeavy: true })
  }
  if (hasInjectVenom) {
    procs.push({ id: 'veneno', namePt: 'Limite Venenoso (On-Crit)', trigger: 'on_crit', chance: 0.95, icdSec: 0.05, pct: 255, flat: 185, canCrit: true, canHeavy: true })
    procs.push({ id: 'dot_poison', namePt: 'Injeção Letal (DoT)', trigger: 'periodic', intervalSec: 0.18, pct: 68, flat: 45, canCrit: false, canHeavy: false })
  } else if (hasEclipse) {
    procs.push({ id: 'dot_bleed', namePt: 'Sangramento (DoT)', trigger: 'periodic', intervalSec: 0.22, pct: 72, flat: 48, canCrit: false, canHeavy: false })
  }
  if (hasMothersProtest) {
    const hasProjectileSkills = activeSkillsRaw.some((s) => s.isProjectile)
    if (hasProjectileSkills) {
      procs.push({ id: 'gale_bolts', namePt: 'Protesto da Mãe Natureza (Projéteis)', trigger: 'on_hit', chance: 0.85, icdSec: 0.08, pct: 75, flat: 55, canCrit: true, canHeavy: true })
    }
  }
  if (hasTouchOfDespair) {
    procs.push({ id: 'curse_dots', namePt: 'Maldições & Decadência (DoT)', trigger: 'periodic', intervalSec: 0.32, pct: 95, flat: 70, canCrit: false, canHeavy: false })
  }

  // Integra TODOS os 149 efeitos de Núcleos catalogados (sem dupla contagem!)
  const coreStatBonuses: Partial<BuildStats> = {}
  let genericCoreDpsMult = 1.0

  if (input.skillCores) {
    // Filtra apenas núcleos que NÃO têm simulação dedicada no APL para somar no multiplicador genérico
    const nonDedicatedIds = [
      input.skillCores.weapon,
      input.skillCores.armor,
      input.skillCores.accessory,
    ].filter((id): id is string => Boolean(id && !DEDICATED_EVENT_CORE_IDS.has(id)))

    const evalRes = evaluateActiveSkillCoreEffects(
      nonDedicatedIds,
      new Set(weapons),
      isPvp ? 'pvp' : 'pve',
    )
    Object.assign(coreStatBonuses, evalRes.statDeltas)
    genericCoreDpsMult = evalRes.dpsMultiplier
    for (const s of evalRes.summaries) appliedNotes.push(s)
  }

  return {
    config: {
      archetypeKey: archKey,
      labelPt: input.labelPt || `Barra Custom (${compiledSkills.length - 1} skills · APL v3)`,
      buffMult: buffMult * genericCoreDpsMult,
      skills: compiledSkills,
      procs,
    },
    coreStatBonuses,
    genericCoreDpsMult,
    appliedNotes,
  }
}

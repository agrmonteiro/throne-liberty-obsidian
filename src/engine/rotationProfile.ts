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
import type { MeterSession } from './overlayMeter'
import type { BuildSkillCores, BuildStats } from './types'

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

const WEAPON_SKILL_PROFILES: Record<string, { label: string; skills: SimulatedSkillDef[] }> = {
  gauntlet_dagger: {
    label: 'Manoplas + Adagas (Burst Multi-Hit)',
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
  staff_wand: {
    label: 'Cajado + Varinha (Mágico / DoT)',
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
    label: 'Besta + Adagas (Ultra Multi-Hit)',
    skills: [
      { id: 'cb_barrage', name: 'Fogo Rápido / Rajada', skillBaseDamagePct: 780, skillBonusBaseDmg: 620, cooldown: 11, castTime: 1.1, hits: 8, offHandEligible: true, priority: 10 },
      { id: 'cb_deto', name: 'Marca de Detonação', skillBaseDamagePct: 640, skillBonusBaseDmg: 510, cooldown: 15, castTime: 0.5, hits: 4, offHandEligible: true, priority: 9 },
      { id: 'da_thunder', name: 'Bombardeio de Trovão', skillBaseDamagePct: 710, skillBonusBaseDmg: 560, cooldown: 12, castTime: 0.6, hits: 3, offHandEligible: true, priority: 8 },
      { id: 'cb_shot', name: 'Disparo Perfurante', skillBaseDamagePct: 480, skillBonusBaseDmg: 380, cooldown: 7, castTime: 0.6, hits: 4, offHandEligible: true, priority: 7 },
      { id: 'aa_cb', name: 'Ataque Básico (Besta)', skillBaseDamagePct: 115, skillBonusBaseDmg: 45, cooldown: 0, castTime: 0.65, hits: 2, offHandEligible: true, priority: 1 },
    ],
  },
  default: {
    label: 'Rotação Padrão Equilibrada (60s)',
    skills: [
      { id: 'sk_burst', name: 'Skill Principal (Burst)', skillBaseDamagePct: 820, skillBonusBaseDmg: 650, cooldown: 15, castTime: 1.0, hits: 2, offHandEligible: true, priority: 10 },
      { id: 'sk_heavy', name: 'Skill Secundária Alta', skillBaseDamagePct: 640, skillBonusBaseDmg: 510, cooldown: 11, castTime: 0.9, hits: 2, offHandEligible: true, priority: 8 },
      { id: 'sk_mid', name: 'Skill Rotacional', skillBaseDamagePct: 480, skillBonusBaseDmg: 390, cooldown: 8, castTime: 0.7, hits: 2, offHandEligible: true, priority: 6 },
      { id: 'sk_fast', name: 'Skill Rápida / Filler', skillBaseDamagePct: 350, skillBonusBaseDmg: 280, cooldown: 6, castTime: 0.6, hits: 2, offHandEligible: true, priority: 4 },
      { id: 'aa_gen', name: 'Ataque Básico', skillBaseDamagePct: 130, skillBonusBaseDmg: 55, cooldown: 0, castTime: 0.85, hits: 1, offHandEligible: true, priority: 1 },
    ],
  },
}

function pickSkillProfile(mainWeapon?: string, offWeapon?: string): { label: string; skills: SimulatedSkillDef[] } {
  const pair = new Set([mainWeapon, offWeapon].filter(Boolean))
  if (pair.has('Gauntlet') && pair.has('Dagger')) return WEAPON_SKILL_PROFILES.gauntlet_dagger
  if (pair.has('Gauntlet')) return WEAPON_SKILL_PROFILES.gauntlet_dagger
  if (pair.has('Crossbow')) return WEAPON_SKILL_PROFILES.crossbow_dagger
  if (pair.has('Staff') || pair.has('Wand') || pair.has('Orb')) return WEAPON_SKILL_PROFILES.staff_wand
  return WEAPON_SKILL_PROFILES.default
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
  const topSkills = (session.skills ?? []).slice(0, 6).map((s) => ({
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
}

export function simulateTimeline60s(stats: BuildStats, options: TimelineSimOptions = {}): TimelineSimulationResult {
  const durationSec = options.durationSec ?? 60
  const profile = pickSkillProfile(options.weaponMainCategory, options.weaponOffCategory)
  const sortedSkills = [...profile.skills].sort((a, b) => b.priority - a.priority)

  // Buffs passivos / condicionais de Núcleos & Maestria Geral ativos na timeline
  const unified = new Set(options.unifiedMasteryNodes ?? [])
  const cores = options.skillCores ?? {}
  const activeProcs: SimulatedProcSummary[] = []

  // Estado de combate efetivo na timeline:
  // Remove multiplicadores artificiais legados (monsterDmgBoostPct=120 / dmgBuffPct=120 de 1 skill)
  // e aplica defesa padrão de alvo PvE/Dummy (2500) quando targetDefense=0 para refletir o DPS real do jogo.
  const simStats: BuildStats = {
    ...stats,
    targetDefense: stats.targetDefense > 0 ? stats.targetDefense : 2500,
    monsterDmgBoostPct: stats.monsterDmgBoostPct === 120 ? 0 : stats.monsterDmgBoostPct,
    dmgBuffPct: stats.dmgBuffPct === 120 ? 0 : stats.dmgBuffPct,
  }
  let bonusDmgBuffFromProcs = 0
  if (unified.has(30013)) {
    // WM_Common_BattleState ("Estado de Batalha"): amplificação de dano em combate sustentado
    bonusDmgBuffFromProcs += 5
  }
  if (cores.accessory) {
    // Núcleo de Acessório (ex.: Aumento de Laceração): dano condicional contra alvo com debuff/sangramento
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
    const skStats: BuildStats = {
      ...simStats,
      skillBaseDamagePct: sk.skillBaseDamagePct,
      skillBonusBaseDmg: sk.skillBonusBaseDmg,
      hitsPerCast: sk.hits,
      offHandChancePct: sk.offHandEligible ? (simStats.offHandChancePct ?? 0) : 0,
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
  const pull = options.overlayPull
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
  if (cores.armor) {
    // Núcleo de Armadura (ex.: Garras Sanguinárias): sangramento/proc periódico (~4s ICD)
    addProc('core_armor', 'Proc do Núcleo de Armadura', 'Núcleo', durationSec / 4, 140, 110)
  }

  const rawGrandTotal60s = totalSkillDmg + totalProcDmg
  const rawDps = rawGrandTotal60s / durationSec

  // Modo Híbrido ancorado no Pull Real:
  // Usa o pull real (ex.: 365.702 DPS e 43,7 hits/s no Boneco para Prática) como âncora real da rotação
  // e projeta o ganho/perda proporcional da build candidata (incluindo delta de Bonus Damage × hits/s reais!).
  let dps = rawDps
  let grandTotal60s = rawGrandTotal60s
  let displayHitsPerSec = simulatedHitsPerSec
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
    // Delta real de Bonus Damage multiplicado pelos hits/s REAIS do pull (incl. Heavy médio)
    const heavyChance = Math.max(0, (simStats.heavyAttackChance + (simStats.bossHeavyChance ?? 0)))
    const heavyP = heavyChance / (heavyChance + 1000)
    const heavyMult = 2.0 + (simStats.heavyAttackDmgComp ?? 0) / 100
    const avgHeavyFactor = 1 + heavyP * (heavyMult - 1)
    const refBonus = options.anchorRefBonusDmg ?? (simStats.bonusDmg ?? 0)
    const deltaBonusDps = ((simStats.bonusDmg ?? 0) - refBonus) * pull.hitsPerSec * avgHeavyFactor

    dps = Math.max(0, pull.observedDps * ratio + deltaBonusDps)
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

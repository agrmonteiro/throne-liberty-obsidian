import coresJson from '../data/skillCoresCatalog.json'
import { DEFAULT_STATS, type BuildStats, type ExtraSlotStatKey, type SlotExtraStat } from './types'
import type { StatDeltaMap } from './upgradeAnalysis'

export interface SkillCoreEntry {
  id: string
  slot: 'weapon' | 'gear' | 'armor' | 'accessory' | 'all'
  namePt: string
  nameEn: string
  weaponCategory?: string
  note?: string
  icon?: string
}

export const SKILL_CORES_CATALOG: SkillCoreEntry[] =
  (coresJson as { cores: SkillCoreEntry[] }).cores

export const SKILL_CORE_BY_ID: Map<string, SkillCoreEntry> = new Map(
  SKILL_CORES_CATALOG.map((c) => [c.id, c]),
)

export function searchSkillCores(
  query: string,
  target: 'weapon' | 'armor' | 'accessory',
  limit = 35,
): SkillCoreEntry[] {
  const q = query.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  const out: SkillCoreEntry[] = []
  for (const core of SKILL_CORES_CATALOG) {
    const matchesTarget =
      target === 'weapon'
        ? core.slot === 'weapon' || core.slot === 'all'
        : core.slot === 'gear' || core.slot === target || core.slot === 'all'
    if (!matchesTarget) continue
    if (q) {
      const hay = `${core.namePt} ${core.nameEn} ${core.weaponCategory ?? ''} ${core.note ?? ''}`
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
      if (!hay.includes(q)) continue
    }
    out.push(core)
    if (out.length >= limit) break
  }
  return out
}

export const VARIABLE_STAT_OPTIONS: Array<{ key: ExtraSlotStatKey; label: string; pct?: boolean; step: number }> = [
  { key: 'critHitChance',     label: 'Crit Hit',         step: 10 },
  { key: 'heavyAttackChance', label: 'Heavy Attack',     step: 10 },
  { key: 'cdrPct',            label: 'CDR %',            pct: true, step: 0.5 },
  { key: 'bonusDmg',          label: 'Dano Bônus',       step: 5 },
  { key: 'skillDmgBoost',     label: 'Skill Boost',      step: 10 },
  { key: 'attackSpeedPct',    label: 'Vel. Ataque %',    pct: true, step: 0.5 },
  { key: 'critDmgPct',        label: 'Dano Crítico %',   pct: true, step: 0.5 },
  { key: 'speciesDmgBoost',   label: 'Dano Espécie',     step: 10 },
  { key: 'bossCritChance',    label: 'Boss Crit',        step: 10 },
  { key: 'bossHeavyChance',   label: 'Boss Heavy',       step: 10 },
  { key: 'attrSTR',           label: 'Força (FOR)',      step: 1 },
  { key: 'attrDEX',           label: 'Destreza (DES)',   step: 1 },
  { key: 'attrWIS',           label: 'Sabedoria (SAB)',  step: 1 },
  { key: 'attrPER',           label: 'Percepção (PER)',  step: 1 },
  { key: 'attrCON',           label: 'Fortaleza (CON)',  step: 1 },
  { key: 'meleeHit',             label: 'Acerto (Hit)',          step: 10 },
  { key: 'rangedHit',            label: 'Acerto (Distância)',    step: 10 },
  { key: 'magicHit',             label: 'Acerto (Mágico)',       step: 10 },
  { key: 'staminaRegen',         label: 'Regen. de Vigor',       step: 1 },
  { key: 'buffDurationPct',      label: 'Duração de Buff',       pct: true, step: 0.5 },
  { key: 'debuffDurationPct',    label: 'Duração de Debuff',     pct: true, step: 0.5 },
  { key: 'attackRangePct',       label: 'Alcance de Ataque',     pct: true, step: 0.5 },
  { key: 'maxHealth',            label: 'Vida Máxima',           step: 100 },
  { key: 'manaMax',              label: 'Mana Máxima',           step: 100 },
  { key: 'manaRegen',            label: 'Regen. de Mana',        step: 10 },
  { key: 'manaCostEfficiency',   label: 'Eficiência de Mana',    pct: true, step: 0.5 },
  { key: 'healReceivedPct',      label: 'Cura Recebida',         pct: true, step: 0.5 },
  { key: 'damageReduction',      label: 'Redução de Dano',       step: 1 },
  { key: 'allEvasion',           label: 'Evasão (Todos)',        step: 10 },
  { key: 'allEndurance',         label: 'Resist. Crítica',       step: 10 },
  { key: 'heavyEvasion',         label: 'Evasão Pesada',         step: 10 },
  { key: 'meleeDef',             label: 'Defesa Corpo a Corpo',  step: 10 },
  { key: 'rangedDef',            label: 'Defesa à Distância',    step: 10 },
  { key: 'magicDef',             label: 'Defesa Mágica',         step: 10 },
  { key: 'frontEvasion',         label: 'Evasão Frontal',        step: 10 },
  { key: 'frontEndurance',       label: 'Resist. Crít. Frontal', step: 10 },
  { key: 'frontHeavyEvasion',    label: 'Evasão Pesada Frontal', step: 10 },
  { key: 'frontDamageReduction', label: 'Red. Dano Frontal',     step: 1 },
  { key: 'sideEvasion',          label: 'Evasão Lateral',        step: 10 },
  { key: 'sideEndurance',        label: 'Resist. Crít. Lateral', step: 10 },
  { key: 'sideHeavyEvasion',     label: 'Evasão Pesada Lateral', step: 10 },
  { key: 'sideDamageReduction',  label: 'Red. Dano Lateral',     step: 1 },
  { key: 'rearEvasion',          label: 'Evasão Traseira',       step: 10 },
  { key: 'rearEndurance',        label: 'Resist. Crít. Traseira',step: 10 },
  { key: 'rearHeavyEvasion',     label: 'Evasão Pesada Traseira',step: 10 },
  { key: 'rearDamageReduction',  label: 'Red. Dano Traseira',    step: 1 },
]

export function formatExtraSlotStat(stat: ExtraSlotStatKey, value: number): string {
  const opt = VARIABLE_STAT_OPTIONS.find((o) => o.key === stat)
  const label = opt?.label ?? String(stat)
  const sign = value > 0 ? '+' : ''
  const numStr = Number.isInteger(value) ? String(value) : value.toFixed(1).replace('.', ',')
  return `${sign}${numStr}${opt?.pct ? '%' : ''} ${label}`
}

export function extraStatsToDeltaMap(list?: SlotExtraStat[]): StatDeltaMap {
  const out: StatDeltaMap = {}
  if (!list) return out
  for (const entry of list) {
    if (!entry || !entry.stat || !Number.isFinite(entry.value) || entry.value === 0) continue
    if (!(entry.stat in DEFAULT_STATS)) continue
    const k = entry.stat as keyof BuildStats
    out[k] = Number(((out[k] ?? 0) + entry.value).toFixed(3))
  }
  return out
}

export function diffExtraStats(before?: SlotExtraStat[], after?: SlotExtraStat[]): StatDeltaMap {
  const b = extraStatsToDeltaMap(before)
  const a = extraStatsToDeltaMap(after)
  const keys = new Set<keyof BuildStats>([
    ...(Object.keys(b) as Array<keyof BuildStats>),
    ...(Object.keys(a) as Array<keyof BuildStats>),
  ])
  const out: StatDeltaMap = {}
  for (const k of keys) {
    const d = Number(((a[k] ?? 0) - (b[k] ?? 0)).toFixed(3))
    if (d !== 0) out[k] = d
  }
  return out
}

import rawRuneCatalog from '../data/runeCatalog.json'
import { EMPTY_BASE_DEFENSIVE, EMPTY_BASE_OFFENSIVE } from './characterLayers'
import type {
  CharacterBaseDefensive,
  CharacterBaseOffensive,
  RuneColor,
  RuneSocketEntry,
} from './types'

export interface OfficialRuneOption {
  symbol: string
  labelPt: string
  isPct: boolean
  appKey: string | null
  scope: 'melee' | 'ranged' | 'magic' | null
  baseVal: number
  perLevel: number
}

export interface OfficialSynergyStat {
  symbol: string
  labelPt: string
  isPct: boolean
  appKey: string | null
  scope: 'melee' | 'ranged' | 'magic' | null
  value: number
}

export interface OfficialRuneSynergy {
  grade: string
  colors: RuneColor[]
  stats: OfficialSynergyStat[]
}

interface RawRuneCatalog {
  optionsByCategory: Record<string, Record<RuneColor, OfficialRuneOption[]>>
  synergiesByCategory: Record<string, OfficialRuneSynergy[]>
}

const CATALOG = rawRuneCatalog as unknown as RawRuneCatalog

export const RUNE_SLOT_DEFS: Array<{ slotKey: string; labelPt: string; category: string; group: 'weapon' | 'armor' | 'accessory' }> = [
  { slotKey: 'weaponMain', labelPt: 'Arma Principal',  category: 'Weapon',   group: 'weapon' },
  { slotKey: 'weaponOff',  labelPt: 'Arma Secundária', category: 'Weapon',   group: 'weapon' },
  { slotKey: 'head',       labelPt: 'Elmo',            category: 'Head',     group: 'armor' },
  { slotKey: 'cloak',      labelPt: 'Capa',            category: 'Cloak',    group: 'armor' },
  { slotKey: 'chest',      labelPt: 'Peitoral',        category: 'Chest',    group: 'armor' },
  { slotKey: 'hands',      labelPt: 'Luvas',           category: 'Hands',    group: 'armor' },
  { slotKey: 'legs',       labelPt: 'Calças',          category: 'Legs',     group: 'armor' },
  { slotKey: 'feet',       labelPt: 'Botas',           category: 'Feet',     group: 'armor' },
  { slotKey: 'necklace',   labelPt: 'Colar',           category: 'Necklace', group: 'accessory' },
  { slotKey: 'bracelet',   labelPt: 'Bracelete',       category: 'Bracelet', group: 'accessory' },
  { slotKey: 'ring1',      labelPt: 'Anel 1',          category: 'Ring',     group: 'accessory' },
  { slotKey: 'ring2',      labelPt: 'Anel 2',          category: 'Ring',     group: 'accessory' },
  { slotKey: 'earring',    labelPt: 'Brinco',          category: 'Earring',  group: 'accessory' },
  { slotKey: 'belt',       labelPt: 'Cinto',           category: 'Belt',     group: 'accessory' },
]

export const RUNE_COLOR_META: Record<RuneColor, { labelPt: string; color: string; bg: string }> = {
  Attack:  { labelPt: 'Ataque (Vermelha)',  color: '#f87171', bg: 'rgba(248,113,113,0.14)' },
  Defense: { labelPt: 'Defesa (Azul)',      color: '#60a5fa', bg: 'rgba(96,165,250,0.14)' },
  Assist:  { labelPt: 'Suporte (Amarela)',  color: '#fbbf24', bg: 'rgba(251,191,36,0.14)' },
}

export function getRuneOptions(category: string, color: RuneColor): OfficialRuneOption[] {
  return CATALOG.optionsByCategory[category]?.[color] ?? []
}

export function calcRuneValue(opt: OfficialRuneOption, level: number): number {
  const lvl = Math.max(1, Math.min(120, Math.floor(level || 1)))
  return Number((opt.baseVal + opt.perLevel * (lvl - 1)).toFixed(2))
}

/**
 * Resolve a Sinergia oficial ativa para um slot dadas as 3 cores equipadas (independente de ordem).
 */
export function resolveSlotSynergy(category: string, sockets: RuneSocketEntry[]): OfficialRuneSynergy | null {
  if (sockets.length < 3) return null
  const syns = CATALOG.synergiesByCategory[category] ?? []
  const want = sockets.slice(0, 3).map((s) => s.color).sort().join('+')
  for (const syn of syns) {
    if (syn.colors.length === 3 && syn.colors.slice().sort().join('+') === want) {
      return syn
    }
  }
  return null
}

function applyAppKey(
  appKey: string | null,
  scope: 'melee' | 'ranged' | 'magic' | null,
  val: number,
  attackType: 'melee' | 'ranged' | 'magic',
  attrs: Record<'STR' | 'DEX' | 'WIS' | 'PER' | 'CON', number>,
  off: CharacterBaseOffensive,
  def: CharacterBaseDefensive,
) {
  if (!appKey || !Number.isFinite(val) || val === 0) return
  if (scope && scope !== attackType) return
  if (appKey === 'attrSTR') attrs.STR += val
  else if (appKey === 'attrDEX') attrs.DEX += val
  else if (appKey === 'attrWIS') attrs.WIS += val
  else if (appKey === 'attrPER') attrs.PER += val
  else if (appKey === 'attrCON') attrs.CON += val
  else if (appKey === 'baseDmgBoth') {
    off.minWeaponDmg = Number((off.minWeaponDmg + val).toFixed(2))
    off.maxWeaponDmg = Number((off.maxWeaponDmg + val).toFixed(2))
  } else if (appKey === 'allEvasion') {
    def.meleeEvasion += val
    def.rangedEvasion += val
    def.magicEvasion += val
  } else if (appKey === 'allEndurance') {
    def.meleeEndurance += val
    def.rangedEndurance += val
    def.magicEndurance += val
  } else if (appKey in off) {
    const k = appKey as keyof CharacterBaseOffensive
    off[k] = Number((off[k] + val).toFixed(2))
  } else if (appKey in def) {
    const k = appKey as keyof CharacterBaseDefensive
    def[k] = Number((def[k] + val).toFixed(2))
  }
}

export function aggregateRuneSlots(
  slots: Record<string, RuneSocketEntry[]>,
  attackType: 'melee' | 'ranged' | 'magic' = 'melee',
): {
  totalRunes: number
  activeSynergies: number
  attrs: Record<'STR' | 'DEX' | 'WIS' | 'PER' | 'CON', number>
  offensive: CharacterBaseOffensive
  defensive: CharacterBaseDefensive
} {
  const attrs: Record<'STR' | 'DEX' | 'WIS' | 'PER' | 'CON', number> = { STR: 0, DEX: 0, WIS: 0, PER: 0, CON: 0 }
  const offensive: CharacterBaseOffensive = { ...EMPTY_BASE_OFFENSIVE }
  const defensive: CharacterBaseDefensive = { ...EMPTY_BASE_DEFENSIVE }
  let totalRunes = 0
  let activeSynergies = 0

  for (const def of RUNE_SLOT_DEFS) {
    const list = slots[def.slotKey] ?? []
    for (const sock of list) {
      if (!sock.statSymbol) continue
      const opt = getRuneOptions(def.category, sock.color).find((o) => o.symbol === sock.statSymbol)
      if (!opt) continue
      totalRunes += 1
      const val = calcRuneValue(opt, sock.level)
      applyAppKey(opt.appKey, opt.scope, val, attackType, attrs, offensive, defensive)
    }
    const syn = resolveSlotSynergy(def.category, list.filter((s) => Boolean(s.statSymbol)))
    if (syn) {
      activeSynergies += 1
      for (const st of syn.stats) {
        applyAppKey(st.appKey, st.scope, st.value, attackType, attrs, offensive, defensive)
      }
    }
  }

  return { totalRunes, activeSynergies, attrs, offensive, defensive }
}

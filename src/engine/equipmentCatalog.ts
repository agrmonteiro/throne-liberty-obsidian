import catalogJson from '../data/equipmentCatalog.json'
import traitsJson from '../data/equipmentTraits.json'
import setsJson from '../data/equipmentSets.json'
import type { BuildStats } from './types'
import type { StatDeltaMap } from './upgradeAnalysis'

export type EquipmentSlot =
  | 'weapon'
  | 'head'
  | 'chest'
  | 'hands'
  | 'legs'
  | 'feet'
  | 'cloak'
  | 'necklace'
  | 'bracelet'
  | 'ring'
  | 'belt'
  | 'earring'
  | 'brooch'

export interface RandomStatOption {
  stat: import('./types').ExtraSlotStatKey
  labelPt: string
  value: number
  unit: string
  scope?: 'melee' | 'ranged' | 'magic'
}

export interface TraitOption {
  id: string
  labelPt: string
  value: number
  unit: string
  stat?: import('./types').ExtraSlotStatKey
}

export interface ItemTraitGroup {
  normal: TraitOption[]
  unique?: TraitOption[]
}

export interface DefenseStats {
  meleeEvasion: number
  rangedEvasion: number
  magicEvasion: number
  allEvasion: number
  meleeEndurance: number
  rangedEndurance: number
  magicEndurance: number
  allEndurance: number
  heavyEvasion: number
  damageReduction: number
  skillDamageResist: number
  maxHealth: number
  meleeDef: number
  rangedDef: number
  magicDef: number
}

export interface CatalogEquipmentItem {
  uid: number
  symbol: string
  namePt: string
  nameEn: string
  slot: EquipmentSlot
  category: string
  grade: string
  enchantMax: number
  itemLevel?: number
  setId?: string
  setNamePt?: string
  icon?: string
  stats: Partial<Record<keyof BuildStats, number>>
  defenseStats?: Partial<DefenseStats>
  statScopes?: Partial<Record<keyof BuildStats, 'melee' | 'ranged' | 'magic'>>
  attributes: Record<string, number>
  randomStatSlots?: number
  randomStatOptions?: RandomStatOption[]
  traitGroupId?: string
}

export interface EquipmentSetEffect {
  stat: keyof BuildStats | keyof DefenseStats | 'blockOffhandPct'
  value: number
  scope?: 'melee' | 'ranged' | 'magic'
  perAttr?: 'STR' | 'DEX' | 'WIS' | 'PER' | 'CON'
  perStep?: number
  maxAttr?: number
}

export interface EquipmentSetBonus {
  count: number
  descriptionPt: string
  effects: EquipmentSetEffect[]
}

export interface EquipmentSetDef {
  id: string
  namePt: string
  nameEn: string
  bonuses: EquipmentSetBonus[]
}

const TRAIT_GROUPS = (traitsJson as unknown as { groups: Record<string, ItemTraitGroup> }).groups
export const EQUIPMENT_SETS: Record<string, EquipmentSetDef> =
  (setsJson as unknown as { sets: Record<string, EquipmentSetDef> }).sets

export function getItemTraitGroup(item?: CatalogEquipmentItem | null): ItemTraitGroup | null {
  if (!item?.traitGroupId) return null
  return TRAIT_GROUPS[item.traitGroupId] ?? null
}

export function getEquipmentSet(setId?: string | null): EquipmentSetDef | null {
  if (!setId) return null
  return EQUIPMENT_SETS[setId] ?? null
}

export type GearSlotKey =
  | 'weaponMain'
  | 'weaponOff'
  | 'head'
  | 'cloak'
  | 'chest'
  | 'hands'
  | 'legs'
  | 'feet'
  | 'necklace'
  | 'bracelet'
  | 'ring1'
  | 'ring2'
  | 'earring'
  | 'belt'
  | 'brooch'

export const GEAR_SLOT_DEFS: Array<{ key: GearSlotKey; label: string; slot: EquipmentSlot }> = [
  { key: 'weaponMain', label: 'Arma Principal',  slot: 'weapon'   },
  { key: 'weaponOff',  label: 'Arma Secundária', slot: 'weapon'   },
  { key: 'head',       label: 'Elmo',            slot: 'head'     },
  { key: 'cloak',      label: 'Capa',            slot: 'cloak'    },
  { key: 'chest',      label: 'Peitoral',        slot: 'chest'    },
  { key: 'hands',      label: 'Luvas',           slot: 'hands'    },
  { key: 'legs',       label: 'Calças',          slot: 'legs'     },
  { key: 'feet',       label: 'Botas',           slot: 'feet'     },
  { key: 'necklace',   label: 'Colar',           slot: 'necklace' },
  { key: 'bracelet',   label: 'Bracelete',       slot: 'bracelet' },
  { key: 'ring1',      label: 'Anel 1',          slot: 'ring'     },
  { key: 'ring2',      label: 'Anel 2',          slot: 'ring'     },
  { key: 'earring',    label: 'Brinco',          slot: 'earring'  },
  { key: 'belt',       label: 'Cinto',           slot: 'belt'     },
  { key: 'brooch',     label: 'Broche',          slot: 'brooch'   },
]

export function equipmentIconUrl(item: CatalogEquipmentItem | null | undefined): string | null {
  return item?.icon ? `./equip-icons/${item.icon}` : null
}

export function gradeBorderColor(grade?: string): string {
  if (grade === 'Heroico') return '#f0965a'
  if (grade === 'Épico II') return '#c084fc'
  if (grade === 'Épico') return '#9b59ff'
  if (grade === 'Raro') return '#3b82f6'
  return '#4b5563'
}

export const SLOT_LABELS_PT: Record<EquipmentSlot, string> = {
  weapon:   'Arma',
  head:     'Elmo',
  chest:    'Peitoral',
  hands:    'Luvas',
  legs:     'Calças',
  feet:     'Botas',
  cloak:    'Capa',
  necklace: 'Colar',
  bracelet: 'Bracelete',
  ring:     'Anel',
  belt:     'Cinto',
  earring:  'Brinco',
  brooch:   'Broche',
}

const GRADE_PRIORITY: Record<string, number> = {
  Heroico: 4,
  'Épico II': 3,
  'Épico': 2,
  Raro: 1,
}

export const STAT_LABELS_PT: Partial<Record<keyof BuildStats, { label: string; pct?: boolean }>> = {
  minWeaponDmg:       { label: 'Arma Mín' },
  maxWeaponDmg:       { label: 'Arma Máx' },
  critHitChance:      { label: 'Crit' },
  bossCritChance:     { label: 'Boss Crit' },
  heavyAttackChance:  { label: 'Heavy' },
  bossHeavyChance:    { label: 'Boss Heavy' },
  critDmgPct:         { label: 'Dano Crit', pct: true },
  heavyAttackDmgComp: { label: 'Dano Heavy', pct: true },
  skillDmgBoost:      { label: 'Skill Boost' },
  speciesDmgBoost:    { label: 'Dano Espécie' },
  bonusDmg:           { label: 'Dano Bônus' },
  cdrPct:             { label: 'CDR', pct: true },
  attackSpeedPct:     { label: 'Vel. Atk', pct: true },
}

export const WEAPON_CATEGORY_LABELS_PT: Record<string, string> = {
  Gauntlet: 'Manopla',
  Dagger:   'Adaga',
  Sword:    'Espada/Escudo',
  Sword2h:  'Espadão',
  Bow:      'Arco',
  Crossbow: 'Besta',
  Staff:    'Cajado',
  Wand:     'Varinha',
  Spear:    'Lança',
  Orb:      'Orbe',
}

export const WEAPON_CATEGORY_LABELS_EN: Record<string, string> = {
  Gauntlet: 'Gauntlets',
  Dagger:   'Daggers',
  Sword:    'Sword & Shield',
  Sword2h:  'Greatsword',
  Bow:      'Longbow',
  Crossbow: 'Crossbow',
  Staff:    'Staff',
  Wand:     'Wand',
  Spear:    'Spear',
  Orb:      'Orb',
}

export const SLOT_LABELS_EN: Record<EquipmentSlot, string> = {
  weaponMain: 'Main Weapon',
  weaponOff:  'Off-Hand Weapon',
  head:       'Head',
  cloak:      'Cloak',
  chest:      'Chest',
  hands:      'Hands',
  legs:       'Legs',
  feet:       'Feet',
  necklace:   'Necklace',
  bracelet:   'Bracelet',
  ring1:      'Ring 1',
  ring2:      'Ring 2',
  belt:       'Belt',
  earring:    'Earring',
  brooch:     'Brooch',
}

export function getItemDisplayName(item: { namePt: string; nameEn?: string } | undefined | null, isEn: boolean): string {
  if (!item) return ''
  return isEn ? (item.nameEn || item.namePt) : item.namePt
}

export function getWeaponCategoryLabel(category: string, isEn: boolean): string {
  return isEn
    ? (WEAPON_CATEGORY_LABELS_EN[category] ?? category)
    : (WEAPON_CATEGORY_LABELS_PT[category] ?? category)
}

export function getSlotLabel(slot: EquipmentSlot, isEn: boolean): string {
  return isEn ? (SLOT_LABELS_EN[slot] ?? slot) : (SLOT_LABELS_PT[slot] ?? slot)
}

export const EQUIPMENT_CATALOG: CatalogEquipmentItem[] =
  (catalogJson as { items: CatalogEquipmentItem[] }).items
    .slice()
    .sort((a, b) => {
      const gp = (GRADE_PRIORITY[b.grade] ?? 0) - (GRADE_PRIORITY[a.grade] ?? 0)
      if (gp !== 0) return gp
      const lp = (b.itemLevel ?? 0) - (a.itemLevel ?? 0)
      if (lp !== 0) return lp
      const sp = Object.keys(b.stats).length - Object.keys(a.stats).length
      if (sp !== 0) return sp
      return a.namePt.localeCompare(b.namePt, 'pt-BR')
    })

export const EQUIPMENT_BY_UID: Map<number, CatalogEquipmentItem> = new Map(
  EQUIPMENT_CATALOG.map((item) => [item.uid, item]),
)

export interface SearchEquipmentOptions {
  grade?: string
  category?: string
}

export function searchEquipment(
  query: string,
  slot: EquipmentSlot | '' = '',
  limit = 40,
  options?: SearchEquipmentOptions,
): CatalogEquipmentItem[] {
  const q = query.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  const gradeFilter = options?.grade || ''
  const categoryFilter = options?.category || ''
  const results: CatalogEquipmentItem[] = []
  for (const item of EQUIPMENT_CATALOG) {
    if (slot && item.slot !== slot) continue
    if (gradeFilter && item.grade !== gradeFilter) continue
    if (categoryFilter && item.category !== categoryFilter) continue
    if (q) {
      const catPt = WEAPON_CATEGORY_LABELS_PT[item.category] ?? ''
      const hay = `${item.namePt} ${item.nameEn} ${item.setNamePt ?? ''} ${item.category} ${catPt} ${item.grade} ${item.uid}`
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
      if (!hay.includes(q)) continue
    }
    results.push(item)
    if (results.length >= limit) break
  }
  return results
}

/** Calcula os deltas (Peça Nova - Peça Atual) prontos para o Simulador de Upgrades. */
export function computeItemSwapDeltas(
  currentItem: CatalogEquipmentItem | null,
  newItem: CatalogEquipmentItem | null,
): StatDeltaMap {
  const deltas: StatDeltaMap = {}
  const keys = new Set<keyof BuildStats>([
    ...((currentItem ? Object.keys(currentItem.stats) : []) as Array<keyof BuildStats>),
    ...((newItem ? Object.keys(newItem.stats) : []) as Array<keyof BuildStats>),
  ])
  for (const key of keys) {
    const before = currentItem?.stats[key] ?? 0
    const after = newItem?.stats[key] ?? 0
    const diff = Number((after - before).toFixed(3))
    if (diff !== 0) deltas[key] = diff
  }
  return deltas
}

export function formatStatDeltaLabel(key: keyof BuildStats, value: number): string {
  const meta = STAT_LABELS_PT[key]
  const label = meta?.label ?? String(key)
  const sign = value > 0 ? '+' : ''
  const numStr = Number.isInteger(value) ? String(value) : value.toFixed(1).replace('.', ',')
  return `${sign}${numStr}${meta?.pct ? '%' : ''} ${label}`
}

export function formatItemSummary(item: CatalogEquipmentItem): string {
  const parts: string[] = []
  if (item.stats.minWeaponDmg || item.stats.maxWeaponDmg) {
    parts.push(`Arma ${item.stats.minWeaponDmg ?? 0}–${item.stats.maxWeaponDmg ?? 0}`)
  }
  for (const [k, v] of Object.entries(item.attributes)) {
    parts.push(`+${v} ${k}`)
  }
  for (const [k, v] of Object.entries(item.stats)) {
    if (k === 'minWeaponDmg' || k === 'maxWeaponDmg' || typeof v !== 'number') continue
    parts.push(formatStatDeltaLabel(k as keyof BuildStats, v))
  }
  return parts.join(' · ') || 'Sem stats ofensivos base'
}

export interface ActiveSetSummary {
  setId: string
  setNamePt: string
  count: number
}

/** Conta quantas peças equipadas pertencem a cada conjunto (TLItemSet). */
export function getActiveSetBonuses(equippedSlots?: Record<string, number>): ActiveSetSummary[] {
  if (!equippedSlots) return []
  const map = new Map<string, ActiveSetSummary>()
  for (const uid of Object.values(equippedSlots)) {
    const item = EQUIPMENT_BY_UID.get(uid)
    if (!item?.setId || !item.setNamePt) continue
    const cur = map.get(item.setId)
    if (cur) cur.count += 1
    else map.set(item.setId, { setId: item.setId, setNamePt: item.setNamePt, count: 1 })
  }
  return Array.from(map.values()).sort((a, b) => b.count - a.count || a.setNamePt.localeCompare(b.setNamePt, 'pt-BR'))
}

/** Converte uma lista de UIDs observados nos pacotes no mapa de slots equipados da Build. */
export function mapUidsToEquippedSlots(uids: number[]): Record<string, number> {
  const slots: Record<string, number> = {}
  for (const uid of uids) {
    const item = EQUIPMENT_BY_UID.get(uid)
    if (!item) continue
    if (item.slot === 'weapon') {
      if (!slots.weaponMain) slots.weaponMain = uid
      else if (!slots.weaponOff && slots.weaponMain !== uid) slots.weaponOff = uid
    } else if (item.slot === 'ring') {
      if (!slots.ring1) slots.ring1 = uid
      else if (!slots.ring2 && slots.ring1 !== uid) slots.ring2 = uid
    } else {
      slots[item.slot] = uid
    }
  }
  return slots
}

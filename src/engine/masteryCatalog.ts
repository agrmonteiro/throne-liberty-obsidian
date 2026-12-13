import rawCatalog from '../data/masteryCatalog.json'
import type { CharacterBaseDefensive, CharacterBaseOffensive } from './types'
import { EMPTY_BASE_DEFENSIVE, EMPTY_BASE_OFFENSIVE } from './characterLayers'

export interface MasteryStatEntry {
  symbol: string
  labelPt: string
  value: number
  isPct: boolean
}

export interface OfficialMasteryNode {
  nodeNumber: number
  id: string
  namePt: string
  nameEn: string
  category: string
  ring: 1 | 2 | 3 | 4
  slotIndex: number
  maxLevel: number
  weaponActivatedOnly: boolean
  levels: Record<string, MasteryStatEntry[]>
}

export interface OfficialMasterySynergy {
  nodeNumber: number
  id: string
  category: string
  ring: number
  passiveSkillId: string
  namePt: string
  nameEn: string
}

export interface OfficialMasteryWeapon {
  key: string
  namePt: string
  nameEn: string
  nodes: OfficialMasteryNode[]
  synergies: OfficialMasterySynergy[]
}

export interface OfficialUnifiedMastery {
  nodeNumber: number
  id: string
  grade: string
  requiredLevel: number
  passiveSkillId: string
  namePt: string
}

interface RawMasteryCatalog {
  build: number
  weapons: Record<string, OfficialMasteryWeapon>
  unified: OfficialUnifiedMastery[]
}

const CATALOG = rawCatalog as unknown as RawMasteryCatalog

export const MASTERY_WEAPONS_MAP: Record<string, OfficialMasteryWeapon> = CATALOG.weapons
export const MASTERY_WEAPONS_LIST: OfficialMasteryWeapon[] = Object.values(CATALOG.weapons)
export const MASTERY_UNIFIED_LIST: OfficialUnifiedMastery[] = CATALOG.unified

export function resolveMasteryWeapon(keyOrName: string): OfficialMasteryWeapon | null {
  if (!keyOrName) return null
  if (MASTERY_WEAPONS_MAP[keyOrName]) return MASTERY_WEAPONS_MAP[keyOrName]
  const low = keyOrName.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
  for (const w of MASTERY_WEAPONS_LIST) {
    const pt = w.namePt.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    const en = w.nameEn.toLowerCase()
    const k = w.key.toLowerCase()
    if (low === pt || low === en || low === k || pt.startsWith(low) || low.startsWith(pt.slice(0, 4))) {
      return w
    }
  }
  return null
}

/**
 * Ângulos oficiais (em graus, 0° = Leste, 90° = Sul, 180° = Oeste, 270° = Norte)
 * para os 12 slots de cada anel (1..3) e os 4 cantos Heroicos (anel 4).
 */
const RING_SLOT_ANGLES: Record<number, number> = {
  12: 270, // N (losango TacticAttack)
  1: 300,
  2: 330,
  3: 0,    // E (losango AttackUtil)
  4: 30,
  5: 60,
  6: 90,   // S (losango UtilDefense)
  7: 120,
  8: 150,
  9: 180,  // W (losango DefenseTactic)
  10: 210,
  11: 240,
}

const HERO_SLOT_ANGLES: Record<number, number> = {
  1: 315, // NE (Attack)
  2: 45,  // SE (Util)
  3: 135, // SW (Defense)
  4: 225, // NW (Tactic)
}

export function getMasteryNodePolarPos(
  ring: number,
  slotIndex: number,
  cx: number,
  cy: number,
  unitRadius: number,
): { x: number; y: number; isDiamond: boolean } {
  if (ring === 4) {
    const deg = HERO_SLOT_ANGLES[slotIndex] ?? 315
    const rad = (deg * Math.PI) / 180
    const r = unitRadius * 1.389
    return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad), isDiamond: false }
  }
  const deg = RING_SLOT_ANGLES[slotIndex] ?? 270
  const rad = (deg * Math.PI) / 180
  const isDiamond = slotIndex % 3 === 0
  const baseR = ring === 1 ? 0.410 : ring === 2 ? 0.705 : 1.0
  const r = unitRadius * baseR
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad), isDiamond }
}

export function masteryCategoryColor(category: string): string {
  if (category === 'kAttack') return '#ef4444'
  if (category === 'kUtil') return '#f59e0b'
  if (category === 'kDefense') return '#38bdf8'
  if (category === 'kTactic') return '#c084fc'
  return '#94a3b8'
}

export interface ComputedWeaponMasteryStats {
  totalPoints: number
  appliedEffects: Record<string, number>
  alwaysActiveCount: number
  weaponOnlyCount: number
  attrs: Record<'STR' | 'DEX' | 'WIS' | 'PER' | 'CON', number>
  offensive: CharacterBaseOffensive
  defensive: CharacterBaseDefensive
}

/**
 * Calcula 100% dos status oficiais da árvore de Maestria de uma arma a partir dos níveis (0..10)
 * usando diretamente TLWeaponSpecializationStat (zero hardcode).
 */
export function computeMasteryStatsFromTree(
  weapon: OfficialMasteryWeapon,
  nodeLevels: Record<number, number>,
  includeWeaponOnly = true,
): ComputedWeaponMasteryStats {
  const appliedEffects: Record<string, number> = {}
  const attrs: Record<'STR' | 'DEX' | 'WIS' | 'PER' | 'CON', number> = { STR: 0, DEX: 0, WIS: 0, PER: 0, CON: 0 }
  const offensive: CharacterBaseOffensive = { ...EMPTY_BASE_OFFENSIVE }
  const defensive: CharacterBaseDefensive = { ...EMPTY_BASE_DEFENSIVE }

  let totalPoints = 0
  let alwaysActiveCount = 0
  let weaponOnlyCount = 0

  for (const node of weapon.nodes) {
    const lvl = Math.max(0, Math.min(node.maxLevel, Math.floor(nodeLevels[node.nodeNumber] ?? 0)))
    if (lvl <= 0) continue
    totalPoints += lvl
    if (node.weaponActivatedOnly) {
      weaponOnlyCount += 1
      if (!includeWeaponOnly) continue
    } else {
      alwaysActiveCount += 1
    }

    const entries = node.levels[String(lvl)] ?? []
    for (const e of entries) {
      appliedEffects[e.labelPt] = Number(((appliedEffects[e.labelPt] ?? 0) + e.value).toFixed(3))
      applyOfficialSymbol(e.symbol, e.value, attrs, offensive, defensive)
    }
  }

  return {
    totalPoints,
    appliedEffects,
    alwaysActiveCount,
    weaponOnlyCount,
    attrs,
    offensive,
    defensive,
  }
}

function applyOfficialSymbol(
  sym: string,
  val: number,
  attrs: Record<'STR' | 'DEX' | 'WIS' | 'PER' | 'CON', number>,
  off: CharacterBaseOffensive,
  def: CharacterBaseDefensive,
) {
  if (!Number.isFinite(val) || val === 0) return
  switch (sym) {
    case 'kSTR': attrs.STR += val; break
    case 'kDEX': attrs.DEX += val; break
    case 'kINT': attrs.WIS += val; break
    case 'kPER': attrs.PER += val; break
    case 'kCON': attrs.CON += val; break
    case 'kBonusAttackPowerMainHand':
    case 'kBonusAttackPower':
      off.minWeaponDmg = Number((off.minWeaponDmg + val).toFixed(2))
      off.maxWeaponDmg = Number((off.maxWeaponDmg + val).toFixed(2))
      break
    case 'kAttackPowerMainHand':
    case 'kMaxDamage':
      off.maxWeaponDmg = Number((off.maxWeaponDmg + val).toFixed(2))
      break
    case 'kMeleeCriticalAttack':
    case 'kRangeCriticalAttack':
    case 'kMagicCriticalAttack':
    case 'kAllCriticalAttack':
      off.critHitChance = Number((off.critHitChance + val).toFixed(2))
      break
    case 'kBossMeleeCriticalAttack':
    case 'kBossRangeCriticalAttack':
    case 'kBossMagicCriticalAttack':
    case 'kBossAllCriticalAttack':
      off.bossCritChance = Number((off.bossCritChance + val).toFixed(2))
      break
    case 'kCriticalDamageDealtModifier':
      off.critDmgPct = Number((off.critDmgPct + val).toFixed(2))
      break
    case 'kMeleeDoubleAttack':
    case 'kRangeDoubleAttack':
    case 'kMagicDoubleAttack':
    case 'kAllDoubleAttack':
      off.heavyAttackChance = Number((off.heavyAttackChance + val).toFixed(2))
      break
    case 'kBossMeleeDoubleAttack':
    case 'kBossRangeDoubleAttack':
    case 'kBossMagicDoubleAttack':
    case 'kBossAllDoubleAttack':
      off.bossHeavyChance = Number((off.bossHeavyChance + val).toFixed(2))
      break
    case 'kDoubleDamageDealtModifier':
      off.heavyAttackDmgComp = Number((off.heavyAttackDmgComp + val).toFixed(2))
      break
    case 'kSkillPowerAmplification':
      off.skillDmgBoost = Number((off.skillDmgBoost + val).toFixed(2))
      break
    case 'kDamageReductionPenetration':
      off.bonusDmg = Number((off.bonusDmg + val).toFixed(2))
      break
    case 'kAllSpeciesDamageAmplification':
      off.speciesDmgBoost = Number((off.speciesDmgBoost + val).toFixed(2))
      break
    case 'kAttackSpeedModifier':
      off.attackSpeedPct = Number((off.attackSpeedPct + val).toFixed(2))
      break
    case 'kSkillCooldownModifier':
      off.cdrPct = Number((off.cdrPct + val).toFixed(2))
      break
    case 'kHpMax':
      def.maxHealth = Number((def.maxHealth + val).toFixed(1))
      break
    case 'kDamageReduction':
      def.damageReduction = Number((def.damageReduction + val).toFixed(2))
      break
    case 'kSkillPowerResistance':
      def.skillDamageResist = Number((def.skillDamageResist + val).toFixed(2))
      break
    case 'kMeleeEvasion': def.meleeEvasion += val; break
    case 'kRangeEvasion': def.rangedEvasion += val; break
    case 'kMagicEvasion': def.magicEvasion += val; break
    case 'kMeleeCriticalDefense': def.meleeEndurance += val; break
    case 'kRangeCriticalDefense': def.rangedEndurance += val; break
    case 'kMagicCriticalDefense': def.magicEndurance += val; break
    case 'kMeleeDoubleDefense':
    case 'kRangeDoubleDefense':
    case 'kMagicDoubleDefense':
      def.heavyEvasion += val
      break
  }
}

/**
 * Leitor visual por setorização ancorada nos 12 losangos (independente de resolução/janela):
 * 1. Detecta a divisória vertical do painel esquerdo para isolar o setor da árvore circular.
 * 2. Busca o raio conjunto dos 12 losangos cardeais (N/E/S/W × 3 anéis).
 * 3. Deriva os 24 nós circulares a múltiplos exatos de 30° e os 4 cantos Heroicos.
 * 4. Classifica cada nó combinando brilho do ícone + presença do badge numérico logo abaixo.
 */
export async function detectActiveNodesFromTreeScreenshot(
  imageBlob: Blob,
  weapon: OfficialMasteryWeapon,
): Promise<Record<number, number>> {
  const bitmap = await createImageBitmap(imageBlob)
  const w = bitmap.width
  const h = bitmap.height
  if (w / Math.max(1, h) < 1.1) {
    bitmap.close()
    return {}
  }

  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(bitmap, 0, 0)
  bitmap.close()

  const full = ctx.getImageData(0, 0, w, h).data
  const lumAt = (x: number, y: number): number => {
    const ix = Math.max(0, Math.min(w - 1, Math.round(x)))
    const iy = Math.max(0, Math.min(h - 1, Math.round(y)))
    const idx = (iy * w + ix) * 4
    return (full[idx] + full[idx + 1] + full[idx + 2]) / 3
  }

  // 1. Setorização: encontra a borda direita do painel esquerdo (entre 18% e 36% de w)
  let panelX = Math.round(w * 0.285)
  let bestColScore = -1
  for (let x = Math.round(w * 0.18); x <= Math.round(w * 0.36); x++) {
    let sum = 0
    for (let y = Math.round(h * 0.15); y <= Math.round(h * 0.85); y += 4) {
      sum += lumAt(x, y)
    }
    if (sum > bestColScore) {
      bestColScore = sum
      panelX = x
    }
  }

  const rightW = w - panelX
  const cx = panelX + rightW * 0.468
  const cy = h * 0.495

  // 2. Busca conjunta do raio r3 usando os 12 losangos (3 anéis × 4 direções cardeais)
  const ringEnergy = (rad: number): number => {
    let total = 0
    for (const deg of [0, 90, 180, 270]) {
      const ax = cx + rad * Math.cos((deg * Math.PI) / 180)
      const ay = cy + rad * Math.sin((deg * Math.PI) / 180)
      let minL = 255
      let maxL = 0
      let sumL = 0
      for (const dy of [-3, 0, 3]) {
        for (const dx of [-3, 0, 3]) {
          const l = lumAt(ax + dx, ay + dy)
          if (l < minL) minL = l
          if (l > maxL) maxL = l
          sumL += l
        }
      }
      total += (maxL - minL) + (sumL / 9) * 0.25
    }
    return total
  }

  let r3 = h * 0.244
  let bestR3Score = -1
  for (let cand = Math.round(h * 0.232); cand <= Math.round(h * 0.256); cand += 1) {
    const score = ringEnergy(cand * 0.410) + ringEnergy(cand * 0.705) + ringEnergy(cand)
    if (score > bestR3Score) {
      bestR3Score = score
      r3 = cand
    }
  }

  const circleBrightRatio = (x: number, y: number, rad: number): number => {
    let bright = 0
    let total = 0
    const r2 = rad * rad
    for (let dy = -rad; dy <= rad; dy++) {
      for (let dx = -rad; dx <= rad; dx++) {
        if (dx * dx + dy * dy > r2) continue
        const ix = Math.round(x + dx)
        const iy = Math.round(y + dy)
        if (ix < 0 || ix >= w || iy < 0 || iy >= h) continue
        const idx = (iy * w + ix) * 4
        const r = full[idx]
        const g = full[idx + 1]
        const b = full[idx + 2]
        const mx = Math.max(r, g, b)
        const mn = Math.min(r, g, b)
        const sat = mx > 0 ? (mx - mn) / mx : 0
        const lum = (r + g + b) / 3
        if (lum >= 120 || (sat >= 0.35 && mx >= 105)) bright += 1
        total += 1
      }
    }
    return total > 0 ? bright / total : 0
  }

  const nodeRad = Math.max(6, Math.round(r3 * 0.062))
  const badgeOff = r3 * 0.095
  const badgeRad = Math.max(4, Math.round(r3 * 0.032))
  const detected: Record<number, number> = {}

  for (const node of weapon.nodes) {
    const pos = getMasteryNodePolarPos(node.ring, node.slotIndex, cx, cy, r3)
    if (node.ring === 4) {
      const badgeScore = circleBrightRatio(pos.x, pos.y + r3 * 0.10, badgeRad)
      if (badgeScore >= 0.10) detected[node.nodeNumber] = node.maxLevel
    } else {
      const iconScore = circleBrightRatio(pos.x, pos.y, nodeRad)
      const badgeScore = circleBrightRatio(pos.x, pos.y + badgeOff, badgeRad)
      if (iconScore >= 0.14 || (iconScore >= 0.08 && badgeScore >= 0.10)) {
        detected[node.nodeNumber] = node.maxLevel
      }
    }
  }

  return detected
}

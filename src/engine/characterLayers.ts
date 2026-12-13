import { characterStatRows, type CharacterSnapshot } from './characterStats'
import type {
  CharacterBaseDefensive,
  CharacterBaseLayer,
  CharacterBaseOffensive,
  CharacterLayerKey,
} from './types'

export const EMPTY_BASE_OFFENSIVE: CharacterBaseOffensive = {
  minWeaponDmg: 0,
  maxWeaponDmg: 0,
  critHitChance: 0,
  bossCritChance: 0,
  critDmgPct: 0,
  heavyAttackChance: 0,
  bossHeavyChance: 0,
  heavyAttackDmgComp: 0,
  skillDmgBoost: 0,
  bonusDmg: 0,
  speciesDmgBoost: 0,
  attackSpeedPct: 0,
  cdrPct: 0,
}

export const EMPTY_BASE_DEFENSIVE: CharacterBaseDefensive = {
  maxHealth: 0,
  damageReduction: 0,
  skillDamageResist: 0,
  meleeEvasion: 0,
  rangedEvasion: 0,
  magicEvasion: 0,
  meleeEndurance: 0,
  rangedEndurance: 0,
  magicEndurance: 0,
  heavyEvasion: 0,
}

export function createDefaultBaseLayer(): CharacterBaseLayer {
  return {
    attrs: { STR: 10, DEX: 10, WIS: 10, PER: 10, CON: 10 },
    offensive: { ...EMPTY_BASE_OFFENSIVE },
    defensive: { ...EMPTY_BASE_DEFENSIVE },
    source: 'manual',
  }
}

export function normalizeBaseLayer(raw?: Partial<CharacterBaseLayer> | null): CharacterBaseLayer {
  const def = createDefaultBaseLayer()
  if (!raw) return def
  return {
    attrs: { ...def.attrs, ...(raw.attrs ?? {}) },
    offensive: { ...def.offensive, ...(raw.offensive ?? {}) },
    defensive: { ...def.defensive, ...(raw.defensive ?? {}) },
    source: raw.source ?? 'manual',
    capturedAt: raw.capturedAt,
    notes: raw.notes,
  }
}

export function hasCustomBaseLayer(layer?: CharacterBaseLayer | null): boolean {
  if (!layer) return false
  if (layer.capturedAt) return true
  const a = layer.attrs
  if (a.STR !== 10 || a.DEX !== 10 || a.WIS !== 10 || a.PER !== 10 || a.CON !== 10) return true
  if (Object.values(layer.offensive).some((v) => v !== 0)) return true
  if (Object.values(layer.defensive).some((v) => v !== 0)) return true
  return false
}

/**
 * Converte um CharacterSnapshot capturado do jogo (com o personagem zerado de
 * equipamentos, maestrias, artefatos, runas, habilidades e núcleos) diretamente
 * para a Camada 0 (Base Zerada do Personagem).
 */
export function extractBaseLayerFromSnapshot(
  snapshot: CharacterSnapshot,
  attackType: 'melee' | 'ranged' | 'magic' = 'melee',
): CharacterBaseLayer {
  const bySymbol = new Map(characterStatRows(snapshot).map((r) => [r.symbol, r.value]))
  const get = (...symbols: string[]): number => {
    for (const s of symbols) {
      const v = bySymbol.get(s)
      if (v !== undefined && Number.isFinite(v)) return Number(v.toFixed(2))
    }
    return 0
  }

  const fam = attackType === 'ranged' ? 'Range' : attackType === 'magic' ? 'Magic' : 'Melee'

  const hasWpn = bySymbol.has('kAttackPowerMainHand') && bySymbol.has('kBonusAttackPowerMainHand')
  const minWeaponDmg = hasWpn ? Math.round((bySymbol.get('kBonusAttackPowerMainHand') ?? 0) + 1) : 0
  const maxWeaponDmg = hasWpn
    ? Math.round((bySymbol.get('kBonusAttackPowerMainHand') ?? 0) + (bySymbol.get('kAttackPowerMainHand') ?? 0))
    : 0

  const rawHeavyDmg = get('kDoubleDamageDealtModifier', `k${fam}DoubleDamageDealtModifier`)
  const heavyComp = rawHeavyDmg >= 80 ? Number((rawHeavyDmg - 100).toFixed(2)) : rawHeavyDmg

  const obsMs = snapshot.observedAt
    ? snapshot.observedAt > 1e12
      ? snapshot.observedAt
      : snapshot.observedAt * 1000
    : Date.now()

  return {
    attrs: {
      STR: Math.round(get('kSTR') || 10),
      DEX: Math.round(get('kDEX') || 10),
      WIS: Math.round(get('kINT') || 10),
      PER: Math.round(get('kPER') || 10),
      CON: Math.round(get('kCON') || 10),
    },
    offensive: {
      minWeaponDmg,
      maxWeaponDmg,
      critHitChance: get(`k${fam}CriticalAttack`, 'kAllCriticalAttack'),
      bossCritChance: get(`kBoss${fam}CriticalAttack`, 'kBossAllCriticalAttack'),
      critDmgPct: get('kCriticalDamageDealtModifier'),
      heavyAttackChance: get(`k${fam}DoubleAttack`, 'kAllDoubleAttack'),
      bossHeavyChance: get(`kBoss${fam}DoubleAttack`, 'kBossAllDoubleAttack'),
      heavyAttackDmgComp: heavyComp,
      skillDmgBoost: get('kSkillPowerAmplification'),
      bonusDmg: get('kDamageReductionPenetration'),
      speciesDmgBoost: get('kAllSpeciesDamageAmplification'),
      attackSpeedPct: get('kAttackSpeedModifier'),
      cdrPct: get('kSkillCooldownModifier'),
    },
    defensive: {
      maxHealth: Math.round(get('kHpMax')),
      damageReduction: get('kDamageReduction'),
      skillDamageResist: get('kSkillPowerResistance'),
      meleeEvasion: get('kMeleeEvasion'),
      rangedEvasion: get('kRangeEvasion'),
      magicEvasion: get('kMagicEvasion'),
      meleeEndurance: get('kMeleeCriticalDefense'),
      rangedEndurance: get('kRangeCriticalDefense'),
      magicEndurance: get('kMagicCriticalDefense'),
      heavyEvasion: get(`k${fam}DoubleDefense`, 'kMeleeDoubleDefense'),
    },
    source: 'snapshot',
    capturedAt: new Date(obsMs).toISOString(),
    notes: `Capturado da ficha de ${snapshot.playerName} (${Object.keys(snapshot.values).length} status observados)`,
  }
}

export interface StatLayerContribution {
  key: CharacterLayerKey
  order: number
  label: string
  description: string
  attrs: Partial<Record<'STR' | 'DEX' | 'WIS' | 'PER' | 'CON', number>>
  offensive: Partial<CharacterBaseOffensive>
  defensive: Partial<CharacterBaseDefensive>
}

export interface ComposedCharacterLayers {
  attrs: Record<'STR' | 'DEX' | 'WIS' | 'PER' | 'CON', number>
  offensive: CharacterBaseOffensive
  defensive: CharacterBaseDefensive
  layers: StatLayerContribution[]
}

export const LAYER_ORDER_META: Array<{ key: CharacterLayerKey; order: number; label: string; description: string }> = [
  { key: 'base',           order: 0, label: '0. Base do Personagem',     description: 'Personagem zerado (Nv. 60) + Caminho Estelar, Coleções, Amitoi, Títulos e Guilda' },
  { key: 'masteries',      order: 1, label: '1. Maestrias',              description: 'Maestria das 2 armas + Maestria Geral' },
  { key: 'artifacts',      order: 2, label: '2. Artefatos',              description: '6 slots de Artefato + bônus de conjunto (2p/4p/6p)' },
  { key: 'runes',          order: 3, label: '3. Runas & Sinergias',      description: 'Runas equipadas e sinergias ativas' },
  { key: 'skillsPassives', order: 4, label: '4. Habilidades & Passivas', description: 'Passivas equipadas e especializações de skill' },
  { key: 'skillCores',     order: 5, label: '5. Núcleos de Habilidade',  description: '3 slots Heroicos (Arma / Armadura / Acessório)' },
  { key: 'equipment',      order: 6, label: '6. Equipamentos & Pontos',  description: '14 peças, conjuntos, traits, variáveis heroicas e 59 pontos de atributo' },
]

/**
 * Soma sequencialmente as camadas do personagem (da Camada 0 mais fixa até a Camada 6 mais variável).
 */
export function composeCharacterLayers(layers: StatLayerContribution[]): ComposedCharacterLayers {
  const sorted = layers.slice().sort((a, b) => a.order - b.order)
  const attrs: Record<'STR' | 'DEX' | 'WIS' | 'PER' | 'CON', number> = { STR: 0, DEX: 0, WIS: 0, PER: 0, CON: 0 }
  const offensive: CharacterBaseOffensive = { ...EMPTY_BASE_OFFENSIVE }
  const defensive: CharacterBaseDefensive = { ...EMPTY_BASE_DEFENSIVE }

  for (const layer of sorted) {
    for (const k of ['STR', 'DEX', 'WIS', 'PER', 'CON'] as const) {
      const v = layer.attrs[k]
      if (typeof v === 'number' && Number.isFinite(v)) attrs[k] += v
    }
    for (const k of Object.keys(offensive) as Array<keyof CharacterBaseOffensive>) {
      const v = layer.offensive[k]
      if (typeof v === 'number' && Number.isFinite(v)) {
        offensive[k] = Number((offensive[k] + v).toFixed(3))
      }
    }
    for (const k of Object.keys(defensive) as Array<keyof CharacterBaseDefensive>) {
      const v = layer.defensive[k]
      if (typeof v === 'number' && Number.isFinite(v)) {
        defensive[k] = Number((defensive[k] + v).toFixed(3))
      }
    }
  }

  return { attrs, offensive, defensive, layers: sorted }
}

import reference from '../data/characterStatReference.json'
import type { Build, BuildStats } from './types'

export interface CharacterStatValue { total: number; fields?: Record<string, string[]>; time?: number }
export interface CharacterSnapshot {
  id: string; captureId: string; connectionId: string; sourceId: number; playerName: string
  firstObservedAt: number; observedAt: number; values: Record<string, CharacterStatValue>
  origin: 'live' | 'pcap'; observedOnly: true
  equippedItemUids?: number[]
}
export interface AvailableCharacterOption {
  name: string
  source: 'live' | 'saved'
  sourceId?: number
  connectionId?: string
}
export interface CharacterStatsResult {
  live: CharacterSnapshot | null; saved: CharacterSnapshot[]; error: string | null
  pending?: Array<{ connectionId: string; observedAt: number; fields: number }>
  availableCharacters?: AvailableCharacterOption[]
}
interface StatDefinition { symbol: string; namePt?: string | null; nameEn?: string | null; multiply: number; format: string; mapping: string }
const definitions = reference.stats as Record<string, StatDefinition>
export function isCharacterSnapshot(value: unknown): value is CharacterSnapshot {
  if (!value || typeof value!=='object') return false
  const row=value as CharacterSnapshot
  return typeof row.id==='string' && typeof row.captureId==='string' && typeof row.connectionId==='string' && typeof row.playerName==='string'
    && Number.isSafeInteger(row.sourceId) && row.sourceId>0
    && Number.isFinite(row.firstObservedAt) && Number.isFinite(row.observedAt)
    && ['live','pcap'].includes(row.origin) && row.observedOnly===true && Boolean(row.values && typeof row.values==='object' && !Array.isArray(row.values))
    && Object.keys(row.values).length<=1024 && Object.entries(row.values).every(([id,v])=>/^\d+$/.test(id) && Number(id)>0 && Number(id)<=4096 && v && Number.isSafeInteger(v.total))
}
export function characterStatRows(snapshot: CharacterSnapshot): Array<{ id: string; symbol: string; name: string; english: string; value: number; display: string; mapped: boolean }> {
  return Object.entries(snapshot.values).map(([id, row]) => {
    const def = definitions[id]
    const value = Number((row.total * (def?.multiply ?? 1)).toFixed(6))
    const formatted = value.toLocaleString('pt-BR', { maximumFractionDigits: 3 })
    const unit = def?.format?.includes('%') ? '%' : def?.format?.includes('초') || def?.format?.endsWith('s') ? ' s' : ''
    return { id, symbol: def?.symbol ?? '', name: def?.namePt?.trim() || def?.nameEn?.trim() || `Status ${id}`,
      english: def?.nameEn?.trim() || `Status ${id}`, value, display: formatted + unit, mapped: Boolean(def?.namePt || def?.nameEn) }
  }).sort((a,b) => Number(a.id)-Number(b.id))
}
export type AttackFamily = '' | 'melee' | 'ranged' | 'magic'
export type SpeciesTarget = '' | 'all' | 'humanoid' | 'undead' | 'wildkin' | 'construct' | 'demon'

export interface ImportCharacterOptions {
  /** Espécie alvo para preencher speciesDmgBoost quando observada no pacote. '' preserva o valor atual. */
  speciesTarget?: SpeciesTarget
  /** Mapa de slots equipados resolvidos a partir dos UIDs observados nos pacotes. */
  equippedSlots?: Record<string, number>
}

export interface ObservedSpeciesOption {
  key: Exclude<SpeciesTarget, ''>
  label: string
  symbol: string
  value: number
  display: string
}

const SPECIES_DEFS: Array<{ key: Exclude<SpeciesTarget, ''>; label: string; symbol: string }> = [
  { key: 'all',       label: 'Todas as espécies (geral)', symbol: 'kAllSpeciesDamageAmplification' },
  { key: 'humanoid',  label: 'Humanoides',                symbol: 'kGrankusDamageAmplification' },
  { key: 'undead',    label: 'Mortos-vivos',              symbol: 'kUndeadDamageAmplification' },
  { key: 'wildkin',   label: 'Selvagens',                 symbol: 'kAnimalDamageAmplification' },
  { key: 'construct', label: 'Construtos',                symbol: 'kCreationDamageAmplification' },
  { key: 'demon',     label: 'Demônios',                  symbol: 'kDemonDamageAmplification' },
]

/** Lista as ampliações de dano por espécie efetivamente observadas na ficha. */
export function observedSpeciesOptions(snapshot: CharacterSnapshot): ObservedSpeciesOption[] {
  const bySymbol = new Map(characterStatRows(snapshot).map(row => [row.symbol, row]))
  const options: ObservedSpeciesOption[] = []
  for (const def of SPECIES_DEFS) {
    const row = bySymbol.get(def.symbol)
    if (row) {
      options.push({ key: def.key, label: def.label, symbol: def.symbol, value: row.value, display: row.display })
    }
  }
  return options
}

/**
 * Sugere a família ofensiva dominante observando Crítico + Pesado da ficha.
 * Retorna null se não houver diferença clara entre as famílias.
 */
export function detectSuggestedAttackType(snapshot: CharacterSnapshot): 'melee' | 'ranged' | 'magic' | null {
  const values = new Map(characterStatRows(snapshot).map(row => [row.symbol, row.value]))
  const families: Array<{ key: 'melee' | 'ranged' | 'magic'; prefix: 'Melee' | 'Range' | 'Magic' }> = [
    { key: 'melee',  prefix: 'Melee' },
    { key: 'ranged', prefix: 'Range' },
    { key: 'magic',  prefix: 'Magic' },
  ]
  const scored = families.map(({ key, prefix }) => {
    const crit = values.get(`k${prefix}CriticalAttack`)
    const heavy = values.get(`k${prefix}DoubleAttack`)
    const hasData = crit !== undefined || heavy !== undefined
    return {
      key,
      hasData,
      crit: crit ?? 0,
      total: (crit ?? 0) + (heavy ?? 0),
    }
  }).filter(item => item.hasData)
  if (scored.length === 0) return null
  scored.sort((a, b) => (b.crit !== a.crit ? b.crit - a.crit : b.total - a.total))
  if (scored.length === 1) return scored[0].key
  if (scored[0].crit > scored[1].crit || scored[0].total > scored[1].total) return scored[0].key
  return null
}

/** Preserva toda a leitura, inclusive campos ainda sem rótulo. Não deduz valores ausentes. */
export function importCharacterSnapshot(
  base: Build,
  snapshot: CharacterSnapshot,
  attackType: AttackFamily,
  options: ImportCharacterOptions = {},
): Build {
  const rows = characterStatRows(snapshot), rawStats = { ...base.rawStats }, rawAttributes = { ...base.rawAttributes }
  const attrs: Record<string, string> = { kSTR:'Strength', kDEX:'Dexterity', kINT:'Wisdom', kPER:'Perception', kCON:'Fortitude' }
  const values = new Map(rows.map(row => [row.symbol, row.value]))
  const used = new Set<string>()
  for (const row of rows) {
    if (attrs[row.symbol]) rawAttributes[attrs[row.symbol]] = { total: row.value, display: row.display }
    else { const key = used.has(row.english) ? `${row.english} [${row.id}]` : row.english; rawStats[key] = row.display; used.add(row.english) }
  }
  const patch: Partial<BuildStats> = {}
  const direct: Array<[string, keyof BuildStats]> = [['kAttackSpeedModifier','attackSpeedPct'],['kSkillCooldownModifier','cdrPct'],
    ['kSkillPowerAmplification','skillDmgBoost'],['kDamageReductionPenetration','bonusDmg'],['kCriticalDamageDealtModifier','critDmgPct']]
  for (const [symbol,key] of direct) if (values.has(symbol)) patch[key] = values.get(symbol)!
  // kDoubleDamageDealtModifier (ID 288): ficha inicia em +100% (multiplicador 2.0x);
  // excedente acima de 100% é o bônus heavyAttackDmgComp (ex.: 116% -> 16.0).
  if (values.has('kDoubleDamageDealtModifier')) {
    const rawHeavyDmg = values.get('kDoubleDamageDealtModifier')!
    patch.heavyAttackDmgComp = Math.max(0, Number((rawHeavyDmg - 100).toFixed(1)))
  }
  const family = attackType ? { melee:'Melee', ranged:'Range', magic:'Magic' }[attackType] : undefined
  if (family) {
    const crit = values.get(`k${family}CriticalAttack`) ?? values.get('kAllCriticalAttack')
    const heavy = values.get(`k${family}DoubleAttack`) ?? values.get('kAllDoubleAttack')
    const bossCrit = values.get(`kBoss${family}CriticalAttack`) ?? values.get('kBossAllCriticalAttack')
    const bossHeavy = values.get(`kBoss${family}DoubleAttack`) ?? values.get('kBossAllDoubleAttack')
    if (crit !== undefined) patch.critHitChance = crit
    if (heavy !== undefined) patch.heavyAttackChance = heavy
    if (bossCrit !== undefined) patch.bossCritChance = bossCrit
    if (bossHeavy !== undefined) patch.bossHeavyChance = bossHeavy
  }
  if (options.speciesTarget) {
    const specDef = SPECIES_DEFS.find(def => def.key === options.speciesTarget)
    if (specDef && values.has(specDef.symbol)) {
      patch.speciesDmgBoost = values.get(specDef.symbol)!
    }
  }
  // A ficha combina o bônus da arma com o intervalo-base [1, AttackPowerMainHand].
  if (values.has('kAttackPowerMainHand') && values.has('kBonusAttackPowerMainHand')) {
    patch.minWeaponDmg = values.get('kBonusAttackPowerMainHand')! + 1
    patch.maxWeaponDmg = values.get('kBonusAttackPowerMainHand')! + values.get('kAttackPowerMainHand')!
    rawStats['Primary Weapon Damage'] = `${patch.minWeaponDmg.toLocaleString('pt-BR')} ~ ${patch.maxWeaponDmg.toLocaleString('pt-BR')}`
    // O componente nativo Max Damage não é o dano máximo final exibido pela ficha.
    rawStats['Weapon Maximum Component'] = rawStats['Max Damage']; delete rawStats['Max Damage']
  }
  return { ...base, stats: { ...base.stats, ...patch }, rawStats, rawAttributes,
    characterSnapshot: structuredClone(snapshot), editedAt: new Date().toISOString(),
    // A escolha não é só um auxílio visual desta importação: a calculadora deve
    // continuar usando a mesma família quando a build for replicada depois.
    ...(attackType ? { calculatorAttackType: attackType } : {}),
    ...(options.equippedSlots && Object.keys(options.equippedSlots).length > 0
      ? { equippedSlots: { ...(base.equippedSlots ?? {}), ...options.equippedSlots } }
      : {}),
    notes: [base.notes, `Ficha de ${snapshot.playerName} lida em ${new Date(snapshot.observedAt*1000).toLocaleString('pt-BR')}: ${rows.length} status observados. Importação experimental; valores podem incluir buffs. Campos ausentes e parâmetros de habilidade/alvo foram preservados.`].filter(Boolean).join('\n') }
}

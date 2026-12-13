// ─── Build stat model ─────────────────────────────────────────────────────────

export interface BuildStats {
  // Skill
  skillBaseDamagePct:   number  // e.g. 595
  skillBonusBaseDmg:    number  // e.g. 602
  skillCooldown:        number  // cooldown base em segundos (ex: 12)
  skillCastTime:        number  // tempo de cast em segundos (ex: 2)
  // Weapon
  minWeaponDmg:         number
  maxWeaponDmg:         number
  // Speed
  cdrPct:               number  // cooldown speed % (ex: 10 = -10% cooldown)
  attackSpeedPct:       number  // attack speed % adicional (ex: 20 = +20%)
  // Offensive
  critHitChance:        number  // raw stat (not %)
  heavyAttackChance:    number  // raw stat (not %)
  bossCritChance:       number  // added to critHitChance before DR
  bossHeavyChance:      number  // added to heavyAttackChance before DR
  heavyAttackDmgComp:   number  // complement over 100% base (e.g. -4.4 means game shows 95.6%)
  skillDmgBoost:        number
  monsterDmgBoostPct:   number
  dmgBuffPct:           number
  bonusDmg:             number
  critDmgPct:           number  // e.g. 50 means +50%
  speciesDmgBoost:      number
  // Target
  targetDefense:        number
  targetEvasion:        number
  targetEndurance:      number  // subtrai do crit stat antes do DR (se > crit, gera Glancing Hit)
  // Engine v2 (campos opcionais retrocompatíveis)
  hitChance?:             number  // Acerto (Melee/Ranged/Magic Hit) contra targetEvasion
  targetHeavyEvasion?:    number  // Evasão de Ataque Pesado do alvo (subtrai de heavyAttackChance)
  targetSkillDmgResist?:  number  // Resistência a Dano de Habilidade do alvo (subtrai de skillDmgBoost)
  targetDamageReduction?: number  // Redução de Dano plana do alvo (subtrai de bonusDmg por hit)
  hitsPerCast?:           number  // Nº médio de hits por cast (multi-hit escala bonusDmg; padrão 1)
  offHandChancePct?:      number  // Chance de ataque de mão secundária % (ex.: Eclipse +12%, Adaga/Besta)
  offHandDmgRatio?:       number  // Razão de dano da mão secundária sobre a principal (padrão 0.60)
}

export const DEFAULT_STATS: BuildStats = {
  skillBaseDamagePct:  595,
  skillBonusBaseDmg:   602,
  skillCooldown:       12,
  skillCastTime:       2,
  cdrPct:              0,
  attackSpeedPct:      0,
  minWeaponDmg:        0,
  maxWeaponDmg:        0,
  critHitChance:       0,
  heavyAttackChance:   0,
  bossCritChance:      0,
  bossHeavyChance:     0,
  heavyAttackDmgComp:  0,
  skillDmgBoost:       0,
  monsterDmgBoostPct:  120,
  dmgBuffPct:          120,
  bonusDmg:            0,
  critDmgPct:          0,
  speciesDmgBoost:     0,
  targetDefense:       0,
  targetEvasion:       0,
  targetEndurance:     0,
}

// ─── Stored build model ───────────────────────────────────────────────────────

export interface BuildSkillCores {
  weapon?: string
  armor?: string
  accessory?: string
}

export type ExtraSlotStatKey =
  | keyof BuildStats
  | 'attrSTR'
  | 'attrDEX'
  | 'attrWIS'
  | 'attrPER'
  | 'attrCON'
  | 'meleeHit'
  | 'rangedHit'
  | 'magicHit'
  | 'staminaRegen'
  | 'buffDurationPct'
  | 'debuffDurationPct'
  | 'attackRangePct'
  | 'maxHealth'
  | 'manaMax'
  | 'manaRegen'
  | 'manaCostEfficiency'
  | 'healReceivedPct'
  | 'damageReduction'
  | 'skillDamageResist'
  | 'allEvasion'
  | 'meleeEvasion'
  | 'rangedEvasion'
  | 'magicEvasion'
  | 'allEndurance'
  | 'meleeEndurance'
  | 'rangedEndurance'
  | 'magicEndurance'
  | 'heavyEvasion'
  | 'meleeDef'
  | 'rangedDef'
  | 'magicDef'
  | 'frontEvasion'
  | 'frontEndurance'
  | 'frontHeavyEvasion'
  | 'frontDamageReduction'
  | 'sideEvasion'
  | 'sideEndurance'
  | 'sideHeavyEvasion'
  | 'sideDamageReduction'
  | 'rearEvasion'
  | 'rearEndurance'
  | 'rearHeavyEvasion'
  | 'rearDamageReduction'

export interface SlotExtraStat {
  stat: ExtraSlotStatKey
  value: number
}

export interface Build {
  characterSnapshot?: import('./characterStats').CharacterSnapshot
  /** Família ofensiva escolhida ao importar a ficha; reutilizada pela calculadora. */
  calculatorAttackType?: 'melee' | 'ranged' | 'magic'
  id:             string
  name:           string
  weaponCombo:    string
  stats:          BuildStats
  notes:          string
  importedAt:     string  // ISO date
  editedAt?:      string
  sourceUrl?:     string
  screenshotFile?: string  // filename inside data dir (e.g. "build_xxx_screenshot.png")
  // All raw fields from the scraper (preserved for display + editing)
  rawAttributes?: Record<string, { total: number; display: string }>
  rawStats?:      Record<string, string>
  // Phase 11 — dados de especialização do Questlog Build Editor (per D-04, D-06)
  specialization?: Array<{ id: string; lvl: number }>
  weaponMain?:     string   // ex: "staff" (lowercase, formato Questlog) — distinto de RotationCharacter.weaponMainType
  weaponOff?:      string   // ex: "wand" (lowercase, formato Questlog) — distinto de RotationCharacter.weaponOffType
  /** UIDs permanentes dos equipamentos equipados por slot (salvos na build para o Planejador de Upgrades). */
  equippedSlots?:  Record<string, number>
  /** Núcleos de Habilidade (Skill Cores) equipados nos 3 slots Heroicos: Arma, Armadura e Acessório. */
  skillCores?:     BuildSkillCores
  /** Status variáveis (ex.: 2 linhas aleatórias de peças Heroicas ou traits simulados) por slot. */
  slotExtraStats?: Record<string, SlotExtraStat[]>
  /** ID do personagem ao qual esta build pertence (ex.: AgrMonteiro). */
  characterId?:   string
}

export interface OwnedEquipmentMeta {
  uid: number
  /** Status variáveis configurados 1 única vez nesta peça do personagem (2 em Arma Heroica, 3 em Armadura/Acessório). */
  extraStats?: SlotExtraStat[]
  /** Características (Traits) oficiais selecionadas (até 3 normais — IDs de TLItemTraits). */
  traits?: string[]
  /** 4ª Característica Heroica exclusiva (ID de TLItemTraits). */
  uniqueTrait?: string
  /** Núcleo de Habilidade (legado; núcleos agora são definidos por build). */
  skillCoreId?: string
  /** Notas livres (Ressonância / Runas). */
  notes?: string
  /** Origem da peça ('overlay' | 'manual' | 'build'). */
  source?: 'overlay' | 'manual' | 'build'
  addedAt?: string
}

export interface CharacterBaseOffensive {
  minWeaponDmg: number
  maxWeaponDmg: number
  critHitChance: number
  bossCritChance: number
  critDmgPct: number
  heavyAttackChance: number
  bossHeavyChance: number
  heavyAttackDmgComp: number
  skillDmgBoost: number
  bonusDmg: number
  speciesDmgBoost: number
  attackSpeedPct: number
  cdrPct: number
}

export interface CharacterBaseDefensive {
  maxHealth: number
  damageReduction: number
  skillDamageResist: number
  meleeEvasion: number
  rangedEvasion: number
  magicEvasion: number
  meleeEndurance: number
  rangedEndurance: number
  magicEndurance: number
  heavyEvasion: number
}

/**
 * Camada 0 — Base Zerada do Personagem (independente de build).
 * Representa o personagem sem equipamentos, maestrias, artefatos, runas, habilidades ou núcleos:
 * base de nível 60 (10 em cada atributo) + bônus permanentes da conta/personagem
 * (Caminho Estelar, Coleções/Litografias, Amitoi, Títulos, Guardião, Passivas de Guilda).
 */
export interface CharacterBaseLayer {
  attrs: Record<'STR' | 'DEX' | 'WIS' | 'PER' | 'CON', number>
  offensive: CharacterBaseOffensive
  defensive: CharacterBaseDefensive
  source?: 'manual' | 'snapshot'
  capturedAt?: string
  notes?: string
}

export type CharacterLayerKey =
  | 'base'
  | 'masteries'
  | 'artifacts'
  | 'runes'
  | 'skillsPassives'
  | 'skillCores'
  | 'equipment'

export interface MasteryWeaponProfile {
  weaponName: string
  /** Chave canônica no masteryCatalog.json (ex.: 'Gauntlet', 'Dagger') */
  weaponKey?: string
  masteryLevel?: number
  /** Pontos investidos por nó oficial na árvore circular: nodeNumber -> nível (0..10) */
  nodeLevels?: Record<number, number>
  /** Mapa exato de Efeitos Aplicados (calculado da árvore oficial + ajustes/OCR) */
  appliedEffects: Record<string, number>
  /** Passivas / Nós especiais ativos (ex.: "Forma Impiedosa", "Frenesi Sanguinário") */
  specialNodes: string[]
}

/**
 * Camada 1 — Preset de Maestrias (Arma 1 + Arma 2 + Maestria Geral).
 * Pode ser montado via Leitor de Print (OCR) ou edição manual e reutilizado em qualquer build.
 */
export interface CharacterMasteryPreset {
  id: string
  name: string
  generalMasteryLevel?: number
  /** IDs das até 4 Habilidades de Maestria Geral Unificada (ex.: 30007 = Potencial) */
  unifiedNodes?: number[]
  weapons: MasteryWeaponProfile[]
  /** Totais mapeados para o motor de cálculo (ofensivos, defensivos e atributos) */
  attrs: Record<'STR' | 'DEX' | 'WIS' | 'PER' | 'CON', number>
  offensive: CharacterBaseOffensive
  defensive: CharacterBaseDefensive
  updatedAt: string
  notes?: string
}

/**
 * Camada 2 — Preset de Artefatos (6 slots + Bônus de Conjunto 2p/4p/6p + Habilidades Pedrasol/Pedralua).
 */
export interface CharacterArtifactPreset {
  id: string
  name: string
  /** Nome do conjunto ativo (ex.: "Arauto do Caos (6/6)") */
  setName?: string
  /** Status somados dos 6 artefatos (Setor A da tela de Artefato) */
  artifactStats: Record<string, number>
  /** Bônus de conjunto ativos (Setor B: 2p / 4p / 6p) */
  setBonuses: Record<string, number>
  /** Habilidades passivas/ativas da Pedrasol e Pedralua */
  stoneSkills: string[]
  /** Totais consolidados (artifactStats + setBonuses) mapeados para o motor de camadas */
  attrs: Record<'STR' | 'DEX' | 'WIS' | 'PER' | 'CON', number>
  offensive: CharacterBaseOffensive
  defensive: CharacterBaseDefensive
  updatedAt: string
  notes?: string
}

export type RuneColor = 'Attack' | 'Defense' | 'Assist'

export interface RuneSocketEntry {
  color: RuneColor
  /** Símbolo oficial da runa (ex.: 'kMeleeCriticalAttack', 'kBossMeleeDoubleAttack') */
  statSymbol: string
  /** Nível da runa (ex.: 60, 80, 90, 100) */
  level: number
  /** ID de instância 64-bit observado via rede (opcional) */
  instanceId?: string
}

/**
 * Camada 3 — Preset de Runas & Sinergias (14 slots × 3 sockets + sinergia oficial automática por slot).
 */
export interface CharacterRunePreset {
  id: string
  name: string
  /** Mapa slotKey (weaponMain..belt) -> até 3 sockets de runa */
  slots: Record<string, RuneSocketEntry[]>
  attrs: Record<'STR' | 'DEX' | 'WIS' | 'PER' | 'CON', number>
  offensive: CharacterBaseOffensive
  defensive: CharacterBaseDefensive
  updatedAt: string
  notes?: string
}

export interface CharacterSkillCoreSet {
  id: number
  name: string
  weaponCoreUid?: number | null
  armorCoreUid?: number | null
  accessoryCoreUid?: number | null
}

/**
 * Perfil de Configurações de Combate (espelho da tela "Configurações de Combate" do jogo).
 * Agrupa: Conjunto de Equipamento + Artefatos + Runas (mesmo agrupamento 0x1234683a),
 * Conjunto de Núcleos de Habilidade (0x12347f79) e Conjunto de Maestria de Armas (0x12341e6b).
 */
export interface CharacterCombatProfile {
  id: string
  name: string
  /** ID da Build (Conjunto de Equipamento + Atributos do 0x1234683a) */
  buildId?: string
  /** ID do Preset de Artefatos (Camada 2, acoplado ao Conjunto de Equipamento) */
  artifactPresetId?: string
  /** ID do Preset de Runas (Camada 3, acoplado ao Conjunto de Equipamento) */
  runePresetId?: string
  /** ID do Preset de Maestria de Armas (Camada 1, 0x12341e6b) */
  masteryPresetId?: string
  /** ID do Conjunto de Núcleos de Habilidade do jogo (0x12347f79 f181) */
  skillCoreSetId?: number
  /** Núcleos ativos selecionados (Arma / Armadura / Acessório) */
  skillCores?: BuildSkillCores
  notes?: string
  updatedAt: string
}

export interface CharacterProfile {
  id: string
  name: string
  server?: string
  notes?: string
  createdAt: string
  updatedAt: string
  /** Camada 0 — Base fixa do personagem (zerado de build: Caminho Estelar, Coleções, Títulos, Amitoi, etc.). */
  baseLayer?: CharacterBaseLayer
  /** Camada 1 — Presets de Maestria salvos para este personagem (ex.: "Predador · Manoplas + Adagas"). */
  masteryPresets?: CharacterMasteryPreset[]
  /** ID do preset de Maestria ativo no personagem */
  activeMasteryPresetId?: string
  /** Camada 2 — Presets de Artefatos salvos para este personagem (6 slots + conjunto). */
  artifactPresets?: CharacterArtifactPreset[]
  /** ID do preset de Artefatos ativo no personagem */
  activeArtifactPresetId?: string
  /** Camada 3 — Presets de Runas & Sinergias salvos para este personagem (14 slots × 3 runas + sinergias). */
  runePresets?: CharacterRunePreset[]
  /** ID do preset de Runas ativo no personagem */
  activeRunePresetId?: string
  /** Conjuntos de Núcleos de Habilidade capturados do jogo (0x12347f79 f181). */
  skillCoreSets?: CharacterSkillCoreSet[]
  /** Perfis de Configurações de Combate (árvore completa igual ao jogo). */
  combatProfiles?: CharacterCombatProfile[]
  /** ID do Perfil de Combate ativo */
  activeCombatProfileId?: string
  /** Arsenal do personagem (Bolsa + Armazém + Equipados), indexado por UID permanente do catálogo. */
  ownedEquipment: Record<number, OwnedEquipmentMeta>
}

export type CharacterMap = Record<string, CharacterProfile>

export type BuildMap = Record<string, Build>

// ─── Rotation types ───────────────────────────────────────────────────────────

export type Stellarite = 'none' | 'common' | 'rare'
export type SkillWeapon = 'main' | 'off'

export interface RotationCharacter {
  // Main weapon (contribui com auto-attack)
  weaponMainType:            string
  weaponMainDmgMin:          number
  weaponMainDmgMax:          number
  weaponMainAttackSpeedBase: number

  // Off weapon (skills apenas)
  weaponOffType:   string
  weaponOffDmgMin: number
  weaponOffDmgMax: number

  // Stellarite (slot único)
  stellarite: Stellarite

  // Stats com hard cap
  cdrPct:         number   // cooldown reduction % (cap 120, diminishing returns)
  attackSpeedPct: number   // attack speed % adicional (cap 150, linear)
  advDurPct:      number   // advantage duration % (cap 150, linear)

  // Crit
  critChanceBase:  number  // stat raw
  critChanceBoss:  number  // aditivo vs chefe (mesmo slot de cálculo)
  critDmgPct:      number  // % de dano crítico (ex: 44 = +44%)

  // Heavy
  heavyChanceBase: number  // stat raw (sem desconto de Endurance)
  heavyChanceBoss: number  // aditivo vs chefe
  heavyDmgPct:     number  // % de dano pesado (ex: 100 = 2x, 114 = 2.14x)

  // Boosts globais
  skillDmgBoost:   number  // SDB stat flat → fórmula: 1 + SDB/(SDB+1000)
  speciesDmgBoost: number  // Species stat flat → mesma fórmula
  bonusDamage:     number  // true damage flat (entra após todos os mults)
  dmgBoost:        number  // % de item/elemento (decimal: 0.05 = +5%)

  // Alvo
  targetDefense:   number
  targetEndurance: number
}

export const DEFAULT_ROTATION_CHARACTER: RotationCharacter = {
  weaponMainType: 'Staff', weaponMainDmgMin: 0, weaponMainDmgMax: 0, weaponMainAttackSpeedBase: 0,
  weaponOffType: 'Wand & Tome', weaponOffDmgMin: 0,  weaponOffDmgMax: 0,
  stellarite: 'none',
  cdrPct: 0, attackSpeedPct: 0, advDurPct: 0,
  critChanceBase: 0, critChanceBoss: 0, critDmgPct: 100,
  heavyChanceBase: 0, heavyChanceBoss: 0, heavyDmgPct: 100,
  skillDmgBoost: 0, speciesDmgBoost: 0, bonusDamage: 0, dmgBoost: 0,
  targetDefense: 0, targetEndurance: 0,
}

export interface RotationSkill {
  id:           string
  skillName:    string
  weapon:       SkillWeapon
  castTime:     number   // segundos
  cooldown:     number   // segundos
  skillDmgPct:  number   // ex: 510 para 510%
  bonusBaseDmg: number   // flat adicionado antes da skill% (coluna D da planilha)
  hits:         number
  monsterBonus: number   // decimal: 1.2 = +120%
  dmgBonus:     number   // condicional decimal: 0.4 = +40%
  enabled:      boolean
  skillDbId?:   string   // undefined = entrada manual; string = vinculada ao SkillsDB
}

export interface RotationDot {
  id:           string
  dotName:      string
  weapon:       SkillWeapon
  castTime:     number   // tempo de cast da skill que aplica o DoT (segundos)
  cooldown:     number   // cooldown base em segundos (0 = não reaplicar)
  skillDmgPct:  number
  bonusBaseDmg: number
  ticks:        number
  monsterBonus: number
  dmgBonus:     number
  enabled:      boolean
  skillDbId?:   string
}

export type BuffType = 'dmg' | 'crit' | 'as' | 'adv' | 'utility'

export interface RotationBuff {
  id:        string
  buffName:  string
  buffType:  BuffType
  value:     number   // valor flat (stat, dano fixo, etc.)
  valuePct:  number   // valor percentual (ex: 10 = +10%)
  duration:  number   // segundos
  cooldown:  number   // segundos base
  enabled:   boolean
}

export interface CastEvent {
  id:       string
  itemId:   string
  itemType: 'skill' | 'dot' | 'buff'
  castAt:   number   // segundos (múltiplo de 0.5)
}

export interface RazerMacroEvent {
  atMs:   number
  key:    string
  holdMs: number
  extraGapMs?: number
}

export interface RazerMacro {
  name:       string
  durationMs: number
  globalGapMs?: number
  events:     RazerMacroEvent[]
  keyLabels:  Record<string, string>
}

export interface RotationRule {
  id:        string
  triggerId: string   // id de skill | dot | buff
  effectId:  string   // id de skill | dot | buff
}

export interface Rotation {
  id:                    string
  name:                  string
  character:             RotationCharacter
  skills:                RotationSkill[]
  dots:                  RotationDot[]
  buffs:                 RotationBuff[]
  rules:                 RotationRule[]
  timeline:              CastEvent[]
  razerMacro?:           RazerMacro
  createdAt:             string
  editedAt?:             string
  importedFromBuildId?:  string
}

export type RotationMap = Record<string, Rotation>

export interface RotationSkillResult {
  skillId:     string
  skillName:   string
  dps:         number
  dmgPerCast:  number
  castsPerMin: number
  pctOfTotal:  number
}

export interface RotationDotResult {
  dotId:      string
  dotName:    string
  dps:        number
  totalDmg:   number
  pctOfTotal: number
}

export interface RotationResult {
  totalDps:     number
  skillResults: RotationSkillResult[]
  dotResults:   RotationDotResult[]
}

// ─── Equipment & Mastery models ───────────────────────────────────────────────

export type ItemSlot =
  | 'head' | 'chest' | 'hands' | 'legs' | 'feet' | 'cloak'
  | 'necklace' | 'bracelet' | 'ring1' | 'ring2'
  | 'weapon_main' | 'weapon_off'

export type ItemRarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary'

/** Stats que um item pode contribuir (subconjunto relevante para DPS) */
export interface ItemStats {
  critHitChance?:       number   // stat flat
  heavyAttackChance?:   number
  critDmgPct?:          number
  heavyAttackDmgComp?:  number
  skillDmgBoost?:       number
  speciesDmgBoost?:     number
  bonusDmg?:            number
  attackSpeedPct?:      number
  cdrPct?:              number
  weaponDmgMin?:        number
  weaponDmgMax?:        number
}

/** Um item equipado com seus stats e poderes */
export interface EquippedItem {
  id:          string
  name:        string
  slot:        ItemSlot
  rarity:      ItemRarity
  level:       number
  stats:       ItemStats
  /** Poderes/efeitos do item em texto livre (para display) */
  powers?:     string[]
  /** Fonte: importado do quest log (url) ou cadastrado manualmente */
  sourceUrl?:  string
  importedAt?: string
}

/** Uma maestria (passiva de arma) */
export interface Mastery {
  id:       string
  name:     string
  weapon:   string   // ex: 'Staff', 'Wand', 'Longbow', etc.
  rank:     number   // 1-5
  /** Efeito em stats */
  stats?:   ItemStats
  /** Descrição do efeito passivo */
  effect?:  string
}

/** Snapshot de equipamentos + maestrias de uma build/rotação */
export interface GearSnapshot {
  items:     EquippedItem[]
  masteries: Mastery[]
}

/**
 * Resultado da análise de upgrade: qual item melhora mais o DPS.
 * Produzido pelo scorer de equipamentos.
 */
export interface ItemUpgradeSuggestion {
  item:        EquippedItem
  slot:        ItemSlot
  dpsDelta:    number   // DPS ganho ao equipar este item
  scorePts:    number   // pontuação ponderada por stat
  reason:      string   // texto explicativo
}

// ─── Calc result ──────────────────────────────────────────────────────────────

export interface DamageResult {
  avgDamage:      number   // dano médio por cast
  minDamage:      number
  maxCritDamage:  number
  critChancePct:  number
  heavyChancePct: number
  missChancePct:  number
  gainPct:        number   // vs baseline (Build 1)
  cycleTime:      number   // max(castEfetivo, CDEfetivo) em segundos
  casts60s:       number   // quantas vezes a skill é castada em 60s
  totalDmg60s:    number   // dano total da skill em 60s
  trueDps:        number   // DPS real = avgDamage / cycleTime
}

// ─── Sensitivity ──────────────────────────────────────────────────────────────

export interface SensitivityEntry {
  attr:     string
  label:    string
  weight:   number   // % contribution to DPS gain
  delta:    number   // the unit increment used
}

// ─── Elasticity ──────────────────────────────────────────────────────────────

export interface ElasticityPoint {
  iter:       number
  test:       string
  label:      string
  avgDamage:  number
  gainPct:    number
  newValue:   number
  stats:      BuildStats
}

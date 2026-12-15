import http from 'node:http'
import { randomUUID } from 'node:crypto'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { z } from 'zod'

import {
  calcResult,
  calcTrueDps,
  calcBreakdown,
  calcSensitivity,
  critChanceFromStat,
  heavyChanceFromStat,
  glancingChanceFromStat,
  missChanceFromStat,
} from '../src/engine/calculator'
import {
  EQUIPMENT_CATALOG,
  EQUIPMENT_BY_UID,
  searchEquipment,
  computeItemSwapDeltas,
  getActiveSetBonuses,
  SLOT_LABELS_PT,
  type EquipmentSlot,
} from '../src/engine/equipmentCatalog'
import {
  MASTERY_WEAPONS_LIST,
  MASTERY_UNIFIED_LIST,
  resolveMasteryWeapon,
} from '../src/engine/masteryCatalog'
import { RUNE_SLOT_DEFS, getRuneOptions } from '../src/engine/runeCatalog'
import {
  SKILL_CORES_CATALOG,
  searchSkillCores,
  VARIABLE_STAT_OPTIONS,
} from '../src/engine/skillCoresCatalog'
import { SKILL_CORE_EFFECTS } from '../src/engine/skillCoreEffects'
import { applyHotDataBundle, type HotDataBundle } from '../src/engine/hotData'
import {
  optimizeTopBisFromArsenal,
  evaluateEquipmentBuild,
  BIS_PRESETS,
  DEFAULT_BIS_WEIGHTS,
  type BisPriorityWeights,
  type BisConstraints,
} from '../src/engine/arsenalOptimizer'
import {
  compareBuildsForUpgrade,
  simulateUpgradeOption,
  type ComparisonMetric,
} from '../src/engine/upgradeAnalysis'
import {
  simulateTimeline60s,
  extractPullFingerprintsFromEncounters,
} from '../src/engine/rotationProfile'
import {
  DEFAULT_STATS,
  type Build,
  type BuildStats,
  type RuneColor,
} from '../src/engine/types'
import equipmentSetsRaw from '../src/data/equipmentSets.json'
import equipmentSourcesRaw from '../src/data/equipmentSources.json'
import consumablesCatalogRaw from '../src/data/consumablesCatalog.json'
import traitResonanceRaw from '../src/data/traitResonanceCatalog.json'

import {
  resolveDataDir,
  readJsonFile,
  loadCharactersState,
  resolveCharacter,
  loadBuildsState,
  saveBuildsState,
  resolveBuild,
} from './dataStore'

function jsonResult(data: unknown) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }],
  }
}

function errorResult(message: string) {
  return {
    isError: true,
    content: [{ type: 'text' as const, text: JSON.stringify({ error: message }) }],
  }
}

const WEAPON_ALIASES: Record<string, string> = {
  crossbow: 'Crossbow', xbow: 'Crossbow', kcrossbow: 'Crossbow', balestra: 'Crossbow', besta: 'Crossbow',
  bow: 'Bow', longbow: 'Bow', kbow: 'Bow', arco: 'Bow', 'arco longo': 'Bow',
  dagger: 'Dagger', daggers: 'Dagger', kdagger: 'Dagger', adaga: 'Dagger', adagas: 'Dagger',
  gauntlet: 'Gauntlet', gauntlets: 'Gauntlet', kgauntlet: 'Gauntlet', manopla: 'Gauntlet', manoplas: 'Gauntlet',
  sword2h: 'Sword2h', greatsword: 'Sword2h', gs: 'Sword2h', ksword2h: 'Sword2h', 'espada larga': 'Sword2h', 'espada grande': 'Sword2h', montante: 'Sword2h',
  sword: 'Sword', sns: 'Sword', ksword: 'Sword', espada: 'Sword', 'espada e escudo': 'Sword', escudo: 'Sword',
  staff: 'Staff', kstaff: 'Staff', cajado: 'Staff', bastao: 'Staff', 'bastão': 'Staff',
  wand: 'Wand', kwand: 'Wand', varinha: 'Wand', livro: 'Wand',
  spear: 'Spear', kspear: 'Spear', lanca: 'Spear', 'lança': 'Spear',
  orb: 'Orb', korb: 'Orb', orbe: 'Orb',
}

function normalizeWeaponCategory(input?: string): string | undefined {
  if (!input) return undefined
  const key = input.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
  return WEAPON_ALIASES[key] ?? WEAPON_ALIASES[input.toLowerCase().trim()] ?? input
}

function inferAttackType(weaponMain?: string, weaponOff?: string): 'melee' | 'ranged' | 'magic' {
  const m = normalizeWeaponCategory(weaponMain)
  const o = normalizeWeaponCategory(weaponOff)
  if (m === 'Crossbow' || m === 'Bow') return 'ranged'
  if (m === 'Staff' || m === 'Wand' || m === 'Orb') return 'magic'
  if (o === 'Crossbow' || o === 'Bow') return 'ranged'
  if (o === 'Staff' || o === 'Wand' || o === 'Orb') return 'magic'
  return 'melee'
}

type BuildFocus = 'balanced' | 'bonusDmg' | 'crit' | 'heavy' | 'attackSpeed' | 'cdr' | 'skillDmgBoost' | 'survivability'

function weightsForFocus(focus: BuildFocus = 'balanced', custom?: Partial<BisPriorityWeights>): Partial<BisPriorityWeights> {
  const base: Partial<BisPriorityWeights> = { ...DEFAULT_BIS_WEIGHTS }
  switch (focus) {
    case 'bonusDmg':
      Object.assign(base, { dps: 75, bonusDmg: 100, attackSpeed: 65, cdr: 45, crit: 35, heavy: 45, skillDmgBoost: 30 })
      break
    case 'crit':
      Object.assign(base, { dps: 85, crit: 100, attackSpeed: 40, cdr: 35, heavy: 45, bonusDmg: 20 })
      break
    case 'heavy':
      Object.assign(base, { dps: 85, heavy: 100, crit: 45, attackSpeed: 40, cdr: 35, bonusDmg: 25 })
      break
    case 'attackSpeed':
      Object.assign(base, { dps: 80, attackSpeed: 100, cdr: 60, bonusDmg: 55, crit: 40, heavy: 40 })
      break
    case 'cdr':
      Object.assign(base, { dps: 80, cdr: 100, attackSpeed: 60, skillDmgBoost: 50, crit: 40, heavy: 40 })
      break
    case 'skillDmgBoost':
      Object.assign(base, { dps: 85, skillDmgBoost: 100, crit: 50, heavy: 55, cdr: 45 })
      break
    case 'survivability':
      Object.assign(base, { dps: 50, hp: 85, endurance: 80, evasion: 70, skillDmgResist: 75, hit: 60 })
      break
  }
  return { ...base, ...(custom ?? {}) }
}

function summarizeBuild(b: Build, activeBuildId: string | null) {
  const res = calcResult(b.stats)
  const critPct = critChanceFromStat(b.stats.critHitChance + (b.stats.bossCritChance || 0), b.stats.targetEndurance) * 100
  const heavyPct = heavyChanceFromStat(b.stats.heavyAttackChance + (b.stats.bossHeavyChance || 0), b.stats.targetHeavyEvasion || 0) * 100
  return {
    id: b.id,
    name: b.name,
    isActive: b.id === activeBuildId,
    weaponCombo: b.weaponCombo ?? null,
    updatedAt: b.updatedAt ?? null,
    equippedCount: b.equippedSlots ? Object.keys(b.equippedSlots).length : 0,
    trueDps: Math.round(calcTrueDps(b.stats)),
    avgDamagePerCast: Math.round(res.avgDamage),
    totalDmg60s: Math.round(res.totalDmg60s),
    critChancePct: Number(critPct.toFixed(2)),
    heavyChancePct: Number(heavyPct.toFixed(2)),
  }
}

function buildHealthDiagnosis(stats: BuildStats) {
  const critStat = stats.critHitChance + (stats.bossCritChance || 0)
  const heavyStat = stats.heavyAttackChance + (stats.bossHeavyChance || 0)
  const critPct = critChanceFromStat(critStat, stats.targetEndurance) * 100
  const heavyPct = heavyChanceFromStat(heavyStat, stats.targetHeavyEvasion || 0) * 100
  const glancingPct = glancingChanceFromStat(critStat, stats.targetEndurance) * 100
  const missPct = missChanceFromStat(stats.hitChance ?? 0, stats.targetEvasion) * 100

  const indicators = [
    {
      key: 'crit',
      label: 'Chance de Crítico',
      valuePct: Number(critPct.toFixed(1)),
      rawStat: critStat,
      status: critPct >= 55 ? 'green' : critPct >= 40 ? 'yellow' : 'red',
      advice: critPct >= 55
        ? 'Excelente taxa de crítico para chefes.'
        : 'Crítico abaixo do ideal — priorize Destreza, traits de Crítico ou bônus de Crítico contra Chefes.',
    },
    {
      key: 'heavy',
      label: 'Ataque Pesado (Dano 2x)',
      valuePct: Number(heavyPct.toFixed(1)),
      rawStat: heavyStat,
      status: heavyPct >= 45 ? 'green' : heavyPct >= 30 ? 'yellow' : 'red',
      advice: heavyPct >= 45
        ? 'Ótima taxa de Ataque Pesado.'
        : 'Ataque Pesado é um dos maiores multiplicadores do jogo — vale priorizar traits/runas de Heavy Attack.',
    },
    {
      key: 'speed',
      label: 'Velocidade & Recarga',
      attackSpeedPct: stats.attackSpeedPct,
      cdrPct: stats.cdrPct,
      status: stats.attackSpeedPct >= 25 && stats.cdrPct >= 25 ? 'green' : (stats.attackSpeedPct >= 15 || stats.cdrPct >= 15) ? 'yellow' : 'red',
      advice: stats.attackSpeedPct >= 25 && stats.cdrPct >= 25
        ? 'Bom ritmo de habilidades e animações.'
        : 'Gargalo de ritmo — aumentar Vel. de Ataque e Recarga (CDR) eleva muito o DPS em lutas de 1 minuto.',
    },
    {
      key: 'accuracy',
      label: 'Acerto vs Esquiva',
      missPct: Number(missPct.toFixed(1)),
      glancingPct: Number(glancingPct.toFixed(1)),
      status: missPct <= 2 && glancingPct <= 2 ? 'green' : missPct <= 10 ? 'yellow' : 'red',
      advice: missPct <= 2 && glancingPct <= 2
        ? 'Sem perda relevante por esquiva ou glancing.'
        : 'Você está perdendo golpes para esquiva/tolerância do alvo — aumente Acerto (Hit) ou Crítico.',
    },
  ]

  const sensitivity = calcSensitivity(stats)
    .slice(0, 5)
    .map(s => ({
      stat: s.attr,
      label: s.label,
      deltaTested: s.delta,
      relativeWeightPct: Number((s.weight ?? 0).toFixed(2)),
    }))

  return {
    summary: {
      trueDps: Math.round(calcTrueDps(stats)),
      avgDamagePerCast: Math.round(calcResult(stats).avgDamage),
      totalDmg60s: Math.round(calcResult(stats).totalDmg60s),
    },
    indicators,
    topStatPriorities: sensitivity,
  }
}

const MCP_SPECIALIST_INSTRUCTIONS = [
  'Você está conectado ao Tier2 Command Lab (Throne and Liberty · Engine v2), o motor oficial de análise de builds, arsenal e logs de combate do jogador.',
  '',
  '=== REGRAS DE OURO DO JOGO (VALIDE SEMPRE ANTES DE RECOMENDAR) ===',
  '1. HEROICOS E NÚCLEOS DE HABILIDADE: 1 Armadura Heroica + 1 Acessório Heroico são OBRIGATÓRIOS na build para habilitar os Núcleos de Habilidade correspondentes. A Arma Heroica é OPCIONAL (várias builds preferem Archboss T2 ou dependem do núcleo da arma). Limite máximo: 1 Heroico por categoria (arma/armadura/acessório).',
  '2. DANO DE ATAQUE PESADO (ID 288): Na ficha do jogo, Dano Pesado começa em 100% (base 2.0x). Ex.: 116% na ficha significa +16% líquido (heavyAttackDmgComp = 16). Nunca confunda 116% com +116% extra.',
  '3. BÔNUS NÃO ACUMULÁVEIS: Sets como Ordem Secreta (+12% Dano Crítico / +14% Dano Pesado) e Conjunto Mortal NÃO acumulam com outros bônus não acumuláveis do mesmo atributo. Núcleos de amplificação de Trovão (Cajado) também não acumulam entre si (prevalece o maior).',
  '4. DOTS DE MALDIÇÃO (VARINHA): Usam dano médio fixo da arma por tick (0% Crítico), mas fazem snapshot oculto de Ataque Pesado no cast (não aparece como Heavy=1 no combat log).',
  '5. SINERGIAS-CHAVE DO META: Arco PvE (Darkseeker/Liberator/Infiltrator) gira em torno de Olho de Ventius (Armadura) + Última Tentativa Nobre / Lofty Last Shot (Arma) — fortíssimo em PvE e penalizado (-90%) em PvP. Em PvP melee/bruiser, Gravação Carmesim e Defesa/Esquiva/Resist. Crítica dominam.',
  '6. CAP DE ATRIBUTOS & CDR: Atributos primários (FOR/DES/SAB/PER/CON) têm teto prático em 130. Velocidade de Recarga (CDR) tem retorno decrescente forte acima de ~110-120%.',
  '',
  '=== PLAYBOOK RECOMENDADO PARA ANÁLISE DE BUILDS ===',
  '1. Comece lendo o estado real do jogador: get_latest_character_snapshot + get_character_arsenal (e list_pull_history se houver log recente).',
  '2. Diagnostique gargalos com diagnose_build_health e liste ganhos grátis com get_quick_wins.',
  '3. Use list_bis_presets para escolher o preset PvE ou PvP certo (36 presets cobrindo todas as combinações populares) e rode optimize_bis_from_arsenal / optimize_bis_global.',
  '4. Ao propor trocas ou compras em Lucent, simule o impacto real com simulate_equipment_swap e entregue uma matriz objetiva: Slot | Atual -> Novo | Ganho % DPS | Prioridade.',
  '5. Para detalhes completos de fórmulas, núcleos e presets, chame get_domain_guide ou leia os resources tier2://rules/game-mechanics e tier2://meta/presets.',
].join('\n')

function buildGameMechanicsGuide() {
  return {
    engineVersion: '2.0.1',
    primaryAttributeCap: 130,
    primaryAttributes: ['STR', 'DEX', 'WIS', 'PER', 'CON'],
    heroicLimits: {
      maxPerCategory: 1,
      categories: ['weapon', 'armor', 'accessory'],
      mandatoryForCoreActivation: ['armor', 'accessory'],
      weaponHeroicOptional: true,
      variableStatLines: { weapon: 2, armor: 3, accessory: 3 },
      critDamageAllowedOnHeroicRolls: false,
      ruleSummary: '1 Armadura Heroica + 1 Acessório Heroico são obrigatórios para ativar Núcleos de Habilidade; Arma Heroica é opcional.',
    },
    heavyAttackDamageRule: {
      snapshotStatId: 288,
      characterSheetBasePct: 100,
      example: '116% na ficha do jogo (snapshot 11600) = +16% líquido (heavyAttackDmgComp = 16.0).',
    },
    curseDotMechanics: {
      canCrit: false,
      damageRoll: 'Usa o dano médio fixo da arma por tick (não rola min-max por tick).',
      heavyAttackSnapshot: 'Aplica snapshot oculto de Ataque Pesado no momento do cast (não aparece como Heavy=1 no TLCombatLog).',
    },
    nonStackingRules: {
      equipmentSets: 'Efeitos marcados como "não acumulável" / "não pode ser aplicado enquanto outro" (ex.: Ordem Secreta, Conjunto Mortal) aplicam apenas o maior valor em critDmgPct e heavyAttackDmgComp.',
      skillCores: 'Núcleos do mesmo nonStackingGroup (ex.: lightning_amp) aplicam apenas o maior multiplicador.',
    },
    keyMetaSynergies: [
      { name: 'Darkseeker / Liberator / Infiltrator (Arco PvE)', cores: ['Olho de Ventius (Armadura)', 'Última Tentativa Nobre / Lofty Last Shot (Arma)'], note: 'Explosão de DPS em PvE (+260% aftershocks em Disparo Decisivo), mas -90% em PvP.' },
      { name: 'Predator (Manopla / Adaga PvE)', cores: ['Pacto Verde-Gris (lutas ≤ 60s)', 'Ambush / Off-Hand'], note: 'Prioridade em DES/SAB, CDR ~110-120% e Off-Hand.' },
      { name: 'Scout (Arco / Balestra PvE)', cores: ['Bônus de Dano + Dano Pesado', 'Cordy / Bellandir / Calanthia'], note: 'Altíssimo escalonamento com multi-hit + Bônus de Dano.' },
      { name: 'PvP Bruiser / Melee (Predator / Mauler / Ravager / Gladiator)', cores: ['Gravação Carmesim'], note: 'Foco em Esquiva / Resistência Crítica / Vida Máxima / Hit.' },
    ],
    damageFormulaV2: 'Skill Damage Boost linear (1 + SDB/1000), Species Damage Boost somado no dano base, Glancing Hit quando Endurance > Crit, Heavy Evasion reduz Heavy Attack, Hit vs Evasion gera Miss, Multi-hit escala Bonus Damage, Skill Cores avaliados por modo (PvE/PvP) e arma equipada.',
    analysisPlaybook: [
      '1. Ler ficha real: get_latest_character_snapshot + get_character_profile',
      '2. Checar arsenal disponível: get_character_arsenal',
      '3. Diagnosticar gargalos e ganhos imediatos: diagnose_build_health + get_quick_wins',
      '4. Selecionar preset adequado (36 opções PvE/PvP): list_bis_presets',
      '5. Otimizar no baú e no global: optimize_bis_from_arsenal + optimize_bis_global',
      '6. Simular cada troca e ranquear por ganho %: simulate_equipment_swap',
    ],
    catalogStats: {
      totalEquipment: EQUIPMENT_CATALOG.length,
      totalSkillCoresCatalog: SKILL_CORES_CATALOG.length,
      modeledSkillCoreEffects: Object.keys(SKILL_CORE_EFFECTS).length,
      totalBisPresets: BIS_PRESETS.length,
    },
  }
}

export function createTier2McpServer(): McpServer {
  try {
    const cachedHotData = readJsonFile<HotDataBundle>(resolveDataDir(), 'hot-data-cache.json')
    if (cachedHotData) applyHotDataBundle(cachedHotData)
  } catch { /* ignora se sem cache OTA */ }

  const server = new McpServer(
    {
      name: 'tier2-command-lab',
      version: '2.0.4',
    },
    {
      instructions: MCP_SPECIALIST_INSTRUCTIONS,
    },
  )

  // ═══════════════════════════════════════════════════════════════════════════
  // GRUPO 1 — CONTA & PERSONAGEM
  // ═══════════════════════════════════════════════════════════════════════════

  server.tool(
    'list_characters',
    'Lista todos os personagens sincronizados na conta do Tier2 Command Lab e indica qual está ativo.',
    {},
    async () => {
      const { characters, activeCharacterId } = loadCharactersState()
      const list = Object.values(characters).map(c => ({
        id: c.id,
        name: c.name,
        isActive: c.id === activeCharacterId,
        arsenalCount: Object.keys(c.ownedEquipment || {}).length,
        masteryPresets: c.masteryPresets?.length ?? 0,
        artifactPresets: c.artifactPresets?.length ?? 0,
        runePresets: c.runePresets?.length ?? 0,
        combatProfiles: c.combatProfiles?.length ?? 0,
        equipSets: c.equipSets?.length ?? 0,
      }))
      return jsonResult({ dataDir: resolveDataDir(), activeCharacterId, total: list.length, characters: list })
    },
  )

  server.tool(
    'get_character_profile',
    'Retorna o perfil completo de um personagem (camada base, presets de maestria/runa/artefato, perfis de combate e resumo do arsenal).',
    { character: z.string().optional().describe('ID ou nome do personagem (opcional; usa o ativo se omitido)') },
    async ({ character }) => {
      const ch = resolveCharacter(character)
      if (!ch) return errorResult('Nenhum personagem encontrado. Sincronize a conta no Tier2 Command Lab primeiro.')
      return jsonResult({
        id: ch.id,
        name: ch.name,
        arsenalCount: Object.keys(ch.ownedEquipment || {}).length,
        baseLayer: ch.baseLayer ?? null,
        activeMasteryPresetId: ch.activeMasteryPresetId ?? null,
        masteryPresets: (ch.masteryPresets ?? []).map(p => ({ id: p.id, name: p.name, weapons: Object.keys(p.weapons || {}) })),
        activeArtifactPresetId: ch.activeArtifactPresetId ?? null,
        artifactPresets: (ch.artifactPresets ?? []).map(p => ({ id: p.id, name: p.name })),
        activeRunePresetId: ch.activeRunePresetId ?? null,
        runePresets: (ch.runePresets ?? []).map(p => ({ id: p.id, name: p.name })),
        combatProfiles: (ch.combatProfiles ?? []).map(cp => ({
          id: cp.id,
          name: cp.name,
          equipSetIndex: cp.equipSetIndex,
          masteryPresetId: cp.masteryPresetId,
        })),
        equipSets: (ch.equipSets ?? []).map(es => ({
          index: es.index,
          name: es.name,
          equippedCount: Object.keys(es.equippedSlots || {}).length,
          equippedSlots: es.equippedSlots,
        })),
      })
    },
  )

  server.tool(
    'get_character_arsenal',
    'Lista os equipamentos possuídos pelo personagem (equipados, bolsa e armazém), com traits reais e rolls heroicos.',
    {
      character: z.string().optional().describe('ID ou nome do personagem'),
      slot: z.string().optional().describe('Filtrar por slot (weaponMain, head, chest, hands, legs, feet, cloak, necklace, bracelet, ring1, belt, earring, brooch)'),
      rarity: z.string().optional().describe('Filtrar por raridade (kAAA=Heroico, kAA=Épico II, kA=Épico, kB=Raro)'),
      query: z.string().optional().describe('Busca por nome do item (PT ou EN)'),
      limit: z.number().int().min(1).max(200).optional().default(50),
    },
    async ({ character, slot, rarity, query, limit }) => {
      const ch = resolveCharacter(character)
      if (!ch) return errorResult('Nenhum personagem encontrado.')
      const q = query?.toLowerCase().trim()
      const items = Object.entries(ch.ownedEquipment || {})
        .map(([uidStr, meta]) => {
          const uid = Number(uidStr)
          const cat = EQUIPMENT_BY_UID.get(uid)
          return {
            uid,
            namePt: cat?.namePt ?? `Item #${uid}`,
            nameEn: cat?.nameEn ?? '',
            slot: cat?.slot ?? 'unknown',
            slotLabel: cat ? SLOT_LABELS_PT[cat.slot] : 'Desconhecido',
            rarity: cat?.rarity ?? 'unknown',
            tier: cat?.tier ?? null,
            weaponCategory: cat?.weaponCategory ?? null,
            setNamePt: cat?.setNamePt ?? null,
            traits: meta.traits ?? [],
            extraStats: meta.extraStats ?? [],
            notes: meta.notes ?? null,
          }
        })
        .filter(item => (!slot || item.slot === slot))
        .filter(item => (!rarity || item.rarity === rarity))
        .filter(item => (!q || item.namePt.toLowerCase().includes(q) || item.nameEn.toLowerCase().includes(q)))
      return jsonResult({
        character: ch.name,
        totalMatching: items.length,
        items: items.slice(0, limit),
      })
    },
  )

  server.tool(
    'get_character_layers',
    'Retorna as camadas detalhadas de um personagem: Base zerada, Maestrias completas, Artefatos, Runas e Conjuntos de Núcleos.',
    { character: z.string().optional() },
    async ({ character }) => {
      const ch = resolveCharacter(character)
      if (!ch) return errorResult('Nenhum personagem encontrado.')
      return jsonResult({
        character: ch.name,
        baseLayer: ch.baseLayer ?? null,
        masteryPresets: ch.masteryPresets ?? [],
        artifactPresets: ch.artifactPresets ?? [],
        runePresets: ch.runePresets ?? [],
        skillCoreSets: ch.skillCoreSets ?? [],
      })
    },
  )

  server.tool(
    'get_latest_character_snapshot',
    'Retorna a última ficha real do personagem capturada diretamente dos pacotes do jogo.',
    {},
    async () => {
      const snapshots = readJsonFile<any>('character-snapshots.json', null)
      if (!snapshots) return errorResult('Nenhuma ficha capturada por pacotes encontrada ainda.')
      return jsonResult(snapshots)
    },
  )

  // ═══════════════════════════════════════════════════════════════════════════
  // GRUPO 2 — CATÁLOGOS DATAMINED OFICIAIS
  // ═══════════════════════════════════════════════════════════════════════════

  server.tool(
    'search_equipment',
    'Pesquisa nos 1.401 equipamentos oficiais de Throne and Liberty (datamine) por nome, slot, raridade ou categoria de arma.',
    {
      query: z.string().optional().describe('Nome do item em PT-BR ou EN'),
      slot: z.string().optional().describe('Slot do equipamento (weaponMain, weaponOff, head, chest, hands, legs, feet, cloak, necklace, bracelet, ring1, belt, earring, brooch)'),
      rarity: z.string().optional().describe('Raridade (kAAA, kAA, kA, kB)'),
      weaponCategory: z.string().optional().describe('Categoria da arma (Dagger, Gauntlet, Greatsword, Crossbow, Longbow, Staff, Wand, Spear, Sword, Orb)'),
      onlyOwned: z.boolean().optional().default(false).describe('Se true, filtra apenas itens que o personagem ativo possui'),
      limit: z.number().int().min(1).max(100).optional().default(25),
    },
    async ({ query, slot, rarity, weaponCategory, onlyOwned, limit }) => {
      const ch = onlyOwned ? resolveCharacter() : null
      const ownedSet = ch ? new Set(Object.keys(ch.ownedEquipment || {}).map(Number)) : null
      let items = searchEquipment(query ?? '', {
        slot: slot as EquipmentSlot | undefined,
        limit: onlyOwned ? 500 : limit,
      })
      if (rarity) items = items.filter(i => i.rarity === rarity)
      if (weaponCategory) {
        const wc = weaponCategory.toLowerCase()
        items = items.filter(i => (i.weaponCategory ?? '').toLowerCase().includes(wc))
      }
      if (ownedSet) items = items.filter(i => ownedSet.has(i.uid))
      return jsonResult({
        total: items.length,
        items: items.slice(0, limit).map(i => ({
          uid: i.uid,
          namePt: i.namePt,
          nameEn: i.nameEn,
          slot: i.slot,
          rarity: i.rarity,
          tier: i.tier,
          weaponCategory: i.weaponCategory ?? null,
          setNamePt: i.setNamePt ?? null,
          stats: i.stats,
          attrs: i.attrs ?? null,
        })),
      })
    },
  )

  server.tool(
    'get_equipment_details',
    'Retorna todos os detalhes técnicos de um equipamento pelo UID oficial (stats, atributos, set, traits e se o jogador já possui).',
    { uid: z.number().int().describe('UID oficial do equipamento') },
    async ({ uid }) => {
      const item = EQUIPMENT_BY_UID.get(uid)
      if (!item) return errorResult(`Equipamento UID ${uid} não encontrado no catálogo.`)
      const ch = resolveCharacter()
      const ownedMeta = ch?.ownedEquipment?.[uid] ?? null
      const sourceInfo = (equipmentSourcesRaw as any)?.byUid?.[String(uid)] ?? null
      const resonanceInfo = (traitResonanceRaw as any)?.byUid?.[String(uid)] ?? null
      return jsonResult({
        ...item,
        ownedByActiveCharacter: Boolean(ownedMeta),
        ownedMeta,
        obtainment: sourceInfo,
        traitResonance: resonanceInfo,
      })
    },
  )

  server.tool(
    'list_equipment_sets',
    'Lista todos os conjuntos de equipamentos (sets T1–T4) e seus bônus de 2 e 4 peças.',
    { query: z.string().optional().describe('Filtro opcional por nome do conjunto') },
    async ({ query }) => {
      const sets = Array.isArray(equipmentSetsRaw)
        ? equipmentSetsRaw
        : Object.values(equipmentSetsRaw as Record<string, any>)
      const q = query?.toLowerCase().trim()
      const filtered = q
        ? sets.filter((s: any) => JSON.stringify(s).toLowerCase().includes(q))
        : sets
      return jsonResult({ total: filtered.length, sets: filtered.slice(0, 60) })
    },
  )

  server.tool(
    'search_runes',
    'Consulta opções oficiais de runas e sinergias disponíveis por categoria de slot e cor.',
    {
      category: z.string().optional().describe('Categoria do slot (Weapon, Necklace, Bracelet, Ring, Belt, Earring, Brooch)'),
      color: z.enum(['attack', 'defense', 'support']).optional(),
    },
    async ({ category, color }) => {
      if (category && color) {
        return jsonResult({ category, color, options: getRuneOptions(category, color as RuneColor) })
      }
      return jsonResult({ slots: RUNE_SLOT_DEFS })
    },
  )

  server.tool(
    'search_masteries',
    'Consulta armas, nós de Maestria de Arma e Maestria Geral Unificada (Potencial) do catálogo oficial.',
    { weapon: z.string().optional().describe('Nome ou chave da arma (ex.: Dagger, Gauntlet, Staff). Omita para listar todas as armas e unificadas.') },
    async ({ weapon }) => {
      if (weapon) {
        const w = resolveMasteryWeapon(weapon)
        if (!w) return errorResult(`Arma de maestria "${weapon}" não encontrada.`)
        return jsonResult(w)
      }
      return jsonResult({
        weapons: MASTERY_WEAPONS_LIST.map(w => ({ key: w.key, namePt: w.namePt, nameEn: w.nameEn, nodesCount: w.nodes.length })),
        unifiedCount: MASTERY_UNIFIED_LIST.length,
        unified: MASTERY_UNIFIED_LIST.slice(0, 40),
      })
    },
  )

  server.tool(
    'search_skill_cores',
    'Pesquisa Núcleos de Habilidade Heroicos (Arma, Armadura, Acessório) e lista as opções oficiais de rolls variáveis Heroicos.',
    {
      query: z.string().optional(),
      category: z.enum(['weapon', 'armor', 'accessory']).optional(),
    },
    async ({ query, category }) => {
      const results = query
        ? searchSkillCores(query, category)
        : SKILL_CORES_CATALOG.filter(c => !category || c.category === category)
      return jsonResult({
        total: results.length,
        cores: results.slice(0, 50),
        variableStatOptions: VARIABLE_STAT_OPTIONS,
      })
    },
  )

  server.tool(
    'get_equipment_sources',
    'Responde onde dropar ou se é possível craftar qualquer equipamento (Chefe Mundial, Masmorra, Raid de Guilda, Abismo ou Craft) pelo UID ou nome.',
    {
      uid: z.number().int().optional().describe('UID oficial do equipamento'),
      query: z.string().optional().describe('Nome do equipamento em PT-BR ou EN (se não souber o UID)'),
    },
    async ({ uid, query }) => {
      const sourcesMap = ((equipmentSourcesRaw as any)?.byUid ?? {}) as Record<string, any>
      if (uid) {
        const item = EQUIPMENT_BY_UID.get(uid)
        if (!item) return errorResult(`Equipamento UID ${uid} não encontrado.`)
        return jsonResult({
          uid,
          namePt: item.namePt,
          nameEn: item.nameEn,
          obtainment: sourcesMap[String(uid)] ?? { craftable: false, sources: [], dropsFrom: [] },
        })
      }
      if (!query) return errorResult('Informe uid ou query (nome do item).')
      const matches = searchEquipment(query, { limit: 10 })
      return jsonResult({
        total: matches.length,
        items: matches.map(m => ({
          uid: m.uid,
          namePt: m.namePt,
          slot: m.slot,
          obtainment: sourcesMap[String(m.uid)] ?? { craftable: false, sources: [], dropsFrom: [] },
        })),
      })
    },
  )

  server.tool(
    'search_consumables',
    'Pesquisa comidas oficiais de culinária, elixires e remédios do Throne and Liberty com nome PT-BR/EN e descrição dos efeitos.',
    {
      query: z.string().optional().describe('Busca por nome ou efeito (ex.: Banquete, Crítico, Pesado, Chefe)'),
      category: z.enum(['food', 'elixir', 'remedy']).optional(),
      limit: z.number().int().min(1).max(100).optional().default(30),
    },
    async ({ query, category, limit }) => {
      const all = ((consumablesCatalogRaw as any)?.items ?? []) as Array<any>
      const q = query?.toLowerCase().trim()
      const filtered = all
        .filter(i => !category || i.category === category)
        .filter(i => !q || `${i.namePt} ${i.nameEn} ${i.descriptionPt}`.toLowerCase().includes(q))
      return jsonResult({ total: filtered.length, items: filtered.slice(0, limit) })
    },
  )

  server.tool(
    'list_trait_resonances',
    'Consulta os custos e grupos oficiais de Ressonância de Trait por slot ou por equipamento (UID).',
    {
      uid: z.number().int().optional().describe('UID específico de um equipamento'),
      slot: z.string().optional().describe('Slot opcional (weapon, head, chest, hands, legs, feet, cloak, necklace, bracelet, ring, belt, earring, brooch)'),
    },
    async ({ uid, slot }) => {
      const resData = traitResonanceRaw as any
      if (uid) {
        const item = EQUIPMENT_BY_UID.get(uid)
        return jsonResult({
          uid,
          namePt: item?.namePt ?? `#${uid}`,
          resonance: resData?.byUid?.[String(uid)] ?? null,
        })
      }
      if (slot) {
        return jsonResult({ slot, summary: resData?.bySlot?.[slot] ?? null })
      }
      return jsonResult({ totalMapped: resData?.totalMapped ?? 0, bySlot: resData?.bySlot ?? {} })
    },
  )

  // ═══════════════════════════════════════════════════════════════════════════
  // GRUPO 3 — MOTOR DE CÁLCULO (ENGINE V2)
  // ═══════════════════════════════════════════════════════════════════════════

  server.tool(
    'calculate_dps',
    'Executa a Engine de Dano v2 (SDB linear, Species no dano base, Glancing, Heavy Evasion, Hit vs Esquiva, Off-Hand, Multi-hit) para uma build salva ou stats customizados.',
    {
      build: z.string().optional().describe('ID ou nome da build salva (usa a ativa se omitido)'),
      statsOverrides: z.record(z.number()).optional().describe('Sobrescritas numéricas opcionais de BuildStats (ex.: { critHitChance: 2200, heavyAttackChance: 1100 })'),
    },
    async ({ build, statsOverrides }) => {
      const b = resolveBuild(build)
      const stats: BuildStats = {
        ...(b?.stats ?? DEFAULT_STATS),
        ...(statsOverrides as Partial<BuildStats> | undefined),
      }
      const res = calcResult(stats)
      const breakdown = calcBreakdown(stats)
      return jsonResult({
        sourceBuild: b ? { id: b.id, name: b.name } : 'DEFAULT_STATS',
        trueDps: Math.round(calcTrueDps(stats)),
        result: res,
        effectiveRates: {
          critChancePct: Number((critChanceFromStat(stats.critHitChance + (stats.bossCritChance || 0), stats.targetEndurance) * 100).toFixed(2)),
          heavyChancePct: Number((heavyChanceFromStat(stats.heavyAttackChance + (stats.bossHeavyChance || 0), stats.targetHeavyEvasion || 0) * 100).toFixed(2)),
          glancingChancePct: Number((glancingChanceFromStat(stats.critHitChance + (stats.bossCritChance || 0), stats.targetEndurance) * 100).toFixed(2)),
          missChancePct: Number((missChanceFromStat(stats.hitChance ?? 0, stats.targetEvasion) * 100).toFixed(2)),
        },
        breakdown,
      })
    },
  )

  server.tool(
    'calculate_stat_sensitivity',
    'Calcula o retorno marginal (% de ganho de DPS) ao aumentar cada atributo da build, revelando exatamente onde investir primeiro.',
    { build: z.string().optional().describe('ID ou nome da build (usa a ativa se omitido)') },
    async ({ build }) => {
      const b = resolveBuild(build)
      if (!b) return errorResult('Nenhuma build salva encontrada.')
      const ranked = calcSensitivity(b.stats)
      return jsonResult({ build: { id: b.id, name: b.name }, trueDps: Math.round(calcTrueDps(b.stats)), sensitivity: ranked })
    },
  )

  server.tool(
    'simulate_equipment_swap',
    'Simula trocar um equipamento por outro (por UID) em uma build e retorna o delta exato de DPS Real, Dano/Cast, Crítico, Heavy e stats.',
    {
      build: z.string().optional().describe('ID ou nome da build base'),
      currentUid: z.number().int().describe('UID do equipamento atual'),
      candidateUid: z.number().int().describe('UID do equipamento candidato'),
      metric: z.enum(['trueDps', 'avgDamage', 'totalDmg60s']).optional().default('trueDps'),
    },
    async ({ build, currentUid, candidateUid, metric }) => {
      const b = resolveBuild(build)
      if (!b) return errorResult('Nenhuma build salva encontrada.')
      const curr = EQUIPMENT_BY_UID.get(currentUid)
      const cand = EQUIPMENT_BY_UID.get(candidateUid)
      if (!curr) return errorResult(`Equipamento atual UID ${currentUid} não encontrado.`)
      if (!cand) return errorResult(`Equipamento candidato UID ${candidateUid} não encontrado.`)
      const deltas = computeItemSwapDeltas(curr, cand)
      const sim = simulateUpgradeOption(b.stats, `${curr.namePt} → ${cand.namePt}`, deltas)
      return jsonResult({
        build: b.name,
        swap: { from: curr.namePt, to: cand.namePt },
        statDeltas: deltas,
        simulation: sim,
      })
    },
  )

  server.tool(
    'simulate_rotation_profile',
    'Executa a simulação de linha do tempo de 60 segundos (skills, procs, CDR, Attack Speed e Off-Hand) para uma build.',
    {
      build: z.string().optional(),
      durationSec: z.number().min(10).max(300).optional().default(60),
    },
    async ({ build, durationSec }) => {
      const b = resolveBuild(build)
      if (!b) return errorResult('Nenhuma build salva encontrada.')
      const sim = simulateTimeline60s(b.stats, { durationSec })
      return jsonResult({ build: b.name, durationSec, simulation: sim })
    },
  )

  server.tool(
    'evaluate_equipment_set',
    'Avalia uma combinação específica de equipamentos (mapa slot -> UID) com bônus de set, cap 130 nos 5 atributos e DPS resultante.',
    {
      equippedSlots: z.record(z.number().int()).describe('Mapa slot -> UID (ex.: { weaponMain: 123, chest: 456 })'),
      character: z.string().optional(),
      attackType: z.enum(['melee', 'ranged', 'magic']).optional().default('melee'),
    },
    async ({ equippedSlots, character, attackType }) => {
      const ch = resolveCharacter(character)
      const baseBuild = resolveBuild()
      const res = evaluateEquipmentBuild(equippedSlots, {
        ownedEquipment: ch?.ownedEquipment ?? {},
        attackType,
        baseBuild,
        baseLayer: ch?.baseLayer ?? null,
      })
      return jsonResult({
        activeSets: getActiveSetBonuses(equippedSlots),
        trueDps: Math.round(res.trueDps),
        score: res.score,
        attrs: res.attrs,
        stats: res.stats,
        defense: res.defense,
      })
    },
  )

  // ═══════════════════════════════════════════════════════════════════════════
  // GRUPO 4 — OTIMIZADOR BiS, COMPARADOR & COACH
  // ═══════════════════════════════════════════════════════════════════════════

  server.tool(
    'design_build_from_scratch',
    'Monta uma build completa do zero para qualquer combinação de armas e foco (ex.: "balestra e arco focada em bonus damage"): escolhe os 15 equipamentos ideais, distribui os 59 pontos de atributo (cap 130), calcula DPS Real / Crítico / Heavy / Bonus Damage na Engine v2, indica onde dropar/craftar cada item e opcionalmente já salva a build no app.',
    {
      weaponMain: z.string().describe('Arma principal em PT-BR ou EN (ex.: "balestra", "Crossbow", "manopla", "cajado")'),
      weaponOff: z.string().describe('Arma secundária em PT-BR ou EN (ex.: "arco", "Bow", "adaga", "varinha")'),
      focus: z.enum(['balanced', 'bonusDmg', 'crit', 'heavy', 'attackSpeed', 'cdr', 'skillDmgBoost', 'survivability']).optional().default('balanced').describe('Foco principal da build'),
      attackType: z.enum(['melee', 'ranged', 'magic']).optional().describe('Opcional — inferido automaticamente das armas se omitido'),
      poolMode: z.enum(['all', 'owned']).optional().default('all').describe('"all" = todos os 1.320 itens do jogo; "owned" = apenas o arsenal do jogador'),
      character: z.string().optional().describe('Personagem opcional para marcar itens já possuídos no baú'),
      constraints: z.record(z.number()).optional().describe('Metas mínimas opcionais (ex.: { minHit: 1200, minCrit: 1800, minHeavy: 800 })'),
      topN: z.number().int().min(1).max(3).optional().default(3),
      saveTop1AsName: z.string().optional().describe('Se informado, salva automaticamente a melhor build (#1) dentro do Tier2 Command Lab com este nome'),
    },
    async ({ weaponMain, weaponOff, focus, attackType, poolMode, character, constraints, topN, saveTop1AsName }) => {
      const wMain = normalizeWeaponCategory(weaponMain)
      const wOff = normalizeWeaponCategory(weaponOff)
      const atkType = attackType ?? inferAttackType(wMain, wOff)
      const ch = resolveCharacter(character)
      const owned = ch?.ownedEquipment ?? {}
      const weights = weightsForFocus(focus as BuildFocus)

      const results = optimizeTopBisFromArsenal({
        ownedEquipment: owned,
        poolMode,
        attackType: atkType,
        weaponMainCategory: wMain,
        weaponOffCategory: wOff,
        shortFight60s: true,
        weights,
        constraints: constraints as BisConstraints | undefined,
        baseLayer: ch?.baseLayer ?? null,
      }, topN)

      if (!results.length) {
        return errorResult(`Não foi possível montar combinações para ${wMain} + ${wOff} no modo ${poolMode}.`)
      }

      const sourcesMap = ((equipmentSourcesRaw as any)?.byUid ?? {}) as Record<string, any>
      const formatted = results.map((r, idx) => {
        const stats = r.stats
        const critPct = critChanceFromStat(stats.critHitChance + (stats.bossCritChance || 0), stats.targetEndurance) * 100
        const heavyPct = heavyChanceFromStat(stats.heavyAttackChance + (stats.bossHeavyChance || 0), stats.targetHeavyEvasion || 0) * 100
        const resCalc = calcResult(stats)
        const sim60 = simulateTimeline60s(stats, { durationSec: 60 })
        return {
          rank: idx + 1,
          summary: {
            trueDps: Math.round(r.trueDps),
            avgDamagePerCast: Math.round(resCalc.avgDamage),
            totalDmg60s: Math.round(sim60.totalDmg60s || resCalc.totalDmg60s),
            effectiveDps60s: Math.round((sim60.totalDmg60s || resCalc.totalDmg60s) / 60),
            score: Number(r.score.toFixed(1)),
          },
          keyStats: {
            bonusDmg: Math.round(stats.bonusDmg),
            critHitChance: Math.round(stats.critHitChance),
            bossCritChance: Math.round(stats.bossCritChance || 0),
            critChancePct: Number(critPct.toFixed(1)),
            critDmgPct: Number(stats.critDmgPct.toFixed(1)),
            heavyAttackChance: Math.round(stats.heavyAttackChance),
            bossHeavyChance: Math.round(stats.bossHeavyChance || 0),
            heavyChancePct: Number(heavyPct.toFixed(1)),
            heavyAttackDmgComp: Number(stats.heavyAttackDmgComp.toFixed(1)),
            skillDmgBoost: Math.round(stats.skillDmgBoost),
            attackSpeedPct: Number(stats.attackSpeedPct.toFixed(1)),
            cdrPct: Number(stats.cdrPct.toFixed(1)),
            minWeaponDmg: Math.round(stats.minWeaponDmg),
            maxWeaponDmg: Math.round(stats.maxWeaponDmg),
          },
          attributesDistribution: r.attrs,
          defense: r.defense,
          activeSets: getActiveSetBonuses(r.equippedSlots),
          items: Object.entries(r.equippedSlots).map(([slot, uid]) => {
            const cat = EQUIPMENT_BY_UID.get(uid)
            const src = sourcesMap[String(uid)] ?? null
            return {
              slot,
              slotPt: cat ? SLOT_LABELS_PT[cat.slot] : slot,
              uid,
              namePt: cat?.namePt ?? `#${uid}`,
              grade: cat?.grade ?? '',
              setNamePt: cat?.setNamePt ?? null,
              status: owned[uid] ? 'JA_POSSUI' : 'FARMAR',
              obtainment: src ? {
                craftable: src.craftable,
                sources: src.sources,
              } : null,
            }
          }),
        }
      })

      let savedBuildId: string | null = null
      if (saveTop1AsName && results[0]) {
        const state = loadBuildsState()
        const now = new Date().toISOString()
        const id = `mcp-${randomUUID().slice(0, 8)}`
        const top1 = results[0]
        state.builds[id] = {
          id,
          name: saveTop1AsName,
          weaponCombo: `${wMain} + ${wOff}`,
          notes: `Montada via MCP (foco: ${focus}, tipo: ${atkType})`,
          createdAt: now,
          updatedAt: now,
          stats: top1.stats,
          equippedSlots: top1.equippedSlots,
          slotExtraStats: top1.slotExtraStats,
          skillCores: top1.skillCores,
        }
        saveBuildsState(state)
        savedBuildId = id
      }

      const foods = (((consumablesCatalogRaw as any)?.items ?? []) as Array<any>)
        .filter(f => f.category === 'food')
        .filter(f => /dano|cr[ií]tico|pesado|chefe|ataque|banquete/i.test(`${f.namePt} ${f.descriptionPt}`))
        .slice(0, 5)
        .map(f => ({ namePt: f.namePt, descriptionPt: f.descriptionPt }))

      return jsonResult({
        request: { weaponMain: wMain, weaponOff: wOff, attackType: atkType, focus, poolMode },
        savedBuildId,
        topBuilds: formatted,
        suggestedFoods: foods,
      })
    },
  )

  server.tool(
    'optimize_bis_from_arsenal',
    'Calcula as melhores combinações BiS usando APENAS os equipamentos que o personagem já possui na bolsa/armazém/equipados.',
    {
      character: z.string().optional(),
      attackType: z.enum(['melee', 'ranged', 'magic']).optional().default('melee'),
      weaponMainCategory: z.string().optional().describe('Ex.: Gauntlet, Dagger, Staff, Crossbow, Longbow, Greatsword, Spear, Wand, Sword, Orb'),
      weaponOffCategory: z.string().optional(),
      presetId: z.string().optional().describe(`Preset de prioridades opcional: ${BIS_PRESETS.map(p => p.id).join(', ')}`),
      topN: z.number().int().min(1).max(5).optional().default(3),
    },
    async ({ character, attackType, weaponMainCategory, weaponOffCategory, presetId, topN }) => {
      const ch = resolveCharacter(character)
      if (!ch || !Object.keys(ch.ownedEquipment || {}).length) {
        return errorResult('Personagem sem equipamentos no Arsenal. Sincronize a conta no login primeiro.')
      }
      const preset = presetId ? BIS_PRESETS.find(p => p.id === presetId) : undefined
      const baseBuild = resolveBuild()
      const results = optimizeTopBisFromArsenal({
        ownedEquipment: ch.ownedEquipment,
        poolMode: 'owned',
        attackType: attackType ?? inferAttackType(weaponMainCategory, weaponOffCategory),
        weaponMainCategory: normalizeWeaponCategory(weaponMainCategory),
        weaponOffCategory: normalizeWeaponCategory(weaponOffCategory),
        weights: preset?.weights,
        constraints: preset?.constraints,
        baseBuild,
        baseLayer: ch.baseLayer ?? null,
      }, topN)
      return jsonResult({
        character: ch.name,
        poolMode: 'owned',
        arsenalSize: Object.keys(ch.ownedEquipment).length,
        topCombinations: results.map((r, idx) => ({
          rank: idx + 1,
          trueDps: Math.round(r.trueDps),
          score: Number(r.score.toFixed(1)),
          attrs: r.attrs,
          activeSets: getActiveSetBonuses(r.equippedSlots),
          items: Object.entries(r.equippedSlots).map(([slot, uid]) => ({
            slot,
            uid,
            namePt: EQUIPMENT_BY_UID.get(uid)?.namePt ?? `#${uid}`,
            rarity: EQUIPMENT_BY_UID.get(uid)?.rarity ?? 'unknown',
          })),
        })),
      })
    },
  )

  server.tool(
    'optimize_bis_global',
    'Calcula o BiS global considerando TODOS os equipamentos do jogo (Épico II e Heroicos), marcando quais peças o jogador já tem e quais precisa farmar.',
    {
      character: z.string().optional(),
      attackType: z.enum(['melee', 'ranged', 'magic']).optional().default('melee'),
      weaponMainCategory: z.string().optional(),
      weaponOffCategory: z.string().optional(),
      presetId: z.string().optional(),
      topN: z.number().int().min(1).max(3).optional().default(3),
    },
    async ({ character, attackType, weaponMainCategory, weaponOffCategory, presetId, topN }) => {
      const ch = resolveCharacter(character)
      const owned = ch?.ownedEquipment ?? {}
      const preset = presetId ? BIS_PRESETS.find(p => p.id === presetId) : undefined
      const baseBuild = resolveBuild()
      const results = optimizeTopBisFromArsenal({
        ownedEquipment: owned,
        poolMode: 'all',
        attackType: attackType ?? inferAttackType(weaponMainCategory, weaponOffCategory),
        weaponMainCategory: normalizeWeaponCategory(weaponMainCategory),
        weaponOffCategory: normalizeWeaponCategory(weaponOffCategory),
        weights: preset?.weights,
        constraints: preset?.constraints,
        baseBuild,
        baseLayer: ch?.baseLayer ?? null,
      }, topN)
      return jsonResult({
        character: ch?.name ?? 'Genérico',
        poolMode: 'all',
        topCombinations: results.map((r, idx) => ({
          rank: idx + 1,
          trueDps: Math.round(r.trueDps),
          score: Number(r.score.toFixed(1)),
          attrs: r.attrs,
          activeSets: getActiveSetBonuses(r.equippedSlots),
          items: Object.entries(r.equippedSlots).map(([slot, uid]) => ({
            slot,
            uid,
            namePt: EQUIPMENT_BY_UID.get(uid)?.namePt ?? `#${uid}`,
            rarity: EQUIPMENT_BY_UID.get(uid)?.rarity ?? 'unknown',
            status: owned[uid] ? 'JA_POSSUI' : 'FARMAR',
            obtainment: owned[uid] ? undefined : ((equipmentSourcesRaw as any)?.byUid?.[String(uid)] ?? null),
          })),
        })),
      })
    },
  )

  server.tool(
    'compare_builds',
    'Compara uma build base contra uma ou mais builds candidatas na mesma régua (com equalização de alvo/skill, veredito de upgrade, ganhos e trade-offs).',
    {
      baseBuild: z.string().describe('ID ou nome da build base'),
      candidateBuilds: z.array(z.string()).min(1).max(6).describe('Lista de IDs ou nomes das builds candidatas'),
      metric: z.enum(['trueDps', 'avgDamage', 'totalDmg60s']).optional().default('trueDps'),
      equalizeContext: z.boolean().optional().default(true),
    },
    async ({ baseBuild, candidateBuilds, metric, equalizeContext }) => {
      const base = resolveBuild(baseBuild)
      if (!base) return errorResult(`Build base "${baseBuild}" não encontrada.`)
      const comparisons = candidateBuilds.map(cRef => {
        const cand = resolveBuild(cRef)
        if (!cand) return { candidate: cRef, error: 'Build não encontrada' }
        return {
          candidate: { id: cand.id, name: cand.name },
          comparison: compareBuildsForUpgrade(base, cand, metric as ComparisonMetric, equalizeContext),
        }
      })
      return jsonResult({ base: { id: base.id, name: base.name }, metric, equalizeContext, comparisons })
    },
  )

  server.tool(
    'diagnose_build_health',
    'Gera o diagnóstico completo em linguagem humana (Semáforo da Build: Crítico, Ataque Pesado, Vel./Recarga, Acerto + Top 5 prioridades de atributos).',
    { build: z.string().optional() },
    async ({ build }) => {
      const b = resolveBuild(build)
      if (!b) return errorResult('Nenhuma build salva encontrada.')
      return jsonResult({ build: { id: b.id, name: b.name }, ...buildHealthDiagnosis(b.stats) })
    },
  )

  server.tool(
    'get_quick_wins',
    'Calcula as "Vitórias Rápidas" para o jogador: melhores trocas grátis usando itens já existentes no Arsenal + atributos com maior retorno imediato.',
    {
      character: z.string().optional(),
      build: z.string().optional(),
      attackType: z.enum(['melee', 'ranged', 'magic']).optional().default('melee'),
    },
    async ({ character, build, attackType }) => {
      const ch = resolveCharacter(character)
      const b = resolveBuild(build)
      if (!b) return errorResult('Nenhuma build ativa encontrada.')
      const diagnosis = buildHealthDiagnosis(b.stats)
      const freeSwaps: Array<{ slot: string; from: string; to: string; dpsDeltaPct: number }> = []
      if (ch && b.equippedSlots) {
        const ownedUids = Object.keys(ch.ownedEquipment || {}).map(Number)
        for (const [slot, currUid] of Object.entries(b.equippedSlots)) {
          const curr = EQUIPMENT_BY_UID.get(currUid)
          if (!curr) continue
          for (const candUid of ownedUids) {
            if (candUid === currUid) continue
            const cand = EQUIPMENT_BY_UID.get(candUid)
            if (!cand || cand.slot !== curr.slot) continue
            if (curr.weaponCategory && cand.weaponCategory && curr.weaponCategory !== cand.weaponCategory) continue
            const deltas = computeItemSwapDeltas(curr, cand)
            const sim = simulateUpgradeOption(b.stats, deltas, 'trueDps')
            if (sim.deltaPct > 0.4) {
              freeSwaps.push({
                slot,
                from: curr.namePt,
                to: cand.namePt,
                dpsDeltaPct: Number(sim.deltaPct.toFixed(2)),
              })
            }
          }
        }
      }
      freeSwaps.sort((a, c) => c.dpsDeltaPct - a.dpsDeltaPct)
      return jsonResult({
        character: ch?.name ?? null,
        build: b.name,
        attackType,
        currentTrueDps: diagnosis.summary.trueDps,
        freeArsenalSwaps: freeSwaps.slice(0, 5),
        topStatPriorities: diagnosis.topStatPriorities.slice(0, 3),
        healthIndicators: diagnosis.indicators,
      })
    },
  )

  // ═══════════════════════════════════════════════════════════════════════════
  // GRUPO 5 — GESTÃO DE BUILDS (LEITURA + ESCRITA)
  // ═══════════════════════════════════════════════════════════════════════════

  server.tool(
    'list_builds',
    'Lista todas as builds salvas no Tier2 Command Lab com DPS Real, Crítico e Ataque Pesado.',
    {},
    async () => {
      const { builds, activeBuildId } = loadBuildsState()
      const list = Object.values(builds).map(b => summarizeBuild(b, activeBuildId))
      list.sort((a, c) => c.trueDps - a.trueDps)
      return jsonResult({ activeBuildId, total: list.length, builds: list })
    },
  )

  server.tool(
    'get_build',
    'Retorna todos os dados de uma build salva (stats, equipamentos nos 15 slots, notas e núcleos).',
    { build: z.string().optional() },
    async ({ build }) => {
      const b = resolveBuild(build)
      if (!b) return errorResult('Build não encontrada.')
      return jsonResult(b)
    },
  )

  server.tool(
    'create_build',
    'Cria e salva uma nova build diretamente no Tier2 Command Lab do usuário.',
    {
      name: z.string().min(1).max(80),
      cloneFrom: z.string().optional().describe('ID ou nome de uma build existente para usar como base'),
      weaponCombo: z.string().optional(),
      notes: z.string().optional(),
      statsOverrides: z.record(z.number()).optional(),
      equippedSlots: z.record(z.number().int()).optional(),
      setAsActive: z.boolean().optional().default(false),
    },
    async ({ name, cloneFrom, weaponCombo, notes, statsOverrides, equippedSlots, setAsActive }) => {
      const state = loadBuildsState()
      const base = cloneFrom ? resolveBuild(cloneFrom) : null
      const now = new Date().toISOString()
      const id = `mcp-${randomUUID().slice(0, 8)}`
      const newBuild: Build = {
        ...(base ? JSON.parse(JSON.stringify(base)) : {}),
        id,
        name,
        weaponCombo: weaponCombo ?? base?.weaponCombo ?? '',
        notes: notes ?? base?.notes ?? '',
        createdAt: now,
        updatedAt: now,
        stats: {
          ...(base?.stats ?? DEFAULT_STATS),
          ...(statsOverrides as Partial<BuildStats> | undefined),
        },
        equippedSlots: equippedSlots ?? base?.equippedSlots,
      }
      state.builds[id] = newBuild
      if (setAsActive || !state.activeBuildId) state.activeBuildId = id
      saveBuildsState(state)
      return jsonResult({ created: true, build: summarizeBuild(newBuild, state.activeBuildId) })
    },
  )

  server.tool(
    'update_build',
    'Atualiza nome, notas, stats ou equipamentos de uma build existente no Tier2 Command Lab.',
    {
      build: z.string().describe('ID ou nome da build a atualizar'),
      name: z.string().optional(),
      notes: z.string().optional(),
      statsOverrides: z.record(z.number()).optional(),
      equippedSlots: z.record(z.number().int()).optional(),
    },
    async ({ build, name, notes, statsOverrides, equippedSlots }) => {
      const state = loadBuildsState()
      const target = resolveBuild(build)
      if (!target) return errorResult(`Build "${build}" não encontrada.`)
      const updated: Build = {
        ...target,
        name: name ?? target.name,
        notes: notes ?? target.notes,
        updatedAt: new Date().toISOString(),
        stats: {
          ...target.stats,
          ...(statsOverrides as Partial<BuildStats> | undefined),
        },
        equippedSlots: equippedSlots ? { ...(target.equippedSlots ?? {}), ...equippedSlots } : target.equippedSlots,
      }
      state.builds[target.id] = updated
      saveBuildsState(state)
      return jsonResult({ updated: true, build: summarizeBuild(updated, state.activeBuildId) })
    },
  )

  // ═══════════════════════════════════════════════════════════════════════════
  // GRUPO 6 — COMBATE REAL & OVERLAY
  // ═══════════════════════════════════════════════════════════════════════════

  server.tool(
    'list_pull_history',
    'Lista os últimos pulls/chefes capturados ao vivo pelo Overlay do Tier2 Command Lab.',
    { limit: z.number().int().min(1).max(30).optional().default(10) },
    async ({ limit }) => {
      const raw = readJsonFile<any>('overlay-encounters.json', [])
      const prints = extractPullFingerprintsFromEncounters(raw)
      return jsonResult({
        total: prints.length,
        pulls: prints.slice(0, limit),
      })
    },
  )

  server.tool(
    'get_pull_ranking',
    'Retorna os melhores pulls registrados no Ranking de Pulls do app.',
    { limit: z.number().int().min(1).max(30).optional().default(10) },
    async ({ limit }) => {
      const raw = readJsonFile<any>('rankingLogs.json', [])
      const list = Array.isArray(raw) ? raw : (raw?.entries ?? raw?.logs ?? [])
      return jsonResult({
        total: Array.isArray(list) ? list.length : 0,
        ranking: Array.isArray(list) ? list.slice(0, limit) : [],
      })
    },
  )

  // ═══════════════════════════════════════════════════════════════════════════
  // RESOURCES
  // ═══════════════════════════════════════════════════════════════════════════

  server.resource('active-character', 'tier2://character/active', async () => {
    const ch = resolveCharacter()
    return {
      contents: [{
        uri: 'tier2://character/active',
        mimeType: 'application/json',
        text: JSON.stringify(ch ?? { message: 'Nenhum personagem sincronizado' }, null, 2),
      }],
    }
  })

  server.resource('active-build', 'tier2://builds/active', async () => {
    const b = resolveBuild()
    return {
      contents: [{
        uri: 'tier2://builds/active',
        mimeType: 'application/json',
        text: JSON.stringify(b ?? { message: 'Nenhuma build ativa' }, null, 2),
      }],
    }
  })

  server.tool(
    'get_domain_guide',
    'Retorna o manual completo de mecânicas reais do Throne and Liberty (Engine v2), regras de Heroicos/Núcleos, DoTs, não-acumulação, sinergias do meta e playbook de análise para IAs.',
    {},
    async () => jsonResult(buildGameMechanicsGuide()),
  )

  server.tool(
    'list_bis_presets',
    'Lista os 36 presets oficiais de BiS (PvE e PvP para todas as combinações populares de armas do QuestLog: DPS Melee, Ranged, Mágico, Tank e Healer), com armas, núcleos e prioridades.',
    {
      mode: z.enum(['all', 'pve', 'pvp']).optional().describe('Filtra por modo: pve, pvp ou all (padrão: all)'),
      weapon: z.string().optional().describe('Filtra por categoria ou apelido de arma (ex.: bow, arco, gauntlet, manopla, staff, wand, spear, orb)'),
      role: z.enum(['all', 'dps', 'tank', 'healer']).optional().describe('Filtra por função: dps, tank, healer ou all'),
    },
    async ({ mode = 'all', weapon, role = 'all' }) => {
      const normalizedWeapon = weapon ? resolveWeaponAlias(weapon) : undefined
      const filtered = BIS_PRESETS.filter(p => {
        const isPvp = p.id.includes('pvp')
        if (mode === 'pve' && isPvp) return false
        if (mode === 'pvp' && !isPvp) return false

        const isTank = p.id.startsWith('tank_') || p.id.startsWith('templar_')
        const isHealer = p.id.startsWith('healer_') || p.id.startsWith('wand_orb_healer_')
        if (role === 'tank' && !isTank) return false
        if (role === 'healer' && !isHealer) return false
        if (role === 'dps' && (isTank || isHealer)) return false

        if (normalizedWeapon) {
          if (p.weaponMainCategory !== normalizedWeapon && p.weaponOffCategory !== normalizedWeapon) return false
        }
        return true
      })

      return jsonResult({
        total: filtered.length,
        presets: filtered.map(p => ({
          id: p.id,
          name: p.name,
          mode: p.id.includes('pvp') ? 'pvp' : 'pve',
          attackType: p.attackType,
          weaponMainCategory: p.weaponMainCategory,
          weaponOffCategory: p.weaponOffCategory,
          shortFight60s: p.shortFight60s,
          skillCores: p.skillCores,
          constraints: p.constraints,
        })),
      })
    },
  )

  server.resource('game-mechanics-rules', 'tier2://rules/game-mechanics', async () => {
    const rules = buildGameMechanicsGuide()
    return {
      contents: [{
        uri: 'tier2://rules/game-mechanics',
        mimeType: 'application/json',
        text: JSON.stringify(rules, null, 2),
      }],
    }
  })

  server.resource('meta-presets', 'tier2://meta/presets', async () => {
    const data = {
      total: BIS_PRESETS.length,
      presets: BIS_PRESETS.map(p => ({
        id: p.id,
        name: p.name,
        mode: p.id.includes('pvp') ? 'pvp' : 'pve',
        attackType: p.attackType,
        weaponMainCategory: p.weaponMainCategory,
        weaponOffCategory: p.weaponOffCategory,
        skillCores: p.skillCores,
        constraints: p.constraints,
      })),
    }
    return {
      contents: [{
        uri: 'tier2://meta/presets',
        mimeType: 'application/json',
        text: JSON.stringify(data, null, 2),
      }],
    }
  })

  // ═══════════════════════════════════════════════════════════════════════════
  // PROMPTS PRONTOS PARA JOGADORES CASUAIS
  // ═══════════════════════════════════════════════════════════════════════════

  server.prompt(
    'montar-build-do-zero',
    'Monta uma build completa a partir de duas armas e um foco (ex.: balestra e arco focada em bonus damage), mostrando os 15 itens ideais, onde dropar, atributos e resultado na Engine v2.',
    {
      armas: z.string().describe('Ex.: balestra e arco'),
      foco: z.string().describe('Ex.: bonus damage, critico, ataque pesado, velocidade'),
    },
    async ({ armas, foco }) => ({
      messages: [{
        role: 'user',
        content: {
          type: 'text',
          text: `Use a ferramenta design_build_from_scratch do Tier2 Command Lab para montar uma build de ${armas} focada em ${foco}. Apresente em português claro para um jogador casual: 1) Os 15 itens ideais + onde dropar/craftar cada um, 2) Os bônus de conjunto (sets) ativos, 3) Como distribuir os pontos de atributo (STR/DEX/WIS/PER/CON), 4) O resultado final de DPS, Bonus Damage, Crítico e Ataque Pesado, e pergunte se quero salvar essa build direto no app.`,
        },
      }],
    }),
  )

  server.prompt(
    'avaliar-minha-build',
    'Faz uma avaliação completa da build ativa em português simples, apontando pontos fortes, gargalos e top 3 ações.',
    {},
    async () => ({
      messages: [{
        role: 'user',
        content: {
          type: 'text',
          text: 'Use as ferramentas get_character_profile, diagnose_build_health e get_quick_wins do Tier2 Command Lab. Explique em português brasileiro simples (como se eu fosse um jogador casual, sem jargões técnicos pesados): 1) Como está minha build hoje, 2) O que posso trocar grátis usando o que já está no meu baú, e 3) Qual deve ser meu próximo foco de melhoria.',
        },
      }],
    }),
  )

  server.prompt(
    'melhor-upgrade-no-bau',
    'Encontra a melhor combinação de itens usando apenas o que o jogador já tem no armazém/bolsa.',
    {},
    async () => ({
      messages: [{
        role: 'user',
        content: {
          type: 'text',
          text: 'Use optimize_bis_from_arsenal e compare com minha build atual (get_build). Liste de forma direta quais peças devo equipar agora do meu próprio baú e quanto de DPS real eu ganho com essas trocas.',
        },
      }],
    }),
  )

  server.prompt(
    'planejar-proximo-farm',
    'Monta um plano de farm priorizado comparando o BiS global contra o arsenal atual do jogador.',
    {},
    async () => ({
      messages: [{
        role: 'user',
        content: {
          type: 'text',
          text: 'Use optimize_bis_global e get_character_arsenal para identificar as peças que ainda não possuo. Ordene minha lista de farm da peça que dá o maior ganho imediato para a menor.',
        },
      }],
    }),
  )

  server.prompt(
    'plano-de-compras-lucent',
    'Monta uma matriz de compras priorizada por ganho % de DPS (usando simulate_equipment_swap) comparando seu arsenal com o BiS global.',
    {
      classe: z.string().optional().describe('Ex.: predator, darkseeker, scout, liberator, ravager'),
    },
    async ({ classe }) => ({
      messages: [{
        role: 'user',
        content: {
          type: 'text',
          text: `Use get_domain_guide, list_bis_presets${classe ? ` (filtrando por "${classe}")` : ''}, get_character_arsenal, optimize_bis_global e simulate_equipment_swap. Monte uma tabela priorizada de compras em Lucent com: 1) Slot, 2) Item atual -> Item BiS (respeitando 1 Armadura Heroica + 1 Acessório Heroico obrigatórios), 3) Ganho estimado de DPS em % de cada troca isolada e ganho total acumulado, 4) Onde dropar ou se compensa comprar na Casa de Leilões.`,
        },
      }],
    }),
  )

  server.prompt(
    'analisar-ultimo-boss',
    'Analisa o último combate capturado no Overlay e dá 3 dicas práticas de melhoria.',
    {},
    async () => ({
      messages: [{
        role: 'user',
        content: {
          type: 'text',
          text: 'Use list_pull_history e get_build para analisar meu último combate real no Overlay. Compare com meu potencial teórico e me dê 3 dicas práticas e simples para aumentar meu dano na próxima luta.',
        },
      }],
    }),
  )

  return server
}

async function runStdio() {
  const server = createTier2McpServer()
  const transport = new StdioServerTransport()
  await server.connect(transport)
}

async function runHttp(port: number) {
  const httpServer = http.createServer(async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*')
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS')
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, mcp-session-id')
    if (req.method === 'OPTIONS') {
      res.writeHead(204)
      res.end()
      return
    }
    if (req.url === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ ok: true, server: 'tier2-command-lab-mcp', port, dataDir: resolveDataDir() }))
      return
    }
    if (req.url?.startsWith('/mcp')) {
      const server = createTier2McpServer()
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined })
      await server.connect(transport)
      let body: unknown = undefined
      if (req.method === 'POST') {
        const chunks: Buffer[] = []
        for await (const chunk of req) chunks.push(Buffer.from(chunk))
        const raw = Buffer.concat(chunks).toString('utf-8')
        try { body = raw ? JSON.parse(raw) : undefined } catch { body = undefined }
      }
      await transport.handleRequest(req, res, body)
      return
    }
    res.writeHead(404, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ error: 'Use /mcp (Streamable HTTP) ou /health' }))
  })

  httpServer.listen(port, '127.0.0.1', () => {
    console.error(`[tier2-command-lab-mcp] HTTP MCP ativo em http://127.0.0.1:${port}/mcp`)
  })
}

const args = process.argv.slice(2)
const httpIdx = args.indexOf('--http')
if (httpIdx !== -1) {
  const port = Number(args[httpIdx + 1]) || 3847
  void runHttp(port)
} else {
  void runStdio()
}

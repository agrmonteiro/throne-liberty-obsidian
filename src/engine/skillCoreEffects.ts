/**
 * Modelagem declarativa completa dos Núcleos de Habilidade (Armadura, Acessório, Espécie e Arma)
 * na Engine v2 do Tier2 Command Lab.
 *
 * Cobertura:
 * - 100% dos 5 Encantos de Espécie (slot: all)
 * - 100% dos 64 Núcleos de Armadura/Acessório (slot: gear / armor)
 * - Todos os 52 Núcleos de Arma Archboss / Chefe de Campo / Dragão / Atirat (slot: weapon)
 */
import type { BuildStats } from './types'

export type SkillCoreRole = 'dps' | 'tank' | 'healer' | 'pvp' | 'utility'

export interface SkillCoreEffectDef {
  id: string
  namePt: string
  role: SkillCoreRole
  /** Categoria de arma exigida na build para ativar o proc (undefined = universal) */
  requiredWeapon?: string
  /** Contexto onde o efeito principal se aplica */
  mode: 'pve' | 'pvp' | 'both'
  /** Grupo de não-acúmulo (ex.: amplificadores de raio do Cajado — prevalece apenas o maior) */
  nonStackingGroup?: string
  /** Multiplicador percentual efetivo de DPS na rotação PvE (ex.: 38 = +38% DPS) */
  pveDpsMultiplierPct?: number
  /** Multiplicador percentual efetivo de DPS em PvP (pode ser negativo, ex.: Olho de Ventius) */
  pvpDpsMultiplierPct?: number
  /** Bônus diretos de BuildStats aplicados quando o núcleo está ativo */
  statBonuses?: Partial<Pick<BuildStats, 'speciesDmgBoost' | 'critDmgPct' | 'heavyAttackDmgComp' | 'cdrPct' | 'bonusDmg' | 'skillDmgBoost'>>
  /** Descrição curta exibida nos bônus ativos do otimizador */
  summaryPt: string
}

export const SKILL_CORE_EFFECTS: Record<string, SkillCoreEffectDef> = {
  // ============================================================================
  // 1. ENCANTOS DE ESPÉCIE (slot: all — 5/5)
  // ============================================================================
  Perk_ALL_aa_Nix_Species_01: { id: 'Perk_ALL_aa_Nix_Species_01', namePt: 'Encanto de Selvagens', role: 'dps', mode: 'pve', statBonuses: { speciesDmgBoost: 60 }, summaryPt: 'Encanto de Selvagens: +60 Ampliação contra Selvagens' },
  Perk_ALL_aa_Nix_Species_02: { id: 'Perk_ALL_aa_Nix_Species_02', namePt: 'Encanto de Humanoides', role: 'dps', mode: 'pve', statBonuses: { speciesDmgBoost: 60 }, summaryPt: 'Encanto de Humanoides: +60 Ampliação contra Humanoides' },
  Perk_ALL_aa_Nix_Species_03: { id: 'Perk_ALL_aa_Nix_Species_03', namePt: 'Encanto de Construtos', role: 'dps', mode: 'pve', statBonuses: { speciesDmgBoost: 60 }, summaryPt: 'Encanto de Construtos: +60 Ampliação contra Construtos' },
  Perk_ALL_aa_Nix_Species_04: { id: 'Perk_ALL_aa_Nix_Species_04', namePt: 'Encanto de Demônios', role: 'dps', mode: 'pve', statBonuses: { speciesDmgBoost: 60 }, summaryPt: 'Encanto de Demônios: +60 Ampliação contra Demônios' },
  Perk_ALL_aa_Nix_Species_05: { id: 'Perk_ALL_aa_Nix_Species_05', namePt: 'Encanto de Mortos-Vivos', role: 'dps', mode: 'pve', statBonuses: { speciesDmgBoost: 60 }, summaryPt: 'Encanto de Mortos-Vivos: +60 Ampliação contra Mortos-Vivos' },

  // ============================================================================
  // 2. TODOS OS 64 NÚCLEOS DE ARMADURA / ACESSÓRIO (slot: gear / armor — 64/64)
  // ============================================================================
  // --- Manopla (Gauntlet) ---
  core_armor_bloodthirsty_claws: { id: 'core_armor_bloodthirsty_claws', namePt: 'Garras Sanguinárias', role: 'dps', requiredWeapon: 'Gauntlet', mode: 'both', pveDpsMultiplierPct: 14, pvpDpsMultiplierPct: 11, summaryPt: 'Garras Sanguinárias: +Vel. Conjuração, +15% dano e +2m alcance em Garras Consecutivas (+14% DPS PvE / +11% PvP)' },
  core_gear_laceration_boost: { id: 'core_gear_laceration_boost', namePt: 'Ampliação de Laceração', role: 'dps', requiredWeapon: 'Gauntlet', mode: 'pve', pveDpsMultiplierPct: 14, pvpDpsMultiplierPct: -45, summaryPt: 'Ampliação de Laceração: +2 stacks Sangue Fresco e +15% dano em Garras Consecutivas vs monstros (+14% PvE / -90% Garras no PvP)' },
  core_gear_exploit_weakness: { id: 'core_gear_exploit_weakness', namePt: 'Explorar Fraqueza', role: 'pvp', requiredWeapon: 'Gauntlet', mode: 'pvp', pveDpsMultiplierPct: 0, pvpDpsMultiplierPct: 9, summaryPt: 'Explorar Fraqueza (PvP): +35% Duração da Desvantagem por 4s em alvos JxJ com Garras Consecutivas (+9% PvP)' },
  Perk_EA_50_431: { id: 'Perk_EA_50_431', namePt: 'Eco Carmesim', role: 'dps', requiredWeapon: 'Gauntlet', mode: 'both', pveDpsMultiplierPct: 8, pvpDpsMultiplierPct: 3, summaryPt: 'Eco Carmesim: +10% Explosão Sangrenta e mantém DoT de Sangramento (sem off-hand no JxJ; +8% PvE / +3% PvP)' },
  Perk_EA_60_431: { id: 'Perk_EA_60_431', namePt: 'Gravação Carmesim', role: 'pvp', requiredWeapon: 'Gauntlet', mode: 'pvp', pveDpsMultiplierPct: 2, pvpDpsMultiplierPct: 12, summaryPt: 'Gravação Carmesim: dano fixo que ignora defesa em 3 stacks (foco PvP)' },
  Perk_EA_30_431: { id: 'Perk_EA_30_431', namePt: 'Perseguição Carmesim', role: 'pvp', requiredWeapon: 'Gauntlet', mode: 'both', pveDpsMultiplierPct: 4, pvpDpsMultiplierPct: 9, summaryPt: 'Perseguição Carmesim: pressão e perseguição em alvos sangrando' },

  // --- Arco (Bow) ---
  Perk_EA_29_431: { id: 'Perk_EA_29_431', namePt: 'Olho de Ventius', role: 'dps', requiredWeapon: 'Bow', mode: 'pve', pveDpsMultiplierPct: 38, pvpDpsMultiplierPct: -25, summaryPt: 'Olho de Ventius: 3–6 aftershocks em Disparo Preciso Decisivo (+20% vs monstros / -90% no JxJ; +38% PvE)' },
  core_gear_taut_bowstring: { id: 'core_gear_taut_bowstring', namePt: 'Corda de Arco Tensionada', role: 'dps', requiredWeapon: 'Bow', mode: 'pve', pveDpsMultiplierPct: 16, pvpDpsMultiplierPct: 4, summaryPt: 'Corda de Arco Tensionada: +15% Bônus de Dano em skills de Arco Longo a cada 1s em Postura de Concentração (+16% PvE)' },
  core_gear_demonic_contract: { id: 'core_gear_demonic_contract', namePt: 'Contrato Demoníaco', role: 'dps', requiredWeapon: 'Wand', mode: 'both', pveDpsMultiplierPct: 5, pvpDpsMultiplierPct: 4, statBonuses: { speciesDmgBoost: 32 }, summaryPt: 'Contrato Demoníaco (Varinha): +3,2% Dano Base e +32 Ampliação de Espécies de dia (+96 Crit JxJ de noite, -20% Def)' },

  // --- Patch 4.20.0 (extraídos do build 27200585 — 10 armas × 3 núcleos) ---
  Perk_EA_60_432: { id: 'Perk_EA_60_432', namePt: 'Abalo Terrestre', role: 'dps', requiredWeapon: 'Sword2h', mode: 'both', pveDpsMultiplierPct: 10, pvpDpsMultiplierPct: 7, summaryPt: 'Abalo Terrestre (GS): +2m área em Acidente de Gaia e reduz recarga após Ataque Pesado (+10% PvE)' },
  Perk_EA_61_432: { id: 'Perk_EA_61_432', namePt: 'Explosão Terrestre', role: 'dps', requiredWeapon: 'Sword2h', mode: 'pve', pveDpsMultiplierPct: 14, pvpDpsMultiplierPct: -15, summaryPt: 'Explosão Terrestre (GS): explode área de Acidente de Gaia causando dano equivalente (+14% PvE / reduzido no JxJ)' },
  Perk_EA_62_432: { id: 'Perk_EA_62_432', namePt: 'Grande Terremoto', role: 'pvp', requiredWeapon: 'Sword2h', mode: 'pvp', pveDpsMultiplierPct: 3, pvpDpsMultiplierPct: 10, summaryPt: 'Grande Terremoto (GS): chance de Colisão: Prostração em Acidente de Gaia / Fenda Glacial (+10% PvP)' },
  Perk_EA_63_432: { id: 'Perk_EA_63_432', namePt: 'Expansão de Raios', role: 'dps', requiredWeapon: 'Crossbow', mode: 'both', pveDpsMultiplierPct: 12, pvpDpsMultiplierPct: 8, summaryPt: 'Expansão de Raios (Balestra): Disparo Rápido vira dano em cadeia num raio de 5m (+12% PvE)' },
  Perk_EA_64_432: { id: 'Perk_EA_64_432', namePt: 'Marca Perfurante', role: 'dps', requiredWeapon: 'Crossbow', mode: 'both', pveDpsMultiplierPct: 11, pvpDpsMultiplierPct: 8, summaryPt: 'Marca Perfurante (Balestra): amplifica dano perfurante em alvos marcados (+11% PvE)' },
  Perk_EA_65_432: { id: 'Perk_EA_65_432', namePt: 'Marca da Barragem', role: 'dps', requiredWeapon: 'Crossbow', mode: 'both', pveDpsMultiplierPct: 12, pvpDpsMultiplierPct: 7, summaryPt: 'Marca da Barragem (Balestra): amplifica dano de barragem em alvos marcados (+12% PvE)' },
  Perk_EA_66_432: { id: 'Perk_EA_66_432', namePt: 'Barreira Obsessiva', role: 'tank', requiredWeapon: 'Sword', mode: 'both', pveDpsMultiplierPct: 10, pvpDpsMultiplierPct: 6, summaryPt: 'Barreira Obsessiva (SNS): converte Barreira de Contra-ataque em aura de dano ofensivo (+10% PvE)' },
  Perk_EA_67_432: { id: 'Perk_EA_67_432', namePt: 'Barreira de Força de Vontade', role: 'tank', requiredWeapon: 'Sword', mode: 'both', pveDpsMultiplierPct: 11, pvpDpsMultiplierPct: 8, summaryPt: 'Barreira de Força de Vontade (SNS): amplia dano de Barreira Obsessiva, Impacto de Escudo e Ataque Perfurante (+11% PvE)' },
  Perk_EA_68_432: { id: 'Perk_EA_68_432', namePt: 'Barreira Resoluta', role: 'tank', requiredWeapon: 'Sword', mode: 'pve', pveDpsMultiplierPct: 8, pvpDpsMultiplierPct: -10, summaryPt: 'Barreira Resoluta (SNS): Ataque Feroz reduz recarga de escudo (dano JxJ reduzido; +8% PvE)' },
  Perk_EA_70_432: { id: 'Perk_EA_70_432', namePt: 'Fenda Celestial', role: 'dps', requiredWeapon: 'Orb', mode: 'both', pveDpsMultiplierPct: 12, pvpDpsMultiplierPct: 8, summaryPt: 'Fenda Celestial (Orbe): colapsa todos os Orbes no alcance amplificando o dano (+12% PvE)' },
  Perk_EA_71_432: { id: 'Perk_EA_71_432', namePt: 'Fenda Erosiva', role: 'dps', requiredWeapon: 'Orb', mode: 'both', pveDpsMultiplierPct: 10, pvpDpsMultiplierPct: 9, summaryPt: 'Fenda Erosiva (Orbe): Fratura da Fenda aplica Fraqueza reduzindo defesa/resistência do alvo (+10% PvE)' },
  Perk_EA_75_432: { id: 'Perk_EA_75_432', namePt: 'Corte Celestial', role: 'dps', requiredWeapon: 'Spear', mode: 'both', pveDpsMultiplierPct: 12, pvpDpsMultiplierPct: 8, summaryPt: 'Corte Celestial (Lança): Cataclismo dispara onda de dano adicional proporcional ao Dano Base (+12% PvE)' },
  Perk_EA_76_432: { id: 'Perk_EA_76_432', namePt: 'Corte Aniquilador', role: 'dps', requiredWeapon: 'Spear', mode: 'pve', pveDpsMultiplierPct: 14, pvpDpsMultiplierPct: 0, summaryPt: 'Corte Aniquilador (Lança): reduz recarga de Cataclismo contra monstros com Marca (+14% PvE)' },
  Perk_EA_77_432: { id: 'Perk_EA_77_432', namePt: 'Guilhotina Divina', role: 'pvp', requiredWeapon: 'Spear', mode: 'pvp', pveDpsMultiplierPct: 0, pvpDpsMultiplierPct: 10, summaryPt: 'Guilhotina Divina (Lança): Cataclismo aplica +Duração da Desvantagem em alvos no JxJ (+10% PvP)' },
  Perk_EA_78_432: { id: 'Perk_EA_78_432', namePt: 'Ampliação de Sede de Sangue', role: 'dps', requiredWeapon: 'Dagger', mode: 'both', pveDpsMultiplierPct: 10, pvpDpsMultiplierPct: 8, summaryPt: 'Ampliação de Sede de Sangue (Adaga): eleva Chance de Acerto Crítico constante em Corte Brutal (+10% PvE)' },
  Perk_EA_79_432: { id: 'Perk_EA_79_432', namePt: 'Arte do Assassino', role: 'dps', requiredWeapon: 'Dagger', mode: 'both', pveDpsMultiplierPct: 13, pvpDpsMultiplierPct: 9, summaryPt: 'Arte do Assassino (Adaga): Corte Brutal preserva Nuvens de Trovão e consome 4 stacks para burst (+13% PvE)' },
  Perk_EA_80_432: { id: 'Perk_EA_80_432', namePt: 'Arte do Assassino Divina', role: 'dps', requiredWeapon: 'Dagger', mode: 'both', pveDpsMultiplierPct: 12, pvpDpsMultiplierPct: 9, summaryPt: 'Arte do Assassino Divina (Adaga): amplifica execução de Arte do Assassino (+12% PvE)' },
  Perk_EA_81_432: { id: 'Perk_EA_81_432', namePt: 'Hiperfoco', role: 'utility', requiredWeapon: 'Bow', mode: 'both', pveDpsMultiplierPct: 6, pvpDpsMultiplierPct: 8, summaryPt: 'Hiperfoco (Arco): remove lentidão de Postura de Concentração e estende a duração (+6% PvE / +8% PvP)' },
  Perk_EA_83_432: { id: 'Perk_EA_83_432', namePt: 'Respiração Furtiva', role: 'pvp', requiredWeapon: 'Bow', mode: 'pvp', pveDpsMultiplierPct: 0, pvpDpsMultiplierPct: 9, summaryPt: 'Respiração Furtiva (Arco): ativa Furtividade ao ficar imóvel 2s em Postura de Concentração (+9% PvP)' },
  Perk_EA_84_432: { id: 'Perk_EA_84_432', namePt: 'Bomba de Fogo Colossal', role: 'dps', requiredWeapon: 'Staff', mode: 'both', pveDpsMultiplierPct: 13, pvpDpsMultiplierPct: 9, summaryPt: 'Bomba de Fogo Colossal (Cajado): carrega 2× e amplifica fortemente o dano de Bombas de Fogo (+13% PvE)' },
  Perk_EA_85_432: { id: 'Perk_EA_85_432', namePt: 'Disparo Concentrado', role: 'dps', requiredWeapon: 'Staff', mode: 'pve', pveDpsMultiplierPct: 15, pvpDpsMultiplierPct: -10, summaryPt: 'Disparo Concentrado (Cajado): reduz pela metade o carregamento de Bombas de Fogo em alvo único (+15% PvE boss)' },
  Perk_EA_86_432: { id: 'Perk_EA_86_432', namePt: 'Bombas de Fogo Pesadas', role: 'dps', requiredWeapon: 'Staff', mode: 'both', pveDpsMultiplierPct: 12, pvpDpsMultiplierPct: 8, summaryPt: 'Bombas de Fogo Pesadas (Cajado): converte Bombas de Fogo em explosões pesadas a 3m (+12% PvE)' },
  Perk_EA_87_432: { id: 'Perk_EA_87_432', namePt: 'Chamado Espiritual', role: 'healer', requiredWeapon: 'Wand', mode: 'both', pveDpsMultiplierPct: 2, pvpDpsMultiplierPct: 5, summaryPt: 'Chamado Espiritual (Varinha): transforma Barreira Abençoada em aura de 7,5m para a equipe' },
  Perk_EA_88_432: { id: 'Perk_EA_88_432', namePt: 'Bênção do Anjo', role: 'healer', requiredWeapon: 'Wand', mode: 'both', pveDpsMultiplierPct: 6, pvpDpsMultiplierPct: 8, summaryPt: 'Bênção do Anjo (Varinha): ativa efeitos diurnos e noturnos juntos e remove a penalidade de Contrato Demoníaco' },
  Perk_EA_39_431: { id: 'Perk_EA_39_431', namePt: 'Disparo Triplo', role: 'dps', requiredWeapon: 'Bow', mode: 'both', pveDpsMultiplierPct: 10, pvpDpsMultiplierPct: 9, summaryPt: 'Disparo Triplo: disparo múltiplo adicional de Arco (+10% DPS)' },
  Perk_EA_49_431: { id: 'Perk_EA_49_431', namePt: 'Tiro Perfurante', role: 'pvp', requiredWeapon: 'Bow', mode: 'both', pveDpsMultiplierPct: 6, pvpDpsMultiplierPct: 11, summaryPt: 'Tiro Perfurante: penetração de escudo/projétil aprimorado' },
  Perk_EA_09_431: { id: 'Perk_EA_09_431', namePt: 'Flecha da Ventania', role: 'dps', requiredWeapon: 'Bow', mode: 'both', pveDpsMultiplierPct: 8, pvpDpsMultiplierPct: 7, summaryPt: 'Flecha da Ventania: dano adicional de vento em habilidades do Arco (+8% DPS)' },
  Perk_EA_42_431: { id: 'Perk_EA_42_431', namePt: 'Flecha Explosiva', role: 'dps', requiredWeapon: 'Bow', mode: 'both', pveDpsMultiplierPct: 7, pvpDpsMultiplierPct: 8, summaryPt: 'Flecha Explosiva: explosão em área nos disparos de Arco' },
  Perk_EA_59_431: { id: 'Perk_EA_59_431', namePt: 'Fixar Alvo', role: 'dps', requiredWeapon: 'Bow', mode: 'both', pveDpsMultiplierPct: 7, pvpDpsMultiplierPct: 8, summaryPt: 'Fixar Alvo: amplificação em alvo marcado à distância' },

  // --- Balestra (Crossbow) ---
  Perk_EA_52_431: { id: 'Perk_EA_52_431', namePt: 'Barragem Concentrada', role: 'dps', requiredWeapon: 'Crossbow', mode: 'pve', pveDpsMultiplierPct: 14, pvpDpsMultiplierPct: 4, summaryPt: 'Barragem Concentrada: +30% amplif. PvE em Barragens (+14% DPS)' },
  Perk_EA_32_431: { id: 'Perk_EA_32_431', namePt: 'Tempestade de Lâminas', role: 'dps', requiredWeapon: 'Crossbow', mode: 'both', pveDpsMultiplierPct: 10, pvpDpsMultiplierPct: 10, summaryPt: 'Tempestade de Lâminas: 5 hits rápidos + redução de defesa (+10% DPS)' },
  Perk_EA_02_431: { id: 'Perk_EA_02_431', namePt: 'Fogo de Apoio', role: 'dps', requiredWeapon: 'Crossbow', mode: 'both', pveDpsMultiplierPct: 8, pvpDpsMultiplierPct: 6, summaryPt: 'Fogo de Apoio: disparos extras de suporte com Balestra (+8% DPS)' },
  Perk_EA_40_431: { id: 'Perk_EA_40_431', namePt: 'Acúmulo de Acertos', role: 'dps', requiredWeapon: 'Crossbow', mode: 'both', pveDpsMultiplierPct: 8, pvpDpsMultiplierPct: 6, summaryPt: 'Acúmulo de Acertos: escalonamento por hits consecutivos (+8% DPS)' },

  // --- Adaga (Dagger) ---
  Perk_EA_53_431: { id: 'Perk_EA_53_431', namePt: 'Pântano Venenoso', role: 'dps', requiredWeapon: 'Dagger', mode: 'both', pveDpsMultiplierPct: 12, pvpDpsMultiplierPct: 7, summaryPt: 'Pântano Venenoso: Crit Melee aciona Limite Venenoso (6x/s) + Nuvem 140%+100/s (5%→12% c/ Morte Rastejante), +15% vs monstros (+12% PvE / +7% PvP)' },
  Perk_EA_33_431: { id: 'Perk_EA_33_431', namePt: 'Massacre', role: 'dps', requiredWeapon: 'Dagger', mode: 'pve', pveDpsMultiplierPct: 13, pvpDpsMultiplierPct: -25, summaryPt: 'Massacre (Adaga): Estigma Fatal escala com Veneno/Nuvem de Trovão (+60% vs monstros / -90% no JxJ; +13% PvE)' },
  Perk_EA_31_431: { id: 'Perk_EA_31_431', namePt: 'Golpe de Retaguarda', role: 'pvp', requiredWeapon: 'Dagger', mode: 'both', pveDpsMultiplierPct: 6, pvpDpsMultiplierPct: 10, summaryPt: 'Golpe de Retaguarda: bônus de dano em ataques pelas costas' },
  Perk_EA_11_431: { id: 'Perk_EA_11_431', namePt: 'Clarão', role: 'pvp', requiredWeapon: 'Dagger', mode: 'both', pveDpsMultiplierPct: 4, pvpDpsMultiplierPct: 8, summaryPt: 'Clarão: mobilidade e burst rápido' },
  Perk_EA_35_431: { id: 'Perk_EA_35_431', namePt: 'Clarão Azul', role: 'pvp', requiredWeapon: 'Dagger', mode: 'both', pveDpsMultiplierPct: 5, pvpDpsMultiplierPct: 8, summaryPt: 'Clarão Azul: burst elétrico de mobilidade' },

  // --- Espada Grande (Sword2h / GS) ---
  Perk_EA_21_431: { id: 'Perk_EA_21_431', namePt: 'Onda Cortante', role: 'dps', requiredWeapon: 'Sword2h', mode: 'both', pveDpsMultiplierPct: 10, pvpDpsMultiplierPct: 8, summaryPt: 'Onda Cortante: ondas multi-hit de até 10m em Valiant Brawl / Cruel Smite (+10% DPS)' },
  Perk_EA_23_431: { id: 'Perk_EA_23_431', namePt: 'Execução', role: 'dps', requiredWeapon: 'Sword2h', mode: 'both', pveDpsMultiplierPct: 8, pvpDpsMultiplierPct: 11, summaryPt: 'Execução: burst ampliado em alvos com pouca vida' },
  Perk_EA_14_431: { id: 'Perk_EA_14_431', namePt: 'Golpe Terrestre', role: 'dps', requiredWeapon: 'Sword2h', mode: 'both', pveDpsMultiplierPct: 7, pvpDpsMultiplierPct: 7, summaryPt: 'Golpe Terrestre: impacto em área de Espada Grande' },
  Perk_EA_10_431: { id: 'Perk_EA_10_431', namePt: 'Impacto Secundário', role: 'dps', requiredWeapon: 'Sword2h', mode: 'both', pveDpsMultiplierPct: 7, pvpDpsMultiplierPct: 6, summaryPt: 'Impacto Secundário: choque extra pós-habilidade' },
  Perk_EA_44_431: { id: 'Perk_EA_44_431', namePt: 'Golpe da Vitória', role: 'dps', requiredWeapon: 'Sword2h', mode: 'both', pveDpsMultiplierPct: 7, pvpDpsMultiplierPct: 8, summaryPt: 'Golpe da Vitória: dano e sustentação em finalizações' },
  Perk_EA_01_431: { id: 'Perk_EA_01_431', namePt: 'Onda', role: 'dps', mode: 'both', pveDpsMultiplierPct: 6, pvpDpsMultiplierPct: 6, summaryPt: 'Onda: onda de choque adicional em ataques' },
  Perk_EA_20_431: { id: 'Perk_EA_20_431', namePt: 'Ressonância de Onda', role: 'dps', mode: 'both', pveDpsMultiplierPct: 7, pvpDpsMultiplierPct: 6, summaryPt: 'Ressonância de Onda: eco de onda de choque' },

  // --- Cajado (Staff) ---
  Perk_EA_47_431: { id: 'Perk_EA_47_431', namePt: 'Explosão de Nuvens de Trovão', role: 'dps', requiredWeapon: 'Staff', mode: 'pve', nonStackingGroup: 'lightning_amp', pveDpsMultiplierPct: 16, pvpDpsMultiplierPct: 3, summaryPt: 'Explosão de Nuvens de Trovão: raios rápidos em área (+16% DPS PvE)' },
  Perk_EA_37_431: { id: 'Perk_EA_37_431', namePt: 'Condensação de Raios', role: 'dps', requiredWeapon: 'Staff', mode: 'pve', nonStackingGroup: 'lightning_amp', pveDpsMultiplierPct: 13, pvpDpsMultiplierPct: 5, summaryPt: 'Condensação de Raios: 180% dano base por stacks de Thunderclouds (+13% DPS PvE)' },
  Perk_EA_17_431: { id: 'Perk_EA_17_431', namePt: 'Sombra do Trovão', role: 'dps', requiredWeapon: 'Staff', mode: 'pve', nonStackingGroup: 'lightning_amp', pveDpsMultiplierPct: 11, pvpDpsMultiplierPct: 4, summaryPt: 'Sombra do Trovão: amplificação de raio (+11% DPS PvE)' },
  Perk_EA_25_431: { id: 'Perk_EA_25_431', namePt: 'Noite de Trovoadas', role: 'dps', requiredWeapon: 'Staff', mode: 'both', nonStackingGroup: 'lightning_amp', pveDpsMultiplierPct: 10, pvpDpsMultiplierPct: 7, summaryPt: 'Noite de Trovoadas: tempestade elétrica em área' },
  Perk_EA_05_431: { id: 'Perk_EA_05_431', namePt: 'Trovoada Perfurante', role: 'dps', requiredWeapon: 'Staff', mode: 'both', pveDpsMultiplierPct: 8, pvpDpsMultiplierPct: 8, summaryPt: 'Trovoada Perfurante: raio perfurante em linha' },
  Perk_EA_07_431: { id: 'Perk_EA_07_431', namePt: 'Zero Absoluto', role: 'pvp', requiredWeapon: 'Staff', mode: 'pvp', pveDpsMultiplierPct: 4, pvpDpsMultiplierPct: 12, summaryPt: 'Zero Absoluto: área 6m aplicando Frostbite a cada 0,5s (CC pesado PvP)' },
  Perk_EA_57_431: { id: 'Perk_EA_57_431', namePt: 'Explosão Gélida', role: 'pvp', requiredWeapon: 'Staff', mode: 'both', pveDpsMultiplierPct: 7, pvpDpsMultiplierPct: 10, summaryPt: 'Explosão Gélida: detonação em alvos com Frostbite' },
  Perk_EA_12_431: { id: 'Perk_EA_12_431', namePt: 'Expansão de Geada', role: 'pvp', requiredWeapon: 'Staff', mode: 'pvp', pveDpsMultiplierPct: 3, pvpDpsMultiplierPct: 8, summaryPt: 'Expansão de Geada: espalha lentidão/gelo em área' },
  Perk_EA_27_431: { id: 'Perk_EA_27_431', namePt: 'Névoa de Gelo', role: 'pvp', requiredWeapon: 'Staff', mode: 'pvp', pveDpsMultiplierPct: 3, pvpDpsMultiplierPct: 8, summaryPt: 'Névoa de Gelo: zona de controle gélido' },
  Perk_EA_15_431: { id: 'Perk_EA_15_431', namePt: 'Hora do Julgamento', role: 'dps', requiredWeapon: 'Staff', mode: 'both', pveDpsMultiplierPct: 9, pvpDpsMultiplierPct: 8, summaryPt: 'Hora do Julgamento: amplifica Raio do Julgamento' },

  // --- Varinha (Wand) & Orbe (Orb) — DPS / Healer / Suporte ---
  Perk_EA_38_431: { id: 'Perk_EA_38_431', namePt: 'Círculo Mágico Sagrado', role: 'healer', requiredWeapon: 'Wand', mode: 'pve', statBonuses: { speciesDmgBoost: 72 }, summaryPt: 'Círculo Mágico Sagrado: +72 Ampliação por Espécie (grupo PvE)' },
  Perk_EA_28_431: { id: 'Perk_EA_28_431', namePt: 'Expansão de Círculo Mágico', role: 'healer', requiredWeapon: 'Wand', mode: 'both', pveDpsMultiplierPct: 3, pvpDpsMultiplierPct: 4, summaryPt: 'Expansão de Círculo Mágico: aumenta área e utilidade do círculo' },
  Perk_EA_03_431: { id: 'Perk_EA_03_431', namePt: 'Agonia Anunciada', role: 'dps', requiredWeapon: 'Wand', mode: 'both', pveDpsMultiplierPct: 8, pvpDpsMultiplierPct: 6, summaryPt: 'Agonia Anunciada: amplifica dano de maldições (Curse Bomb)' },
  Perk_EA_13_431: { id: 'Perk_EA_13_431', namePt: 'Contágio', role: 'dps', requiredWeapon: 'Wand', mode: 'both', pveDpsMultiplierPct: 7, pvpDpsMultiplierPct: 7, summaryPt: 'Contágio: propaga maldições entre alvos próximos' },
  Perk_EA_43_431: { id: 'Perk_EA_43_431', namePt: 'Morte Rastejante', role: 'dps', requiredWeapon: 'Dagger', mode: 'both', pveDpsMultiplierPct: 11, pvpDpsMultiplierPct: 7, summaryPt: 'Morte Rastejante (Adaga): 12% proc Nuvem Venenosa móvel 140%+100/s (+15% dano Nuvem +3%/Veneno; +11% PvE / +7% PvP)' },
  Perk_EA_58_431: { id: 'Perk_EA_58_431', namePt: 'Orquestra dos Pesadelos', role: 'pvp', requiredWeapon: 'Wand', mode: 'pvp', pveDpsMultiplierPct: 3, pvpDpsMultiplierPct: 10, summaryPt: 'Orquestra dos Pesadelos: sinergia de Sono + redução de recarga em PvP' },
  Perk_EA_08_431: { id: 'Perk_EA_08_431', namePt: 'Melodia dos Pesadelos', role: 'pvp', requiredWeapon: 'Wand', mode: 'pvp', pveDpsMultiplierPct: 2, pvpDpsMultiplierPct: 8, summaryPt: 'Melodia dos Pesadelos: controle de Sono em área' },
  Perk_EA_18_431: { id: 'Perk_EA_18_431', namePt: 'Condutor dos Pesadelos', role: 'pvp', requiredWeapon: 'Wand', mode: 'pvp', pveDpsMultiplierPct: 2, pvpDpsMultiplierPct: 8, summaryPt: 'Condutor dos Pesadelos: amplifica efeitos de Pesadelo' },
  Perk_EA_06_431: { id: 'Perk_EA_06_431', namePt: 'Estrela Purificadora', role: 'healer', mode: 'pvp', summaryPt: 'Estrela Purificadora: remoção de debuffs/CC em área (Healer PvP)' },
  Perk_EA_56_431: { id: 'Perk_EA_56_431', namePt: 'Estrela Redentora', role: 'healer', mode: 'pve', summaryPt: 'Estrela Redentora: amplificação de cura em área (Healer PvE)' },
  Perk_EA_16_431: { id: 'Perk_EA_16_431', namePt: 'Estrela do Descanso', role: 'healer', mode: 'both', summaryPt: 'Estrela do Descanso: sustentação e recuperação contínua' },
  Perk_EA_36_431: { id: 'Perk_EA_36_431', namePt: 'Eco de Nébula', role: 'healer', mode: 'both', summaryPt: 'Eco de Nébula: +5% amplificação de cura em Restoring Constellation' },
  Perk_EA_46_431: { id: 'Perk_EA_46_431', namePt: 'Pulsação de Nébula', role: 'healer', mode: 'both', summaryPt: 'Pulsação de Nébula: +5% amplificação de cura e redução de dano' },
  Perk_EA_26_431: { id: 'Perk_EA_26_431', namePt: 'Ressonância da Nebulosa', role: 'healer', mode: 'both', summaryPt: 'Ressonância da Nebulosa: mitigação de dano para o grupo' },
  Perk_EA_48_431: { id: 'Perk_EA_48_431', namePt: 'Feitiço de Reversão', role: 'utility', mode: 'pvp', summaryPt: 'Feitiço de Reversão: utilidade defensiva/reversão de estado' },
  Perk_EA_22_431: { id: 'Perk_EA_22_431', namePt: 'Vontade de Fonsine', role: 'healer', mode: 'both', summaryPt: 'Vontade de Fonsine: suporte de cura e resistência' },

  // --- Espada & Escudo (Sword / SNS) — Tank PvE & PvP ---
  Perk_EA_54_431: { id: 'Perk_EA_54_431', namePt: 'Escudo Urrante', role: 'tank', requiredWeapon: 'Sword', mode: 'both', pveDpsMultiplierPct: 4, pvpDpsMultiplierPct: 5, summaryPt: 'Escudo Urrante: geração de ameaça e mitigação em Provoking Roar (Tank)' },
  Perk_EA_34_431: { id: 'Perk_EA_34_431', namePt: 'Grilhões Urrantes', role: 'tank', requiredWeapon: 'Sword', mode: 'both', pveDpsMultiplierPct: 3, pvpDpsMultiplierPct: 6, summaryPt: 'Grilhões Urrantes: controle de grupo e peel de linha de frente (Tank)' },
  Perk_EA_04_431: { id: 'Perk_EA_04_431', namePt: 'Rugido de Raiva', role: 'tank', requiredWeapon: 'Sword', mode: 'both', pveDpsMultiplierPct: 5, pvpDpsMultiplierPct: 5, summaryPt: 'Rugido de Raiva: provocação ofensiva e dano em área (Tank)' },
  Perk_EA_24_431: { id: 'Perk_EA_24_431', namePt: 'Aniquilação de Barreiras', role: 'pvp', mode: 'pvp', pveDpsMultiplierPct: 2, pvpDpsMultiplierPct: 10, summaryPt: 'Aniquilação de Barreiras: dano ampliado contra escudos (PvP)' },
  Perk_EA_45_431: { id: 'Perk_EA_45_431', namePt: 'Onda Punitiva', role: 'tank', mode: 'both', pveDpsMultiplierPct: 5, pvpDpsMultiplierPct: 7, summaryPt: 'Onda Punitiva: contra-ataque e controle em área' },
  Perk_EA_55_431: { id: 'Perk_EA_55_431', namePt: 'Retribuição Divina', role: 'tank', mode: 'both', pveDpsMultiplierPct: 5, pvpDpsMultiplierPct: 7, summaryPt: 'Retribuição Divina: dano reativo ao bloquear/receber golpes' },

  // --- Outros Núcleos de Equipamento (Lança / Fenda / Gravidade / Asa Sombria legado) ---
  Perk_EA_19_431: { id: 'Perk_EA_19_431', namePt: 'Torrente', role: 'dps', mode: 'both', pveDpsMultiplierPct: 7, pvpDpsMultiplierPct: 6, summaryPt: 'Torrente: dano contínuo em sequência' },
  Perk_EA_41_431: { id: 'Perk_EA_41_431', namePt: 'Fratura da Fenda', role: 'dps', mode: 'both', pveDpsMultiplierPct: 7, pvpDpsMultiplierPct: 7, summaryPt: 'Fratura da Fenda: quebra defensiva e dano em fenda' },
  Perk_EA_51_431: { id: 'Perk_EA_51_431', namePt: 'Gravidade', role: 'pvp', mode: 'pvp', pveDpsMultiplierPct: 3, pvpDpsMultiplierPct: 8, summaryPt: 'Gravidade: puxão/controle gravitacional em área' },
  Perk_EA_uniq_01_431: { id: 'Perk_EA_uniq_01_431', namePt: 'Barreira de Asa Sombria', role: 'tank', mode: 'both', summaryPt: 'Barreira de Asa Sombria (legado — convertido em passiva de peça Heroica)' },
  Perk_EA_uniq_02_431: { id: 'Perk_EA_uniq_02_431', namePt: 'Poder da Asa Sombria', role: 'dps', mode: 'both', pveDpsMultiplierPct: 6, pvpDpsMultiplierPct: 6, summaryPt: 'Poder da Asa Sombria (legado — convertido em passiva de peça Heroica)' },

  // ============================================================================
  // 3. NÚCLEOS DE ARMA ARCHBOSS / CHEFE / DRAGÃO / ATIRAT (slot: weapon — 52)
  // ============================================================================
  // --- Arco (Bow) ---
  Perk_bow_aa_t5_boss_003: { id: 'Perk_bow_aa_t5_boss_003', namePt: 'Última Tentativa Nobre', role: 'dps', requiredWeapon: 'Bow', mode: 'both', pveDpsMultiplierPct: 22, pvpDpsMultiplierPct: 12, summaryPt: 'Última Tentativa Nobre (Lofty Last Shot): +500 Crit e -3s CDR em Disparo Preciso (combo obrigatório c/ Olho de Ventius!)' },
  Perk_bow_aa_t1_nomal_002: { id: 'Perk_bow_aa_t1_nomal_002', namePt: 'Bombardeio de Tevent', role: 'dps', requiredWeapon: 'Bow', mode: 'both', pveDpsMultiplierPct: 11, pvpDpsMultiplierPct: 10, summaryPt: 'Bombardeio de Tevent: chuva explosiva adicional em disparos do Arco (+11% DPS)' },
  Perk_bow_aa_t1_nomal_009: { id: 'Perk_bow_aa_t1_nomal_009', namePt: 'Bombardeio de Tevent em Fúria', role: 'dps', requiredWeapon: 'Bow', mode: 'both', pveDpsMultiplierPct: 15, pvpDpsMultiplierPct: 13, summaryPt: 'Bombardeio de Tevent em Fúria: versão aprimorada (+15% DPS)' },
  Perk_bow_aa_t2_polymorph_001: { id: 'Perk_bow_aa_t2_polymorph_001', namePt: 'Frieza da Noa Diluviana', role: 'dps', requiredWeapon: 'Bow', mode: 'both', pveDpsMultiplierPct: 10, pvpDpsMultiplierPct: 10, summaryPt: 'Frieza da Noa Diluviana: dano gélido + controle no Arco (+10% DPS)' },
  Perk_bow_aa_S1_arch_001: { id: 'Perk_bow_aa_S1_arch_001', namePt: 'Golpe do Dragão de Gelo', role: 'dps', requiredWeapon: 'Bow', mode: 'both', pveDpsMultiplierPct: 13, pvpDpsMultiplierPct: 11, summaryPt: 'Golpe do Dragão de Gelo: proc de dragão em acertos de Arco (+13% DPS)' },
  Perk_bow_aa_t2_boss_001: { id: 'Perk_bow_aa_t2_boss_001', namePt: 'Picada do Leviatã', role: 'dps', requiredWeapon: 'Bow', mode: 'both', pveDpsMultiplierPct: 9, pvpDpsMultiplierPct: 8, summaryPt: 'Picada do Leviatã: dano extra de veneno/perfuração (+9% DPS)' },
  Perk_bow_aa_S1_000: { id: 'Perk_bow_aa_S1_000', namePt: 'Picada do Leviatã em Fúria', role: 'dps', requiredWeapon: 'Bow', mode: 'both', pveDpsMultiplierPct: 12, pvpDpsMultiplierPct: 10, summaryPt: 'Picada do Leviatã em Fúria: versão aprimorada (+12% DPS)' },

  // --- Balestra (Crossbow) ---
  Perk_crossbow_aa_t5_boss_003: { id: 'Perk_crossbow_aa_t5_boss_003', namePt: 'Fragmento de Akman', role: 'dps', requiredWeapon: 'Crossbow', mode: 'both', pveDpsMultiplierPct: 15, pvpDpsMultiplierPct: 11, summaryPt: 'Fragmento de Akman: hits extras multiplicando Bônus de Dano (+15% DPS PvE)' },
  Perk_crossbow_aa_S1_000: { id: 'Perk_crossbow_aa_S1_000', namePt: 'Fragmento de Akman em Fúria', role: 'dps', requiredWeapon: 'Crossbow', mode: 'both', pveDpsMultiplierPct: 19, pvpDpsMultiplierPct: 14, summaryPt: 'Fragmento de Akman em Fúria: rei de Bônus de Dano alvo único (+19% DPS PvE)' },
  Perk_crossbow_aa_t2_polymorph_002: { id: 'Perk_crossbow_aa_t2_polymorph_002', namePt: 'Pântano do Gigante Cordy', role: 'dps', requiredWeapon: 'Crossbow', mode: 'both', pveDpsMultiplierPct: 12, pvpDpsMultiplierPct: 14, summaryPt: 'Pântano do Gigante Cordy: explosão 400–450% em Gale + -20% CDR Barragem (+12% DPS)' },
  Perk_crossbow_aa_t2_polymorph_001: { id: 'Perk_crossbow_aa_t2_polymorph_001', namePt: 'Veneno Corruptivo da Rainha Bellandir', role: 'dps', requiredWeapon: 'Crossbow', mode: 'both', pveDpsMultiplierPct: 11, pvpDpsMultiplierPct: 9, summaryPt: 'Veneno Corruptivo de Bellandir: veneno sustentado na Balestra (+11% DPS)' },
  Perk_crossbow_aa_t2_polymorph_003: { id: 'Perk_crossbow_aa_t2_polymorph_003', namePt: 'Veneno Corruptivo da Rainha Bellandir em Fúria', role: 'dps', requiredWeapon: 'Crossbow', mode: 'both', pveDpsMultiplierPct: 14, pvpDpsMultiplierPct: 11, summaryPt: 'Veneno Corruptivo de Bellandir em Fúria (+14% DPS)' },
  Perk_crossbow_aa_S1_arch_001: { id: 'Perk_crossbow_aa_S1_arch_001', namePt: 'Chama de Atirat', role: 'dps', requiredWeapon: 'Crossbow', mode: 'both', pveDpsMultiplierPct: 14, pvpDpsMultiplierPct: 12, summaryPt: 'Chama de Atirat: proc flamejante de Balestra (+14% DPS)' },

  // --- Adaga (Dagger) ---
  Perk_dagger_aa_t2_polymorph_001: { id: 'Perk_dagger_aa_t2_polymorph_001', namePt: 'Fúria Impetuosa de Tevent', role: 'dps', requiredWeapon: 'Dagger', mode: 'both', pveDpsMultiplierPct: 10, pvpDpsMultiplierPct: 14, summaryPt: 'Fúria Impetuosa de Tevent: reset de furtividade/burst com Adagas' },
  Perk_dagger_aa_t2_polymorph_002: { id: 'Perk_dagger_aa_t2_polymorph_002', namePt: 'Fúria Impetuosa de Tevent em Fúria', role: 'dps', requiredWeapon: 'Dagger', mode: 'both', pveDpsMultiplierPct: 13, pvpDpsMultiplierPct: 17, summaryPt: 'Fúria Impetuosa de Tevent em Fúria' },
  Perk_dagger_aa_S1_arch_001: { id: 'Perk_dagger_aa_S1_arch_001', namePt: 'Garra de Atirat', role: 'dps', requiredWeapon: 'Dagger', mode: 'both', pveDpsMultiplierPct: 13, pvpDpsMultiplierPct: 12, summaryPt: 'Garra de Atirat: proc de dano extra com Adagas (+13% DPS)' },
  Perk_dagger_aa_t2_boss_002: { id: 'Perk_dagger_aa_t2_boss_002', namePt: 'Espectro do Leviatã', role: 'dps', requiredWeapon: 'Dagger', mode: 'both', pveDpsMultiplierPct: 9, pvpDpsMultiplierPct: 9, summaryPt: 'Espectro do Leviatã: dano adicional em ataques críticos de Adaga' },
  Perk_dagger_aa_S1_000: { id: 'Perk_dagger_aa_S1_000', namePt: 'Espectro do Leviatã em Fúria', role: 'dps', requiredWeapon: 'Dagger', mode: 'both', pveDpsMultiplierPct: 12, pvpDpsMultiplierPct: 12, summaryPt: 'Espectro do Leviatã em Fúria (+12% DPS)' },
  Perk_dagger_aa_t2_boss_001: { id: 'Perk_dagger_aa_t2_boss_001', namePt: 'Barreira da Noa Diluviana', role: 'pvp', requiredWeapon: 'Dagger', mode: 'pvp', pveDpsMultiplierPct: 3, pvpDpsMultiplierPct: 9, summaryPt: 'Barreira da Noa Diluviana: sobrevivência em lutas PvP' },

  // --- Manopla (Gauntlet) ---
  Perk_gauntlet_aa_S1_arch_001: { id: 'Perk_gauntlet_aa_S1_arch_001', namePt: 'Bênção do Último Dragão', role: 'dps', requiredWeapon: 'Gauntlet', mode: 'both', pveDpsMultiplierPct: 14, pvpDpsMultiplierPct: 10, summaryPt: 'Bênção do Último Dragão (Manopla): +1 Dano Base por 6s ao aplicar Sangramento (até 100× = +100 Dano Base) +0,5s Bloqueio (+14% PvE)' },
  Perk_gauntlet_aa_t2_arch_001: { id: 'Perk_gauntlet_aa_t2_arch_001', namePt: 'Campo Gravitacional da Rainha Bellandir', role: 'dps', requiredWeapon: 'Gauntlet', mode: 'both', pveDpsMultiplierPct: 10, pvpDpsMultiplierPct: 12, summaryPt: 'Campo Gravitacional de Bellandir: puxão + dano em área nas Manoplas' },
  Perk_gauntlet_aa_t2_arch_002: { id: 'Perk_gauntlet_aa_t2_arch_002', namePt: 'Campo Gravitacional da Rainha Bellandir em Fúria', role: 'dps', requiredWeapon: 'Gauntlet', mode: 'both', pveDpsMultiplierPct: 13, pvpDpsMultiplierPct: 15, summaryPt: 'Campo Gravitacional de Bellandir em Fúria (+13% DPS)' },
  Perk_gauntlet_aa_S1_000: { id: 'Perk_gauntlet_aa_S1_000', namePt: 'Incineração do Leviatã em Fúria', role: 'dps', requiredWeapon: 'Gauntlet', mode: 'both', pveDpsMultiplierPct: 13, pvpDpsMultiplierPct: 11, summaryPt: 'Incineração do Leviatã em Fúria (+13% DPS)' },
  Perk_gauntlet_aa_t2_arch_003: { id: 'Perk_gauntlet_aa_t2_arch_003', namePt: 'Torrente da Noa Diluviana', role: 'dps', requiredWeapon: 'Gauntlet', mode: 'both', pveDpsMultiplierPct: 10, pvpDpsMultiplierPct: 10, summaryPt: 'Torrente da Noa Diluviana: dano de água/gelo nas Manoplas' },
  Perk_gauntlet_aa_t2_arch_004: { id: 'Perk_gauntlet_aa_t2_arch_004', namePt: 'Torrente da Noa Diluviana em Fúria', role: 'dps', requiredWeapon: 'Gauntlet', mode: 'both', pveDpsMultiplierPct: 13, pvpDpsMultiplierPct: 12, summaryPt: 'Torrente da Noa Diluviana em Fúria (+13% DPS)' },

  // --- Espada Grande (Sword2h / GS) ---
  Perk_sword2h_aa_t2_polymorph_001: { id: 'Perk_sword2h_aa_t2_polymorph_001', namePt: 'Armadilha do Desespero de Tevent', role: 'dps', requiredWeapon: 'Sword2h', mode: 'both', pveDpsMultiplierPct: 11, pvpDpsMultiplierPct: 12, summaryPt: 'Armadilha do Desespero de Tevent: choque explosivo de GS (+11% DPS)' },
  Perk_sword2h_aa_t2_polymorph_002: { id: 'Perk_sword2h_aa_t2_polymorph_002', namePt: 'Armadilha do Desespero de Tevent em Fúria', role: 'dps', requiredWeapon: 'Sword2h', mode: 'both', pveDpsMultiplierPct: 14, pvpDpsMultiplierPct: 15, summaryPt: 'Armadilha do Desespero de Tevent em Fúria (+14% DPS)' },
  Perk_sword2h_aa_S1_arch_001: { id: 'Perk_sword2h_aa_S1_arch_001', namePt: 'Contra-ataque do Dragão', role: 'dps', requiredWeapon: 'Sword2h', mode: 'both', pveDpsMultiplierPct: 13, pvpDpsMultiplierPct: 13, summaryPt: 'Contra-ataque do Dragão: burst de GS (+13% DPS)' },
  Perk_sword2h_aa_t5_boss_003: { id: 'Perk_sword2h_aa_t5_boss_003', namePt: 'Crueldade de Pakilo Naru', role: 'dps', requiredWeapon: 'Sword2h', mode: 'both', pveDpsMultiplierPct: 10, pvpDpsMultiplierPct: 10, summaryPt: 'Crueldade de Pakilo Naru: dano físico pesado em GS (+10% DPS)' },
  Perk_sword2h_aa_S1_000: { id: 'Perk_sword2h_aa_S1_000', namePt: 'Crueldade de Pakilo Naru em Fúria', role: 'dps', requiredWeapon: 'Sword2h', mode: 'both', pveDpsMultiplierPct: 13, pvpDpsMultiplierPct: 13, summaryPt: 'Crueldade de Pakilo Naru em Fúria (+13% DPS)' },
  Perk_sword2h_aa_t2_boss_002: { id: 'Perk_sword2h_aa_t2_boss_002', namePt: 'Veneno de Esporo do Gigante Cordy', role: 'dps', requiredWeapon: 'Sword2h', mode: 'both', pveDpsMultiplierPct: 12, pvpDpsMultiplierPct: 12, summaryPt: 'Veneno de Esporo do Gigante Cordy: veneno em área para GS (+12% DPS)' },

  // --- Cajado (Staff) ---
  Perk_staff_aa_t5_boss_003: { id: 'Perk_staff_aa_t5_boss_003', namePt: 'Fúria de Daigon', role: 'dps', requiredWeapon: 'Staff', mode: 'both', pveDpsMultiplierPct: 12, pvpDpsMultiplierPct: 10, summaryPt: 'Fúria de Daigon: dano flamejante contínuo no Cajado (+12% DPS)' },
  Perk_staff_aa_S1_000: { id: 'Perk_staff_aa_S1_000', namePt: 'Fúria de Daigon Enfurecida', role: 'dps', requiredWeapon: 'Staff', mode: 'both', pveDpsMultiplierPct: 15, pvpDpsMultiplierPct: 12, summaryPt: 'Fúria de Daigon Enfurecida (+15% DPS)' },
  Perk_staff_aa_t2_polymorph_001: { id: 'Perk_staff_aa_t2_polymorph_001', namePt: 'Granizo da Noa Diluviana', role: 'dps', requiredWeapon: 'Staff', mode: 'both', pveDpsMultiplierPct: 11, pvpDpsMultiplierPct: 12, summaryPt: 'Granizo da Noa Diluviana: dano em área + controle gélido' },
  Perk_staff_aa_t1_nomal_004: { id: 'Perk_staff_aa_t1_nomal_004', namePt: 'Inseto Explosivo da Rainha Bellandir', role: 'dps', requiredWeapon: 'Staff', mode: 'both', pveDpsMultiplierPct: 12, pvpDpsMultiplierPct: 12, summaryPt: 'Inseto Explosivo de Bellandir: explosões em cadeia (+12% DPS)' },
  Perk_staff_aa_t1_nomal_009: { id: 'Perk_staff_aa_t1_nomal_009', namePt: 'Inseto Explosivo da Rainha Bellandir em Fúria', role: 'dps', requiredWeapon: 'Staff', mode: 'both', pveDpsMultiplierPct: 15, pvpDpsMultiplierPct: 15, summaryPt: 'Inseto Explosivo de Bellandir em Fúria (+15% DPS)' },

  // --- Varinha (Wand) ---
  Perk_wand_aa_t2_polymorph_001: { id: 'Perk_wand_aa_t2_polymorph_001', namePt: 'Fome de Tevent', role: 'dps', requiredWeapon: 'Wand', mode: 'both', pveDpsMultiplierPct: 12, pvpDpsMultiplierPct: 10, summaryPt: 'Fome de Tevent: DoT de dano médio fixo + Heavy snapshot (+12% DPS)' },
  Perk_wand_aa_t2_polymorph_003: { id: 'Perk_wand_aa_t2_polymorph_003', namePt: 'Fome de Tevent em Fúria', role: 'dps', requiredWeapon: 'Wand', mode: 'both', pveDpsMultiplierPct: 15, pvpDpsMultiplierPct: 12, summaryPt: 'Fome de Tevent em Fúria: DoT aprimorado + explosão de maldição (+15% DPS)' },
  Perk_wand_aa_t1_normal_011: { id: 'Perk_wand_aa_t1_normal_011', namePt: 'Devastação de Deckman', role: 'dps', requiredWeapon: 'Wand', mode: 'both', pveDpsMultiplierPct: 11, pvpDpsMultiplierPct: 10, summaryPt: 'Devastação de Deckman: feixe/dano contínuo mágico (+11% DPS)' },
  Perk_wand_aa_S1_000: { id: 'Perk_wand_aa_S1_000', namePt: 'Devastação de Deckman em Fúria', role: 'dps', requiredWeapon: 'Wand', mode: 'both', pveDpsMultiplierPct: 14, pvpDpsMultiplierPct: 12, summaryPt: 'Devastação de Deckman em Fúria (+14% DPS)' },
  Perk_wand_aa_t5_boss_001: { id: 'Perk_wand_aa_t5_boss_001', namePt: 'Emboscada do Pecado Nefasto', role: 'dps', requiredWeapon: 'Wand', mode: 'both', pveDpsMultiplierPct: 10, pvpDpsMultiplierPct: 10, summaryPt: 'Emboscada do Pecado Nefasto: burst de maldição (+10% DPS)' },
  Perk_wand_aa_S1_arch_001: { id: 'Perk_wand_aa_S1_arch_001', namePt: 'Bênção do Dragão', role: 'healer', requiredWeapon: 'Wand', mode: 'both', summaryPt: 'Bênção do Dragão: utilidade de suporte/cura na Varinha' },
  Perk_wand_aa_t2_polymorph_002: { id: 'Perk_wand_aa_t2_polymorph_002', namePt: 'Bênção do Gigante Cordy', role: 'healer', requiredWeapon: 'Wand', mode: 'both', summaryPt: 'Bênção do Gigante Cordy: cura e sustentação na Varinha' },

  // --- Lança (Spear) ---
  Perk_spear_aa_t1_Arch_004: { id: 'Perk_spear_aa_t1_Arch_004', namePt: 'Fome da Rainha Bellandir', role: 'dps', requiredWeapon: 'Spear', mode: 'both', pveDpsMultiplierPct: 12, pvpDpsMultiplierPct: 12, summaryPt: 'Fome de Bellandir (Lança): explosão em área (+12% DPS)' },
  Perk_spear_aa_t1_Arch_005: { id: 'Perk_spear_aa_t1_Arch_005', namePt: 'Fome da Rainha Bellandir em Fúria', role: 'dps', requiredWeapon: 'Spear', mode: 'both', pveDpsMultiplierPct: 15, pvpDpsMultiplierPct: 15, summaryPt: 'Fome de Bellandir em Fúria (Lança) (+15% DPS)' },
  Perk_spear_aa2_t1_Arch_005: { id: 'Perk_spear_aa2_t1_Arch_005', namePt: 'Ondas da Noa Diluviana', role: 'dps', requiredWeapon: 'Spear', mode: 'both', pveDpsMultiplierPct: 11, pvpDpsMultiplierPct: 11, summaryPt: 'Ondas da Noa Diluviana (Lança): cleave/controle (+11% DPS)' },
  Perk_spear_aa2_t1_normal_002: { id: 'Perk_spear_aa2_t1_normal_002', namePt: 'Barreira de Pakilo Naru', role: 'tank', requiredWeapon: 'Spear', mode: 'both', pveDpsMultiplierPct: 4, pvpDpsMultiplierPct: 8, summaryPt: 'Barreira de Pakilo Naru (Lança): escudo e sobrevivência' },
  Perk_spear_aa_S1_000: { id: 'Perk_spear_aa_S1_000', namePt: 'Barreira de Pakilo Naru em Fúria', role: 'tank', requiredWeapon: 'Spear', mode: 'both', pveDpsMultiplierPct: 6, pvpDpsMultiplierPct: 10, summaryPt: 'Barreira de Pakilo Naru em Fúria (Lança)' },

  // --- Espada & Escudo (Sword / SNS) ---
  Perk_sword_aa_t2_polymorph_001: { id: 'Perk_sword_aa_t2_polymorph_001', namePt: 'Areia Movediça da Rainha Bellandir', role: 'tank', requiredWeapon: 'Sword', mode: 'both', pveDpsMultiplierPct: 5, pvpDpsMultiplierPct: 10, summaryPt: 'Areia Movediça de Bellandir (SNS): puxão em área + aggro/CC' },
  Perk_sword_aa_t2_polymorph_002: { id: 'Perk_sword_aa_t2_polymorph_002', namePt: 'Areia Movediça da Rainha Bellandir em Fúria', role: 'tank', requiredWeapon: 'Sword', mode: 'both', pveDpsMultiplierPct: 7, pvpDpsMultiplierPct: 12, summaryPt: 'Areia Movediça de Bellandir em Fúria (SNS)' },
  Perk_sword_aa_t1_normal_009: { id: 'Perk_sword_aa_t1_normal_009', namePt: 'Tempestade de Daigon', role: 'tank', requiredWeapon: 'Sword', mode: 'both', pveDpsMultiplierPct: 7, pvpDpsMultiplierPct: 8, summaryPt: 'Tempestade de Daigon (SNS): dano em área para Tank' },
  Perk_sword_aa_S1_000: { id: 'Perk_sword_aa_S1_000', namePt: 'Tempestade de Daigon Em Fúria', role: 'tank', requiredWeapon: 'Sword', mode: 'both', pveDpsMultiplierPct: 10, pvpDpsMultiplierPct: 10, summaryPt: 'Tempestade de Daigon em Fúria (SNS)' },
  Perk_sword_aa_t2_boss_001: { id: 'Perk_sword_aa_t2_boss_001', namePt: 'Toque da Noa Diluviana', role: 'tank', requiredWeapon: 'Sword', mode: 'both', pveDpsMultiplierPct: 5, pvpDpsMultiplierPct: 9, summaryPt: 'Toque da Noa Diluviana (SNS): controle gélido de linha de frente' },
}

export interface AppliedSkillCoreEffects {
  dpsMultiplier: number
  statDeltas: Partial<BuildStats>
  summaries: string[]
}

/**
 * Avalia os núcleos ativos (weapon / armor / accessory) respeitando:
 * - compatibilidade de arma equipada
 * - modo PvE vs PvP
 * - grupos de não-acúmulo (ex.: lightning_amp — prevalece o maior)
 */
export function evaluateActiveSkillCoreEffects(
  activeCoreIds: string[],
  equippedWeaponCategories: Set<string>,
  context: 'pve' | 'pvp' = 'pve',
): AppliedSkillCoreEffects {
  const statDeltas: Partial<BuildStats> = {}
  const summaries: string[] = []
  let stackingMultPct = 0
  const nonStackingGroups = new Map<string, { pct: number; summary: string }>()

  for (const rawId of activeCoreIds) {
    if (!rawId) continue
    const def = SKILL_CORE_EFFECTS[rawId]
    if (!def) continue
    if (def.requiredWeapon && !equippedWeaponCategories.has(def.requiredWeapon)) continue

    if (def.statBonuses) {
      for (const [k, v] of Object.entries(def.statBonuses)) {
        if (typeof v === 'number' && v !== 0) {
          const sk = k as keyof BuildStats
          statDeltas[sk] = Number(((statDeltas[sk] ?? 0) + v).toFixed(3))
        }
      }
    }

    const pct = context === 'pvp' ? (def.pvpDpsMultiplierPct ?? 0) : (def.pveDpsMultiplierPct ?? 0)
    if (def.nonStackingGroup) {
      const prev = nonStackingGroups.get(def.nonStackingGroup)
      if (!prev || pct > prev.pct) {
        nonStackingGroups.set(def.nonStackingGroup, { pct, summary: def.summaryPt })
      }
    } else {
      stackingMultPct += pct
      summaries.push(def.summaryPt)
    }
  }

  for (const entry of nonStackingGroups.values()) {
    stackingMultPct += entry.pct
    summaries.push(entry.summary)
  }

  return {
    dpsMultiplier: Math.max(0.1, Number((1 + stackingMultPct / 100).toFixed(4))),
    statDeltas,
    summaries,
  }
}

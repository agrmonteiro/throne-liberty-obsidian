import type { Build, CharacterProfile } from './types'
import type { PlayerGoal } from '../store/useSettings'
import {
  calcTrueDps,
  calcSensitivity,
  critChanceFromStat,
  heavyChanceFromStat,
  glancingChanceFromStat,
  missChanceFromStat,
} from './calculator'
import {
  EQUIPMENT_BY_UID,
  getSlotLabel,
  getItemDisplayName,
  computeItemSwapDeltas,
} from './equipmentCatalog'
import { simulateUpgradeOption } from './upgradeAnalysis'

export type TrafficLight = 'green' | 'yellow' | 'red'

export interface CoachIndicator {
  key: 'crit' | 'heavy' | 'speed' | 'accuracy'
  label: string
  valueText: string
  status: TrafficLight
  tooltip: string
  advice: string
}

export interface CoachQuickWin {
  id: string
  kind: 'free-swap' | 'stat-focus' | 'bis-plan'
  badge: string
  title: string
  detail: string
  impactLabel?: string
  actionLabel: string
  targetPage: 'bisoptimizer' | 'character' | 'comparator' | 'settings'
}

export interface BuildCoachReport {
  goal: PlayerGoal
  trueDps: number
  indicators: CoachIndicator[]
  quickWins: CoachQuickWin[]
}

export const PLAYER_GOAL_META: Record<PlayerGoal, { icon: string; label: string; labelEn: string; shortDesc: string; shortDescEn: string }> = {
  'pve-boss': {
    icon: '🐉',
    label: 'Chefes (PvE)',
    labelEn: 'Bosses (PvE)',
    shortDesc: 'Foco em DPS máximo em lutas de até 1 min (World/Guild Boss)',
    shortDescEn: 'Maximum DPS focus for ≤1 min fights (World / Guild Boss)',
  },
  'pve-dungeon': {
    icon: '🏰',
    label: 'Masmorras',
    labelEn: 'Dungeons',
    shortDesc: 'Equilíbrio entre dano contínuo, recarga rápida e consistência',
    shortDescEn: 'Balance between sustained DPS, fast cooldowns, and consistency',
  },
  'pvp-small': {
    icon: '⚔️',
    label: 'PvP Pequeno',
    labelEn: 'Small-Scale PvP',
    shortDesc: 'Prioriza Acerto contra esquiva e burst em lutas curtas',
    shortDescEn: 'Prioritizes Hit vs Evasion and burst in short skirmishes',
  },
  'pvp-gvg': {
    icon: '🛡️',
    label: 'PvP GvG / Cerco',
    labelEn: 'GvG / Siege PvP',
    shortDesc: 'Sustentação, Acerto alto e impacto em grupo',
    shortDescEn: 'Survivability, high Hit, and large-scale group impact',
  },
}

const STAT_PLAIN_TIPS: Record<string, { namePt: string; nameEn: string; howToImprove: string; howToImproveEn: string }> = {
  critHitChance: {
    namePt: 'Chance de Crítico',
    nameEn: 'Critical Hit Chance',
    howToImprove: 'Adicione traits de Crítico nas armas/acessórios, suba Destreza ou use runas de ataque.',
    howToImproveEn: 'Add Critical Hit traits on weapons/accessories, push Dexterity, or equip attack runes.',
  },
  bossCritChance: {
    namePt: 'Crítico contra Chefes',
    nameEn: 'Boss Critical Hit',
    howToImprove: 'Priorize runas/artefatos ou bônus de Crítico contra Chefes.',
    howToImproveEn: 'Prioritize Boss Critical Hit runes, artifacts, or set bonuses.',
  },
  heavyAttackChance: {
    namePt: 'Ataque Pesado (Dano 2×)',
    nameEn: 'Heavy Attack Chance (2×)',
    howToImprove: 'Priorize traits de Ataque Pesado nas armas/luvas, suba Força ou equipe runas de Ataque Pesado.',
    howToImproveEn: 'Prioritize Heavy Attack traits on weapons/gloves, raise Strength, or slot Heavy Attack runes.',
  },
  bossHeavyChance: {
    namePt: 'Ataque Pesado contra Chefes',
    nameEn: 'Boss Heavy Attack',
    howToImprove: 'Ótimo multiplicador em World/Guild Boss — vale buscar em runas e artefatos.',
    howToImproveEn: 'Top multiplier for World/Guild Bosses — look for it on runes and artifacts.',
  },
  critDmgPct: {
    namePt: 'Dano Crítico %',
    nameEn: 'Critical Damage %',
    howToImprove: 'Aumente via bônus de conjunto (set), maestrias ou habilidades passivas.',
    howToImproveEn: 'Increase via gear set bonuses, weapon masteries, or passive skills.',
  },
  heavyAttackDmgComp: {
    namePt: 'Dano de Ataque Pesado %',
    nameEn: 'Heavy Attack Damage %',
    howToImprove: 'Conjuntos como Pacto Verde-Gris (com Força alta) escalam muito este atributo.',
    howToImproveEn: 'Sets scaling with high Strength strongly amplify Heavy Attack Damage.',
  },
  skillDmgBoost: {
    namePt: 'Aumento de Dano de Habilidade',
    nameEn: 'Skill Damage Boost',
    howToImprove: 'Traits de Skill Damage Boost nos acessórios, runas e núcleos de habilidade.',
    howToImproveEn: 'Skill Damage Boost traits on accessories, runes, and skill cores.',
  },
  bonusDmg: {
    namePt: 'Dano Bônus',
    nameEn: 'Bonus Damage',
    howToImprove: 'Excelente para armas de vários hits (Adaga, Besta, Manopla) via traits e runas.',
    howToImproveEn: 'Huge for multi-hit weapons (Daggers, Crossbow, Gauntlets) via traits and runes.',
  },
  cdrPct: {
    namePt: 'Velocidade de Recarga',
    nameEn: 'Cooldown Speed (CDR)',
    howToImprove: 'Reduz o tempo de espera das suas skills — priorize em acessórios, elmo e Sabedoria.',
    howToImproveEn: 'Reduces skill downtime — prioritize on accessories, helmet, and Wisdom.',
  },
  attackSpeedPct: {
    namePt: 'Velocidade de Ataque',
    nameEn: 'Attack Speed',
    howToImprove: 'Acelera animações e encaixa mais skills na janela de burst (Destreza + traits/set).',
    howToImproveEn: 'Speeds up animations and fits more skills inside burst windows (Dexterity + traits/sets).',
  },
  speciesDmgBoost: {
    namePt: 'Ampliação por Espécie',
    nameEn: 'Species Damage Boost',
    howToImprove: 'Soma direto no dano base contra o tipo do chefe — ótimo em runas/artefatos.',
    howToImproveEn: 'Adds directly to base damage against the boss species — great on runes/artifacts/enchants.',
  },
}

export function buildCoachReport(
  build: Build | null,
  character: CharacterProfile | null,
  goal: PlayerGoal,
  lang: 'pt-BR' | 'en' = 'pt-BR',
): BuildCoachReport | null {
  if (!build) return null
  const isEn = lang !== 'pt-BR'
  const tr = (pt: string, en: string) => (isEn ? en : pt)
  const stats = build.stats
  const isPvp = goal === 'pvp-small' || goal === 'pvp-gvg'

  const critStat = stats.critHitChance + (isPvp ? 0 : (stats.bossCritChance || 0))
  const heavyStat = stats.heavyAttackChance + (isPvp ? 0 : (stats.bossHeavyChance || 0))
  const critPct = critChanceFromStat(critStat, stats.targetEndurance) * 100
  const heavyPct = heavyChanceFromStat(heavyStat, stats.targetHeavyEvasion || 0) * 100
  const glancingPct = glancingChanceFromStat(critStat, stats.targetEndurance) * 100
  const missPct = missChanceFromStat(stats.hitChance ?? 0, stats.targetEvasion) * 100

  const critGreen = isPvp ? 45 : 55
  const critYellow = isPvp ? 30 : 40
  const heavyGreen = isPvp ? 35 : 45
  const heavyYellow = isPvp ? 22 : 30

  const indicators: CoachIndicator[] = [
    {
      key: 'crit',
      label: tr('Crítico', 'Critical Hit'),
      valueText: `${critPct.toFixed(1)}%`,
      status: critPct >= critGreen ? 'green' : critPct >= critYellow ? 'yellow' : 'red',
      tooltip: tr('Chance de acertar o dano máximo da sua arma + bônus de Dano Crítico.', 'Chance to roll maximum weapon damage + Critical Damage bonus.'),
      advice: critPct >= critGreen
        ? tr('Ótima taxa de crítico!', 'Great critical hit rate!')
        : tr('Abaixo do ideal — traits de Crítico e Destreza trazem retorno imediato.', 'Below target — Critical Hit traits and Dexterity give immediate gains.'),
    },
    {
      key: 'heavy',
      label: tr('Ataque Pesado', 'Heavy Attack'),
      valueText: `${heavyPct.toFixed(1)}%`,
      status: heavyPct >= heavyGreen ? 'green' : heavyPct >= heavyYellow ? 'yellow' : 'red',
      tooltip: tr('Chance de o golpe causar praticamente o dobro de dano (2×).', 'Chance for a hit to deal double damage (2× base + Heavy Damage %).'),
      advice: heavyPct >= heavyGreen
        ? tr('Excelente taxa de Heavy Attack!', 'Excellent Heavy Attack rate!')
        : tr('Um dos maiores multiplicadores do jogo — vale priorizar em traits e runas.', 'One of the strongest multipliers in the game — prioritize in traits and runes.'),
    },
    {
      key: 'speed',
      label: tr('Ritmo (Vel. / Recarga)', 'Tempo (AS / CDR)'),
      valueText: `${stats.attackSpeedPct.toFixed(0)}% / ${stats.cdrPct.toFixed(0)}%`,
      status: (stats.attackSpeedPct >= 22 && stats.cdrPct >= 22)
        ? 'green'
        : (stats.attackSpeedPct >= 12 || stats.cdrPct >= 12)
          ? 'yellow'
          : 'red',
      tooltip: tr('Velocidade de Ataque acelera animações; Recarga (CDR) reduz o tempo de espera das skills.', 'Attack Speed speeds up animations; Cooldown Speed reduces skill downtime.'),
      advice: (stats.attackSpeedPct >= 22 && stats.cdrPct >= 22)
        ? tr('Bom ritmo de habilidades.', 'Solid skill rotation tempo.')
        : tr('Gargalo de velocidade — melhorar Recarga ou Vel. de Ataque aumenta seu DPS real.', 'Speed bottleneck — raising CDR or Attack Speed boosts real DPS.'),
    },
    {
      key: 'accuracy',
      label: tr('Acerto vs Esquiva', 'Hit vs Evasion'),
      valueText: missPct <= 0.5 && glancingPct <= 0.5 ? tr('Limpo', 'Clean') : tr(`${(missPct + glancingPct).toFixed(1)}% perda`, `${(missPct + glancingPct).toFixed(1)}% loss`),
      status: missPct <= 2 && glancingPct <= 2 ? 'green' : missPct <= 10 ? 'yellow' : 'red',
      tooltip: tr('Mede se seus golpes estão errando (Esquiva) ou batendo fraco (Glancing).', 'Measures whether hits are missing (Evasion) or glancing (Endurance).'),
      advice: missPct <= 2 && glancingPct <= 2
        ? tr('Sem perda relevante contra o alvo.', 'No meaningful accuracy loss against this target.')
        : tr('Você está perdendo dano por Esquiva/Tolerância — suba Acerto (Hit) ou Crítico.', 'Losing damage to Evasion/Endurance — increase Hit or Critical Hit.'),
    },
  ]

  const quickWins: CoachQuickWin[] = []

  // 1. Procura a melhor troca GRÁTIS usando itens que o jogador já tem no baú/bolsa
  if (character && build.equippedSlots) {
    const ownedUids = Object.keys(character.ownedEquipment || {}).map(Number)
    let bestSwap: { slotLabel: string; from: string; to: string; deltaPct: number } | null = null
    for (const [slot, currUid] of Object.entries(build.equippedSlots)) {
      const curr = EQUIPMENT_BY_UID.get(currUid)
      if (!curr) continue
      for (const candUid of ownedUids) {
        if (candUid === currUid) continue
        const cand = EQUIPMENT_BY_UID.get(candUid)
        if (!cand || cand.slot !== curr.slot) continue
        if (curr.weaponCategory && cand.weaponCategory && curr.weaponCategory !== cand.weaponCategory) continue
        const deltas = computeItemSwapDeltas(curr, cand)
        const sim = simulateUpgradeOption(stats, deltas, 'trueDps')
        if (sim.deltaPct > 0.5 && (!bestSwap || sim.deltaPct > bestSwap.deltaPct)) {
          bestSwap = {
            slotLabel: getSlotLabel(curr.slot, isEn) || slot,
            from: getItemDisplayName(curr, isEn),
            to: getItemDisplayName(cand, isEn),
            deltaPct: sim.deltaPct,
          }
        }
      }
    }
    if (bestSwap) {
      quickWins.push({
        id: 'free-swap',
        kind: 'free-swap',
        badge: tr('GRÁTIS NO SEU BAÚ', 'FREE IN YOUR STORAGE'),
        title: tr(`Troque ${bestSwap.from} por ${bestSwap.to}`, `Swap ${bestSwap.from} → ${bestSwap.to}`),
        detail: tr(
          `Você já tem essa peça de ${bestSwap.slotLabel} no seu Arsenal sincronizado — basta equipar para subir seu DPS.`,
          `You already own this ${bestSwap.slotLabel} piece in your synced Arsenal — equip it for an instant DPS upgrade.`,
        ),
        impactLabel: `+${bestSwap.deltaPct.toFixed(1)}% DPS`,
        actionLabel: tr('Ver no Otimizador', 'Open BiS Optimizer'),
        targetPage: 'bisoptimizer',
      })
    }
  }

  // 2. Maior gargalo de atributo pela sensibilidade real
  const topSens = calcSensitivity(stats)[0]
  if (topSens) {
    const tip = STAT_PLAIN_TIPS[topSens.attr] ?? {
      namePt: topSens.label,
      nameEn: topSens.label,
      howToImprove: 'Priorize este atributo nas próximas peças, traits e runas.',
      howToImproveEn: 'Prioritize this stat on your next gear pieces, traits, and runes.',
    }
    quickWins.push({
      id: 'stat-focus',
      kind: 'stat-focus',
      badge: tr('MAIOR RETORNO AGORA', 'HIGHEST ROI RIGHT NOW'),
      title: tr(`Foque em ${tip.namePt}`, `Focus on ${tip.nameEn}`),
      detail: isEn ? tip.howToImproveEn : tip.howToImprove,
      impactLabel: tr('Prioridade #1', 'Priority #1'),
      actionLabel: tr('Simular BiS', 'Simulate BiS'),
      targetPage: 'bisoptimizer',
    })
  }

  // 3. Próximo passo de evolução (BiS global ou conectar IA via MCP)
  if (quickWins.length < 3) {
    const hasOwned = Boolean(character && Object.keys(character.ownedEquipment || {}).length > 0)
    quickWins.push({
      id: 'bis-plan',
      kind: 'bis-plan',
      badge: tr('PRÓXIMO PASSO', 'NEXT STEP'),
      title: hasOwned
        ? tr('Descubra o melhor conjunto completo do seu baú', 'Find the best full BiS setup from your storage')
        : tr('Conecte uma IA (Claude / Ollama) para tirar dúvidas da sua build', 'Connect an AI (Claude / Cursor / Ollama) to analyze your build'),
      detail: hasOwned
        ? tr('O Otimizador BiS testa milhares de combinações respeitando o limite de 130 nos atributos e bônus de conjunto.', 'The BiS Optimizer evaluates thousands of combinations respecting the 130 attribute cap, Heroic cores, and set bonuses.')
        : tr('Em Configurações → Assistentes de IA (MCP), conecte em 1 clique para perguntar o que farmar em linguagem natural.', 'In Settings → AI Assistants (MCP), connect in 1 click to ask what to farm or upgrade in plain English.'),
      actionLabel: hasOwned ? tr('Abrir Otimizador BiS', 'Open BiS Optimizer') : tr('Conectar IA (MCP)', 'Connect AI (MCP)'),
      targetPage: hasOwned ? 'bisoptimizer' : 'settings',
    })
  }

  return {
    goal,
    trueDps: Math.round(calcTrueDps(stats)),
    indicators,
    quickWins: quickWins.slice(0, 3),
  }
}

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
  SLOT_LABELS_PT,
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

export const PLAYER_GOAL_META: Record<PlayerGoal, { icon: string; label: string; shortDesc: string }> = {
  'pve-boss': {
    icon: '🐉',
    label: 'Chefes (PvE)',
    shortDesc: 'Foco em DPS máximo em lutas de até 1 min (World/Guild Boss)',
  },
  'pve-dungeon': {
    icon: '🏰',
    label: 'Masmorras',
    shortDesc: 'Equilíbrio entre dano contínuo, recarga rápida e consistência',
  },
  'pvp-small': {
    icon: '⚔️',
    label: 'PvP Pequeno',
    shortDesc: 'Prioriza Acerto contra esquiva e burst em lutas curtas',
  },
  'pvp-gvg': {
    icon: '🛡️',
    label: 'PvP GvG / Cerco',
    shortDesc: 'Sustentação, Acerto alto e impacto em grupo',
  },
}

const STAT_PLAIN_TIPS: Record<string, { namePt: string; howToImprove: string }> = {
  critHitChance: {
    namePt: 'Chance de Crítico',
    howToImprove: 'Adicione traits de Crítico nas armas/acessórios, suba Destreza ou use runas de ataque.',
  },
  bossCritChance: {
    namePt: 'Crítico contra Chefes',
    howToImprove: 'Priorize runas/artefatos ou bônus de Crítico contra Chefes.',
  },
  heavyAttackChance: {
    namePt: 'Ataque Pesado (Dano 2×)',
    howToImprove: 'Priorize traits de Ataque Pesado nas armas/luvas, suba Força ou equipe runas de Ataque Pesado.',
  },
  bossHeavyChance: {
    namePt: 'Ataque Pesado contra Chefes',
    howToImprove: 'Ótimo multiplicador em World/Guild Boss — vale buscar em runas e artefatos.',
  },
  critDmgPct: {
    namePt: 'Dano Crítico %',
    howToImprove: 'Aumente via bônus de conjunto (set), maestrias ou habilidades passivas.',
  },
  heavyAttackDmgComp: {
    namePt: 'Dano de Ataque Pesado %',
    howToImprove: 'Conjuntos como Pacto Verde-Gris (com Força alta) escalam muito este atributo.',
  },
  skillDmgBoost: {
    namePt: 'Aumento de Dano de Habilidade',
    howToImprove: 'Traits de Skill Damage Boost nos acessórios, runas e núcleos de habilidade.',
  },
  bonusDmg: {
    namePt: 'Dano Bônus',
    howToImprove: 'Excelente para armas de vários hits (Adaga, Besta, Manopla) via traits e runas.',
  },
  cdrPct: {
    namePt: 'Velocidade de Recarga',
    howToImprove: 'Reduz o tempo de espera das suas skills — priorize em acessórios, elmo e Sabedoria.',
  },
  attackSpeedPct: {
    namePt: 'Velocidade de Ataque',
    howToImprove: 'Acelera animações e encaixa mais skills na janela de burst (Destreza + traits/set).',
  },
  speciesDmgBoost: {
    namePt: 'Ampliação por Espécie',
    howToImprove: 'Soma direto no dano base contra o tipo do chefe — ótimo em runas/artefatos.',
  },
}

export function buildCoachReport(
  build: Build | null,
  character: CharacterProfile | null,
  goal: PlayerGoal,
): BuildCoachReport | null {
  if (!build) return null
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
      label: 'Crítico',
      valueText: `${critPct.toFixed(1)}%`,
      status: critPct >= critGreen ? 'green' : critPct >= critYellow ? 'yellow' : 'red',
      tooltip: 'Chance de acertar o dano máximo da sua arma + bônus de Dano Crítico.',
      advice: critPct >= critGreen
        ? 'Ótima taxa de crítico!'
        : 'Abaixo do ideal — traits de Crítico e Destreza trazem retorno imediato.',
    },
    {
      key: 'heavy',
      label: 'Ataque Pesado',
      valueText: `${heavyPct.toFixed(1)}%`,
      status: heavyPct >= heavyGreen ? 'green' : heavyPct >= heavyYellow ? 'yellow' : 'red',
      tooltip: 'Chance de o golpe causar praticamente o dobro de dano (2×).',
      advice: heavyPct >= heavyGreen
        ? 'Excelente taxa de Heavy Attack!'
        : 'Um dos maiores multiplicadores do jogo — vale priorizar em traits e runas.',
    },
    {
      key: 'speed',
      label: 'Ritmo (Vel. / Recarga)',
      valueText: `${stats.attackSpeedPct.toFixed(0)}% / ${stats.cdrPct.toFixed(0)}%`,
      status: (stats.attackSpeedPct >= 22 && stats.cdrPct >= 22)
        ? 'green'
        : (stats.attackSpeedPct >= 12 || stats.cdrPct >= 12)
          ? 'yellow'
          : 'red',
      tooltip: 'Velocidade de Ataque acelera animações; Recarga (CDR) reduz o tempo de espera das skills.',
      advice: (stats.attackSpeedPct >= 22 && stats.cdrPct >= 22)
        ? 'Bom ritmo de habilidades.'
        : 'Gargalo de velocidade — melhorar Recarga ou Vel. de Ataque aumenta seu DPS real.',
    },
    {
      key: 'accuracy',
      label: 'Acerto vs Esquiva',
      valueText: missPct <= 0.5 && glancingPct <= 0.5 ? 'Limpo' : `${(missPct + glancingPct).toFixed(1)}% perda`,
      status: missPct <= 2 && glancingPct <= 2 ? 'green' : missPct <= 10 ? 'yellow' : 'red',
      tooltip: 'Mede se seus golpes estão errando (Esquiva) ou batendo fraco (Glancing).',
      advice: missPct <= 2 && glancingPct <= 2
        ? 'Sem perda relevante contra o alvo.'
        : 'Você está perdendo dano por Esquiva/Tolerância — suba Acerto (Hit) ou Crítico.',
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
            slotLabel: SLOT_LABELS_PT[curr.slot] ?? slot,
            from: curr.namePt,
            to: cand.namePt,
            deltaPct: sim.deltaPct,
          }
        }
      }
    }
    if (bestSwap) {
      quickWins.push({
        id: 'free-swap',
        kind: 'free-swap',
        badge: 'GRÁTIS NO SEU BAÚ',
        title: `Troque ${bestSwap.from} por ${bestSwap.to}`,
        detail: `Você já tem essa peça de ${bestSwap.slotLabel} no seu Arsenal sincronizado — basta equipar para subir seu DPS.`,
        impactLabel: `+${bestSwap.deltaPct.toFixed(1)}% DPS`,
        actionLabel: 'Ver no Otimizador',
        targetPage: 'bisoptimizer',
      })
    }
  }

  // 2. Maior gargalo de atributo pela sensibilidade real
  const topSens = calcSensitivity(stats)[0]
  if (topSens) {
    const tip = STAT_PLAIN_TIPS[topSens.attr] ?? {
      namePt: topSens.label,
      howToImprove: 'Priorize este atributo nas próximas peças, traits e runas.',
    }
    quickWins.push({
      id: 'stat-focus',
      kind: 'stat-focus',
      badge: 'MAIOR RETORNO AGORA',
      title: `Foque em ${tip.namePt}`,
      detail: tip.howToImprove,
      impactLabel: `Prioridade #1`,
      actionLabel: 'Simular BiS',
      targetPage: 'bisoptimizer',
    })
  }

  // 3. Próximo passo de evolução (BiS global ou conectar IA via MCP)
  if (quickWins.length < 3) {
    quickWins.push({
      id: 'bis-plan',
      kind: 'bis-plan',
      badge: 'PRÓXIMO PASSO',
      title: character && Object.keys(character.ownedEquipment || {}).length > 0
        ? 'Descubra o melhor conjunto completo do seu baú'
        : 'Conecte uma IA (Claude / Ollama) para tirar dúvidas da sua build',
      detail: character && Object.keys(character.ownedEquipment || {}).length > 0
        ? 'O Otimizador BiS testa milhares de combinações respeitando o limite de 130 nos atributos e bônus de conjunto.'
        : 'Em Configurações → Assistentes de IA (MCP), conecte em 1 clique para perguntar o que farmar em linguagem natural.',
      actionLabel: character && Object.keys(character.ownedEquipment || {}).length > 0 ? 'Abrir Otimizador BiS' : 'Conectar IA (MCP)',
      targetPage: character && Object.keys(character.ownedEquipment || {}).length > 0 ? 'bisoptimizer' : 'settings',
    })
  }

  return {
    goal,
    trueDps: Math.round(calcTrueDps(stats)),
    indicators,
    quickWins: quickWins.slice(0, 3),
  }
}

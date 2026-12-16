import React, { useEffect, useMemo, useState } from 'react'
import { BarChart, Bar, XAxis, YAxis, Tooltip, Legend, ResponsiveContainer, Cell } from 'recharts'
import { useBuilds } from '../store/useBuilds'
import { useCharacters } from '../store/useCharacters'
import { EQUIPMENT_BY_UID, GEAR_SLOT_DEFS, gradeBorderColor } from '../engine/equipmentCatalog'
import { EquipmentIcon } from '../components/EquipmentPicker'
import { WithEquipmentTooltip } from '../components/EquipmentTooltip'
import { calcModifiers, calcResult } from '../engine/calculator'
import { calcBuildDpsV3 } from '../engine/rotationProfile'
import {
  compareStatsForUpgrade,
  effectiveCritChancePct,
  effectiveHeavyChancePct,
  equalizeStatsContext,
  metricValue,
  type ComparisonMetric,
  type UpgradeComparison,
} from '../engine/upgradeAnalysis'
import type { Build, BuildStats } from '../engine/types'
import { TOOLTIP_CONTENT, TOOLTIP_LABEL, TOOLTIP_ITEM } from '../styles/chartStyles'
import { fmt, fmtP, fmtPct, fmtDec } from '../engine/fmt'
import { useT } from '../i18n/useT'
import { UpgradeSimulator } from '../components/UpgradeSimulator'

const COLORS = ['#d4af37', '#7c5cfc', '#00d4ff', '#3dd68c', '#f25f5c', '#f0965a']

const METRIC_LABELS: Record<ComparisonMetric, string> = {
  trueDps:     'DPS Real (c/ CDR & AS)',
  avgDamage:   'Dano por Cast',
  totalDmg60s: 'Dano em 60s',
}

// ─── Axes definition: [internalKey, displayLabel] ────────────────────────────
const AXES: Array<[string, string]> = [
  ['crit',    'Crit %'],
  ['heavy',   'Heavy %'],
  ['critDmg', 'Crit Dmg'],
  ['skill',   'Skill Boost'],
  ['bonus',   'Bonus Dmg'],
  ['species', 'Species'],
  ['weapon',  'Weapon Max'],
  ['cdr',     'CDR %'],
  ['atkSpd',  'Atk Spd %'],
]

function statsToNorm(s: BuildStats): Record<string, number> {
  return {
    crit:    Math.min(100, effectiveCritChancePct(s)),
    heavy:   Math.min(100, effectiveHeavyChancePct(s)),
    critDmg: Math.min(100, (s.critDmgPct / 300) * 100),
    skill:   Math.min(100, (s.skillDmgBoost / 3000) * 100),
    bonus:   Math.min(100, (s.bonusDmg / 1000) * 100),
    species: Math.min(100, (s.speciesDmgBoost / 1000) * 100),
    weapon:  Math.min(100, (s.maxWeaponDmg / 5000) * 100),
    cdr:     Math.min(100, (Math.min(s.cdrPct ?? 0, 120) / 120) * 100),
    atkSpd:  Math.min(100, (Math.min(s.attackSpeedPct ?? 0, 150) / 150) * 100),
  }
}

function rawLabel(s: BuildStats, key: string): string {
  const totalCrit = (s.critHitChance ?? 0) + (s.bossCritChance ?? 0)
  const totalHeavy = (s.heavyAttackChance ?? 0) + (s.bossHeavyChance ?? 0)
  switch (key) {
    case 'crit':
      return `${fmtP(effectiveCritChancePct(s))}  (stat ${fmtDec(totalCrit, 0)}${s.bossCritChance ? ` · boss +${s.bossCritChance}` : ''})`
    case 'heavy':
      return `${fmtP(effectiveHeavyChancePct(s))}  (stat ${fmtDec(totalHeavy, 0)}${s.bossHeavyChance ? ` · boss +${s.bossHeavyChance}` : ''})`
    case 'critDmg': return `+${fmtDec(s.critDmgPct, 1)}%`
    case 'skill':   return fmtDec(s.skillDmgBoost, 1)
    case 'bonus':   return fmtDec(s.bonusDmg, 0)
    case 'species': return fmtDec(s.speciesDmgBoost, 1)
    case 'weapon':  return `${fmtDec(s.minWeaponDmg, 0)} ~ ${fmtDec(s.maxWeaponDmg, 0)}`
    case 'cdr':     return `${fmtDec(s.cdrPct ?? 0, 1)}%`
    case 'atkSpd':  return `${fmtDec(s.attackSpeedPct ?? 0, 1)}%`
    default:        return '—'
  }
}

function fmtSigned(delta: number, suffix = '', decimals = 1): string {
  if (Math.abs(delta) < 1e-4) return '0'
  const sign = delta > 0 ? '+' : ''
  const num = Number.isInteger(delta) ? delta.toLocaleString('pt-BR') : fmtDec(delta, decimals)
  return `${sign}${num}${suffix}`
}

function fmtSignedPct(deltaPct: number): string {
  if (Math.abs(deltaPct) < 0.01) return '0,0%'
  const sign = deltaPct > 0 ? '+' : ''
  return `${sign}${fmtPct(deltaPct)}`
}

interface SelPoint {
  buildId:    string
  buildName:  string
  axisKey:    string
  axisLabel:  string
  normalized: number
  rawValue:   string
  color:      string
}

export function Comparator({
  initialMode,
  initialBaseBuildId,
  intentNonce,
}: {
  initialMode?: 'compare' | 'simulator'
  initialBaseBuildId?: string
  intentNonce?: number
} = {}): React.ReactElement {
  const { builds, activeBuildId, createEmpty, saveBuild } = useBuilds()
  const t = useT()
  const buildList = useMemo(() => Object.values(builds), [builds])

  const [viewMode, setViewMode] = useState<'compare' | 'simulator'>(initialMode ?? 'compare')
  const [selected, setSelected] = useState<string[]>(() =>
    initialBaseBuildId && builds[initialBaseBuildId]
      ? [initialBaseBuildId]
      : activeBuildId && builds[activeBuildId] ? [activeBuildId] : [],
  )
  const [baseId, setBaseId] = useState<string>(() =>
    initialBaseBuildId && builds[initialBaseBuildId]
      ? initialBaseBuildId
      : activeBuildId && builds[activeBuildId] ? activeBuildId : '',
  )

  useEffect(() => {
    if (!intentNonce) return
    if (initialMode) setViewMode(initialMode)
    if (initialBaseBuildId && builds[initialBaseBuildId]) {
      setBaseId(initialBaseBuildId)
      setSelected((prev) => (prev.includes(initialBaseBuildId) ? prev : [initialBaseBuildId, ...prev.slice(0, 5)]))
    }
  }, [intentNonce, initialMode, initialBaseBuildId, builds])
  const [metric, setMetric] = useState<ComparisonMetric>('trueDps')
  const [equalizeContext, setEqualizeContext] = useState(true)
  const [hidden, setHidden] = useState<Set<string>>(new Set())
  const [maximized, setMaximized] = useState<'stats' | 'dps' | null>(null)
  const [selPoint, setSelPoint] = useState<SelPoint | null>(null)
  const [showLabels, setShowLabels] = useState(true)
  const [onlyDiffSlots, setOnlyDiffSlots] = useState(false)
  const { characters, activeCharacterId } = useCharacters()
  const activeOwned = useMemo(() => {
    const ch = activeCharacterId ? characters[activeCharacterId] : Object.values(characters)[0]
    return ch?.ownedEquipment ?? {}
  }, [characters, activeCharacterId])

  // Mantém baseId coerente com as builds selecionadas
  useEffect(() => {
    if (selected.length === 0) return
    if (!baseId || !selected.includes(baseId) || !builds[baseId]) {
      if (activeBuildId && selected.includes(activeBuildId)) setBaseId(activeBuildId)
      else setBaseId(selected[0])
    }
  }, [selected, baseId, builds, activeBuildId])

  // ── Selection helpers ───────────────────────────────────────────────────────
  function toggleSelect(id: string) {
    setSelected((p) =>
      p.includes(id) ? p.filter((x) => x !== id) : p.length < 6 ? [...p, id] : p,
    )
    setSelPoint(null)
  }

  function selectAsBase(id: string) {
    if (!selected.includes(id)) {
      setSelected((p) => (p.length < 6 ? [id, ...p] : [id, ...p.slice(0, 5)]))
    }
    setBaseId(id)
  }

  function toggleHide(id: string) {
    setHidden((p) => {
      const n = new Set(p)
      n.has(id) ? n.delete(id) : n.add(id)
      return n
    })
  }

  const selBuilds = useMemo(
    () => selected.map((id) => builds[id]).filter(Boolean),
    [selected, builds],
  )
  const baseBuild = useMemo(
    () => (baseId && builds[baseId] ? builds[baseId] : selBuilds[0] ?? buildList[0]),
    [baseId, builds, selBuilds, buildList],
  )

  async function saveSimulatedBuild(
    name: string,
    stats: BuildStats,
    equippedSlots?: Record<string, number>,
  ): Promise<void> {
    const empty = createEmpty(name)
    const created: Build = {
      ...empty,
      weaponCombo: baseBuild?.weaponCombo ?? '',
      calculatorAttackType: baseBuild?.calculatorAttackType,
      stats: { ...stats },
      ...(equippedSlots ? { equippedSlots } : {}),
      notes: baseBuild
        ? `Simulação de upgrade criada a partir de "${baseBuild.name}" em ${new Date().toLocaleString('pt-BR')}.`
        : '',
    }
    await saveBuild(created)
    setSelected((prev) =>
      prev.includes(created.id) ? prev : prev.length < 6 ? [...prev, created.id] : [...prev.slice(0, 5), created.id],
    )
  }

  async function updateBaseEquippedSlots(equippedSlots: Record<string, number>): Promise<void> {
    if (!baseBuild) return
    await saveBuild({ ...baseBuild, equippedSlots, editedAt: new Date().toISOString() })
  }

  // Stats efetivos (com ou sem equalização de skill/alvo pela Build Base)
  const effectiveStatsMap = useMemo(() => {
    const map = new Map<string, BuildStats>()
    for (const b of selBuilds) {
      if (baseBuild && equalizeContext && b.id !== baseBuild.id) {
        map.set(b.id, equalizeStatsContext(baseBuild.stats, b.stats))
      } else {
        map.set(b.id, b.stats)
      }
    }
    return map
  }, [selBuilds, baseBuild, equalizeContext])

  // Comparações de upgrade de cada build contra a Build Base
  const upgradeMap = useMemo(() => {
    const map = new Map<string, UpgradeComparison>()
    if (!baseBuild) return map
    for (const b of selBuilds) {
      if (b.id === baseBuild.id) continue
      map.set(b.id, compareStatsForUpgrade(baseBuild.stats, b.stats, { equalizeContext }))
    }
    return map
  }, [selBuilds, baseBuild, equalizeContext])

  const anyContextMismatch = useMemo(() => {
    const set = new Set<string>()
    for (const comp of upgradeMap.values()) {
      for (const m of comp.contextMismatches) set.add(m)
    }
    return [...set]
  }, [upgradeMap])

  const metricValues = useMemo(
    () =>
      selBuilds.map((b) => {
        const eff = effectiveStatsMap.get(b.id) ?? b.stats
        if (metric === 'trueDps') return calcBuildDpsV3(b, eff)
        if (metric === 'totalDmg60s') return calcBuildDpsV3(b, eff) * 60
        return metricValue(eff, metric)
      }),
    [selBuilds, effectiveStatsMap, metric],
  )
  const baseMetricValue = useMemo(() => {
    if (!baseBuild) return 0
    if (metric === 'trueDps') return calcBuildDpsV3(baseBuild, baseBuild.stats)
    if (metric === 'totalDmg60s') return calcBuildDpsV3(baseBuild, baseBuild.stats) * 60
    return metricValue(baseBuild.stats, metric)
  }, [baseBuild, metric])
  const bestMetricValue = Math.max(...metricValues, 0)

  // ── Chart data ──────────────────────────────────────────────────────────────
  const statsData = useMemo(
    () =>
      AXES.map(([key, label]) => {
        const row: Record<string, string | number> = { axis: label, _key: key }
        selBuilds.forEach((b) => {
          row[b.id] = statsToNorm(effectiveStatsMap.get(b.id) ?? b.stats)[key]
        })
        return row
      }),
    [selBuilds, effectiveStatsMap],
  )

  const dpsData = useMemo(
    () =>
      selBuilds.map((b, i) => ({
        name: b.id === baseBuild?.id ? `★ ${b.name.slice(0, 16)}` : b.name.slice(0, 18),
        dps: metricValues[i],
        id: b.id,
      })),
    [selBuilds, metricValues, baseBuild],
  )

  // ── Legend callbacks ────────────────────────────────────────────────────────
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  function onLegendClick(o: any) {
    if (typeof o?.dataKey === 'string') toggleHide(o.dataKey)
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  function legendFmt(value: string, entry: any) {
    const isHid = hidden.has(entry?.dataKey as string)
    return (
      <span
        style={{
          opacity: isHid ? 0.28 : 1,
          textDecoration: isHid ? 'line-through' : 'none',
          cursor: 'pointer',
          userSelect: 'none',
          fontSize: '0.72rem',
        }}
      >
        {value}
      </span>
    )
  }

  // ── Point selection ─────────────────────────────────────────────────────────
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  function pickStats(rowData: any, b: Build, i: number) {
    const axisKey = String(rowData._key ?? '')
    const axisLabel = String(rowData.axis ?? '')
    const normalized = Number(rowData[b.id] ?? 0)
    const eff = effectiveStatsMap.get(b.id) ?? b.stats
    setSelPoint({
      buildId: b.id,
      buildName: b.name,
      axisKey,
      axisLabel,
      normalized,
      rawValue: rawLabel(eff, axisKey),
      color: COLORS[i % COLORS.length],
    })
  }

  function pickDps(d: { id: string; name: string; dps: number }, i: number) {
    setSelPoint({
      buildId: d.id,
      buildName: d.name,
      axisKey: 'dps',
      axisLabel: METRIC_LABELS[metric],
      normalized: 100,
      rawValue: fmt(d.dps),
      color: COLORS[i % COLORS.length],
    })
  }

  // ── Chart renderers ─────────────────────────────────────────────────────────

  // Rótulo automático: horizontal quando a barra tem largura suficiente; vertical (-90°) quando estreita para evitar sobreposição
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  function renderAutoBarLabel(props: any) {
    const { x, y, width, height: barH, value } = props
    if (value == null || typeof x !== 'number' || typeof y !== 'number' || typeof width !== 'number') return null
    const text = fmtDec(Number(value), 1)
    const cx = x + width / 2
    const fitsHorizontally = width >= 26
    if (fitsHorizontally) {
      return (
        <text
          x={cx}
          y={Math.max(10, y - 4)}
          textAnchor="middle"
          fill="#a8b5d4"
          fontSize={9}
          fontFamily="JetBrains Mono, monospace"
        >
          {text}
        </text>
      )
    }
    // Vertical (-90°): acima da barra quando há margem no topo, ou dentro do topo da barra quando muito alta
    const placeInside = y < 26 && typeof barH === 'number' && barH >= 32
    const cy = placeInside ? y + 5 : y - 4
    return (
      <text
        x={cx}
        y={cy}
        transform={`rotate(-90, ${cx}, ${cy})`}
        textAnchor={placeInside ? 'end' : 'start'}
        dominantBaseline="central"
        fill={placeInside ? '#0d1018' : '#b8c4e0'}
        fontSize={9}
        fontWeight={placeInside ? 700 : 500}
        fontFamily="JetBrains Mono, monospace"
      >
        {text}
      </text>
    )
  }

  function renderStats(height: number | string) {
    return (
      <ResponsiveContainer width="100%" height={height}>
        <BarChart data={statsData} margin={{ left: 0, right: 20, top: 28, bottom: 5 }}>
          <XAxis dataKey="axis" tick={{ fontSize: 10, fill: '#e2e4ec' }} />
          <YAxis
            domain={[0, 100]}
            tick={{ fontSize: 9, fontFamily: 'JetBrains Mono, monospace', fill: '#7a8099' }}
            tickFormatter={(v: number) => `${v}`}
          />
          <Tooltip
            contentStyle={TOOLTIP_CONTENT}
            labelStyle={TOOLTIP_LABEL}
            itemStyle={TOOLTIP_ITEM}
            formatter={(v: number, name: string) => [`${fmtDec(v, 1)}/100`, name]}
          />
          <Legend onClick={onLegendClick} formatter={legendFmt} wrapperStyle={{ cursor: 'pointer' }} />
          {selBuilds.map((b, i) => (
            <Bar
              key={b.id}
              dataKey={b.id}
              name={b.name.slice(0, 22)}
              fill={COLORS[i % COLORS.length]}
              radius={[3, 3, 0, 0]}
              opacity={hidden.has(b.id) ? 0 : 0.85}
              hide={hidden.has(b.id)}
              label={showLabels ? renderAutoBarLabel : undefined}
              style={{ cursor: 'pointer' }}
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              onClick={(d: any) => pickStats(d, b, i)}
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
    )
  }

  function renderDps(height: number | string) {
    return (
      <ResponsiveContainer width="100%" height={height}>
        <BarChart data={dpsData} layout="vertical" margin={{ left: 8, right: 84 }}>
          <XAxis
            type="number"
            tick={{ fontSize: 9, fontFamily: 'JetBrains Mono, monospace', fill: '#7a8099' }}
          />
          <YAxis type="category" dataKey="name" tick={{ fontSize: 10, fill: '#e2e4ec' }} width={115} />
          <Tooltip
            formatter={(v: number) => [fmt(v), METRIC_LABELS[metric]]}
            contentStyle={TOOLTIP_CONTENT}
            labelStyle={TOOLTIP_LABEL}
            itemStyle={TOOLTIP_ITEM}
          />
          <Bar
            dataKey="dps"
            radius={[0, 4, 4, 0]}
            label={
              showLabels
                ? {
                    position: 'right',
                    fontSize: 9,
                    fontFamily: 'JetBrains Mono, monospace',
                    fill: '#a8b5d4',
                    formatter: (v: number) => fmt(v),
                  }
                : undefined
            }
            style={{ cursor: 'pointer' }}
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            onClick={(d: any, i: number) => pickDps(d as { id: string; name: string; dps: number }, i)}
          >
            {dpsData.map((entry, i) => (
              <Cell
                key={entry.id}
                fill={COLORS[i % COLORS.length]}
                opacity={hidden.has(entry.id) ? 0.1 : 0.85}
              />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    )
  }

  // ── Table rows with delta vs Build Base ─────────────────────────────────────
  type TableRowDef = {
    label: string
    value: (s: BuildStats, b?: Build) => string
    numeric?: (s: BuildStats, b?: Build) => number
    deltaSuffix?: string
    deltaDecimals?: number
    /** true se menor for melhor (ex: Tempo de Ciclo) */
    lowerIsBetter?: boolean
    /** true para formatar delta como % relativo à base */
    deltaAsPct?: boolean
  }

  const TABLE_ROWS: TableRowDef[] = [
    {
      label: 'DPS Real (Engine v3 APL)',
      value: (s, b) => fmt(b ? calcBuildDpsV3(b, s) : calcResult(s, 0).trueDps),
      numeric: (s, b) => (b ? calcBuildDpsV3(b, s) : calcResult(s, 0).trueDps),
      deltaAsPct: true,
    },
    {
      label: 'Dano em 60s',
      value: (s, b) => fmt(b ? calcBuildDpsV3(b, s) * 60 : calcResult(s, 0).totalDmg60s),
      numeric: (s, b) => (b ? calcBuildDpsV3(b, s) * 60 : calcResult(s, 0).totalDmg60s),
      deltaAsPct: true,
    },
    {
      label: 'Dano por Cast',
      value: (s) => fmt(calcResult(s, 0).avgDamage),
      numeric: (s) => calcResult(s, 0).avgDamage,
      deltaAsPct: true,
    },
    {
      label: 'Dano Máximo (Crit)',
      value: (s) => fmt(calcModifiers(s).maxCrit),
      numeric: (s) => calcModifiers(s).maxCrit,
      deltaAsPct: true,
    },
    {
      label: 'Tempo de Ciclo (s)',
      value: (s) => `${fmtDec(calcResult(s, 0).cycleTime, 2)}s`,
      numeric: (s) => calcResult(s, 0).cycleTime,
      deltaSuffix: 's',
      deltaDecimals: 2,
      lowerIsBetter: true,
    },
    {
      label: 'Crit Efetivo %',
      value: (s) => fmtP(effectiveCritChancePct(s)),
      numeric: (s) => effectiveCritChancePct(s),
      deltaSuffix: 'pp',
      deltaDecimals: 1,
    },
    {
      label: 'Crit (Base + Boss)',
      value: (s) =>
        `${fmtDec((s.critHitChance ?? 0) + (s.bossCritChance ?? 0), 0)}${s.bossCritChance ? ` (+${s.bossCritChance})` : ''}`,
      numeric: (s) => (s.critHitChance ?? 0) + (s.bossCritChance ?? 0),
      deltaDecimals: 0,
    },
    {
      label: 'Heavy Efetivo %',
      value: (s) => fmtP(effectiveHeavyChancePct(s)),
      numeric: (s) => effectiveHeavyChancePct(s),
      deltaSuffix: 'pp',
      deltaDecimals: 1,
    },
    {
      label: 'Heavy (Base + Boss)',
      value: (s) =>
        `${fmtDec((s.heavyAttackChance ?? 0) + (s.bossHeavyChance ?? 0), 0)}${s.bossHeavyChance ? ` (+${s.bossHeavyChance})` : ''}`,
      numeric: (s) => (s.heavyAttackChance ?? 0) + (s.bossHeavyChance ?? 0),
      deltaDecimals: 0,
    },
    {
      label: 'Crit Damage %',
      value: (s) => `+${fmtDec(s.critDmgPct, 1)}%`,
      numeric: (s) => s.critDmgPct,
      deltaSuffix: '%',
      deltaDecimals: 1,
    },
    {
      label: 'Heavy Dmg Compl.',
      value: (s) => `${fmtDec(s.heavyAttackDmgComp, 1)}%`,
      numeric: (s) => s.heavyAttackDmgComp,
      deltaSuffix: '%',
      deltaDecimals: 1,
    },
    {
      label: 'Skill Dmg Boost',
      value: (s) => fmtDec(s.skillDmgBoost, 1),
      numeric: (s) => s.skillDmgBoost,
      deltaDecimals: 1,
    },
    {
      label: 'Species Boost',
      value: (s) => fmtDec(s.speciesDmgBoost, 1),
      numeric: (s) => s.speciesDmgBoost,
      deltaDecimals: 1,
    },
    {
      label: 'Bonus Damage',
      value: (s) => fmtDec(s.bonusDmg, 0),
      numeric: (s) => s.bonusDmg,
      deltaDecimals: 0,
    },
    {
      label: 'Weapon Min ~ Max',
      value: (s) => `${fmtDec(s.minWeaponDmg, 0)} ~ ${fmtDec(s.maxWeaponDmg, 0)}`,
      numeric: (s) => (s.minWeaponDmg + s.maxWeaponDmg) / 2,
      deltaDecimals: 0,
    },
    {
      label: 'Cooldown Speed %',
      value: (s) => `${fmtDec(s.cdrPct ?? 0, 1)}%`,
      numeric: (s) => s.cdrPct ?? 0,
      deltaSuffix: '%',
      deltaDecimals: 1,
    },
    {
      label: 'Attack Speed %',
      value: (s) => `${fmtDec(s.attackSpeedPct ?? 0, 1)}%`,
      numeric: (s) => s.attackSpeedPct ?? 0,
      deltaSuffix: '%',
      deltaDecimals: 1,
    },
  ]

  const candidateUpgrades = useMemo(
    () =>
      selBuilds
        .filter((b) => baseBuild && b.id !== baseBuild.id)
        .map((b) => ({
          build: b,
          color: COLORS[selBuilds.findIndex((x) => x.id === b.id) % COLORS.length],
          comparison: upgradeMap.get(b.id)!,
        }))
        .filter((item) => Boolean(item.comparison))
        .sort((a, b) => b.comparison.trueDpsDeltaPct - a.comparison.trueDpsDeltaPct),
    [selBuilds, baseBuild, upgradeMap],
  )

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
      {/* ── Fullscreen overlay ──────────────────────────────────────────────── */}
      {maximized && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 9000,
            background: 'var(--bg)',
            display: 'flex',
            flexDirection: 'column',
            padding: '1.25rem 2rem',
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setMaximized(null)
          }}
          tabIndex={-1}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: '1rem',
              flexShrink: 0,
            }}
          >
            <div className="tl-eyebrow" style={{ fontSize: '0.78rem' }}>
              {maximized === 'stats' ? t('comparator.charts.stats') : METRIC_LABELS[metric]}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
              <div
                style={{
                  fontSize: '0.7rem',
                  color: 'var(--text-muted)',
                  fontFamily: 'JetBrains Mono, monospace',
                }}
              >
                {t('comparator.fullscreen.closeHint')}
              </div>
              <button
                className="tl-btn-ghost"
                onClick={() => setMaximized(null)}
                style={{ padding: '0.3rem 0.9rem' }}
              >
                ✕ {t('comparator.fullscreen.closeBtn')}
              </button>
            </div>
          </div>
          <div style={{ flex: 1, minHeight: 0 }}>
            {maximized === 'stats' ? renderStats('100%') : renderDps('100%')}
          </div>
        </div>
      )}

      {/* ── Page header ─────────────────────────────────────────────────────── */}
      <div className="tl-hero" style={{ flexShrink: 0 }}>
        <h1>{t('comparator.title')}</h1>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <div
              style={{
                display: 'inline-flex',
                border: '1px solid var(--border-gold)',
                borderRadius: 6,
                overflow: 'hidden',
                background: 'var(--bg-card)',
              }}
            >
              {([
                { id: 'compare', label: '📊 Comparar Builds' },
                { id: 'simulator', label: '🛡️ Simulador de Upgrades' },
              ] as const).map((tab) => (
                <button
                  key={tab.id}
                  onClick={() => setViewMode(tab.id)}
                  style={{
                    border: 'none',
                    padding: '0.35rem 0.75rem',
                    fontSize: '0.76rem',
                    cursor: 'pointer',
                    background: viewMode === tab.id ? 'rgba(212, 175, 55, 0.22)' : 'transparent',
                    color: viewMode === tab.id ? '#f0cc55' : 'var(--text-soft)',
                    fontWeight: viewMode === tab.id ? 700 : 500,
                  }}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <p style={{ margin: 0 }}>{t('comparator.subtitle')}</p>
          </div>
          {viewMode === 'compare' && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            {/* Métrica principal */}
            <div
              style={{
                display: 'inline-flex',
                border: '1px solid var(--border)',
                borderRadius: 6,
                overflow: 'hidden',
                background: 'var(--bg-card)',
              }}
            >
              {(['trueDps', 'avgDamage', 'totalDmg60s'] as ComparisonMetric[]).map((m) => (
                <button
                  key={m}
                  onClick={() => setMetric(m)}
                  style={{
                    border: 'none',
                    padding: '0.32rem 0.65rem',
                    fontSize: '0.74rem',
                    cursor: 'pointer',
                    background: metric === m ? 'rgba(212, 175, 55, 0.18)' : 'transparent',
                    color: metric === m ? '#f0cc55' : 'var(--text-soft)',
                    fontWeight: metric === m ? 700 : 500,
                  }}
                >
                  {METRIC_LABELS[m]}
                </button>
              ))}
            </div>

            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                fontSize: '0.76rem',
                cursor: 'pointer',
                color: 'var(--text-soft)',
                border: '1px solid var(--border)',
                padding: '0.3rem 0.6rem',
                borderRadius: 6,
                background: 'var(--bg-card)',
              }}
            >
              <input
                type="checkbox"
                checked={showLabels}
                onChange={(e) => setShowLabels(e.target.checked)}
              />
              {t('comparator.chart.showValues')}
            </label>
          </div>
          )}
        </div>
      </div>

      <div style={{ flex: 1, overflowY: 'auto', padding: '0 1.75rem 2rem' }}>
        {/* Build selector + Build Base */}
        <div className="tl-panel" style={{ marginBottom: '1rem' }}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 10,
              marginBottom: 8,
            }}
          >
            <div className="tl-eyebrow">{viewMode === 'simulator' ? 'Build Base do Simulador' : t('comparator.select')}</div>
            {buildList.length > 0 && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.76rem', color: 'var(--text-soft)' }}>
                  <span>Build Base (Meu Personagem):</span>
                  <select
                    className="tl-input"
                    aria-label="Build Base"
                    value={baseBuild?.id ?? ''}
                    onChange={(e) => selectAsBase(e.target.value)}
                    style={{ fontSize: '0.76rem', padding: '0.2rem 0.5rem', minWidth: 180 }}
                  >
                    {buildList.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </label>

                {viewMode === 'compare' && (
                  <label
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 5,
                      fontSize: '0.74rem',
                      color: 'var(--text-soft)',
                      cursor: 'pointer',
                    }}
                    title="Aplica os parâmetros de skill, buffs e alvo da Build Base nas candidatas para comparar apenas os equipamentos/atributos."
                  >
                    <input
                      type="checkbox"
                      checked={equalizeContext}
                      onChange={(e) => setEqualizeContext(e.target.checked)}
                    />
                    Equalizar skill e alvo pela Base
                  </label>
                )}
              </div>
            )}
          </div>

          {viewMode === 'compare' && (buildList.length === 0 ? (
            <div style={{ color: 'var(--text-soft)', fontSize: '0.85rem' }}>
              {t('comparator.noBuilds')}
            </div>
          ) : (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
              {buildList.map((b) => {
                const isSel = selected.includes(b.id)
                const isBase = baseBuild?.id === b.id && isSel
                const isHid = hidden.has(b.id)
                const color = COLORS[selected.indexOf(b.id) % COLORS.length]
                return (
                  <button
                    key={b.id}
                    onClick={() => toggleSelect(b.id)}
                    className="tl-btn-ghost"
                    style={{
                      borderColor: isSel ? color : undefined,
                      color: isSel ? (isHid ? 'var(--text-muted)' : color) : undefined,
                      background: isSel ? `${color}18` : undefined,
                      opacity: isHid ? 0.5 : 1,
                    }}
                  >
                    {isSel && (
                      <span style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: '0.65rem', marginRight: 4 }}>
                        {isBase ? '★' : '●'}
                      </span>
                    )}
                    {b.name.slice(0, 24)}
                    {isBase && (
                      <span
                        style={{
                          marginLeft: 5,
                          fontSize: '0.6rem',
                          opacity: 0.85,
                          fontFamily: 'JetBrains Mono, monospace',
                        }}
                      >
                        [BASE]
                      </span>
                    )}
                  </button>
                )
              })}
            </div>
          ))}

          {viewMode === 'compare' && anyContextMismatch.length > 0 && (
            <div
              style={{
                marginTop: 10,
                padding: '0.45rem 0.7rem',
                borderRadius: 6,
                fontSize: '0.72rem',
                background: equalizeContext ? 'rgba(61, 214, 140, 0.08)' : 'rgba(240, 150, 90, 0.1)',
                border: `1px solid ${equalizeContext ? 'rgba(61, 214, 140, 0.3)' : 'rgba(240, 150, 90, 0.35)'}`,
                color: 'var(--text-soft)',
              }}
            >
              {equalizeContext ? (
                <>
                  <strong>Cenário equalizado pela Build Base:</strong> diferenças em{' '}
                  {anyContextMismatch.join(', ')} foram alinhadas para comparar apenas o ganho dos atributos/gear.
                </>
              ) : (
                <>
                  <strong>Atenção:</strong> as builds comparadas possuem parâmetros diferentes de{' '}
                  {anyContextMismatch.join(', ')}. Marque "Equalizar skill e alvo pela Base" para uma comparação justa de upgrade.
                </>
              )}
            </div>
          )}
        </div>

        {viewMode === 'simulator' ? (
          baseBuild ? (
            <UpgradeSimulator
              baseBuild={baseBuild}
              onSaveAsBuild={saveSimulatedBuild}
              onUpdateBaseEquippedSlots={updateBaseEquippedSlots}
            />
          ) : (
            <div className="tl-panel" style={{ textAlign: 'center', padding: '3rem 1rem', color: 'var(--text-soft)' }}>
              Importe ou crie pelo menos 1 build para simular upgrades (Peça A × Peça B).
            </div>
          )
        ) : selBuilds.length < 2 ? (
          <div className="tl-panel" style={{ textAlign: 'center', padding: '3rem 1rem', color: 'var(--text-soft)' }}>
            {t('comparator.needTwo')}
          </div>
        ) : (
          <>
            {/* KPI cards — clicáveis para toggle de visibilidade ────────────── */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: `repeat(${Math.min(selBuilds.length, 4)}, 1fr)`,
                gap: '0.75rem',
                marginBottom: '1.25rem',
              }}
            >
              {selBuilds.map((b, i) => {
                const effStats = effectiveStatsMap.get(b.id) ?? b.stats
                const res = calcResult(effStats, 0)
                const val = metricValues[i]
                const isBase = baseBuild?.id === b.id
                const isBest = val === bestMetricValue && bestMetricValue > 0
                const gainVsBase =
                  !isBase && baseMetricValue > 0 ? ((val - baseMetricValue) / baseMetricValue) * 100 : 0
                const color = COLORS[i % COLORS.length]
                const isHid = hidden.has(b.id)
                return (
                  <div
                    key={b.id}
                    className="tl-stat-card"
                    onClick={() => toggleHide(b.id)}
                    title={isHid ? t('comparator.visibility.show') : t('comparator.visibility.hide')}
                    style={{
                      borderColor: color,
                      opacity: isHid ? 0.32 : 1,
                      cursor: 'pointer',
                      transition: 'opacity 0.22s, border-color 0.22s',
                      userSelect: 'none',
                    }}
                  >
                    <div className="tl-eyebrow" style={{ color, marginBottom: 4 }}>
                      {b.name.slice(0, 20)}
                      {isBase && (
                        <span className="tl-tag" style={{ marginLeft: 6, background: 'rgba(212,175,55,0.16)', color: '#f0cc55', border: '1px solid rgba(212,175,55,0.4)' }}>
                          BASE
                        </span>
                      )}
                      {!isBase && isBest && gainVsBase > 0.1 && (
                        <span className="tl-tag tl-tag-gold" style={{ marginLeft: 6 }}>
                          MELHOR UPGRADE
                        </span>
                      )}
                      {isHid && (
                        <span
                          className="tl-tag"
                          style={{
                            marginLeft: 6,
                            background: 'rgba(255,255,255,0.04)',
                            color: 'var(--text-muted)',
                            border: '1px solid var(--border)',
                            fontSize: '0.6rem',
                          }}
                        >
                          {t('comparator.kpi.hidden')}
                        </span>
                      )}
                    </div>
                    <div className="tl-dmg">{fmt(val)}</div>
                    <div style={{ fontSize: '0.72rem', marginTop: 4 }}>
                      {isBase ? (
                        <span className="tl-gain-neu">Referência atual</span>
                      ) : (
                        <span
                          className={
                            gainVsBase > 0.15
                              ? 'tl-gain-pos'
                              : gainVsBase < -0.15
                                ? 'tl-gain-neg'
                                : 'tl-gain-neu'
                          }
                        >
                          {fmtSignedPct(gainVsBase)} vs Base
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: '0.7rem', color: 'var(--text-soft)', marginTop: 5 }}>
                      DPS Real {fmt(calcBuildDpsV3(b, effStats))} · Cast {fmt(res.avgDamage)} · Ciclo {fmtDec(res.cycleTime, 2)}s
                    </div>
                    <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: 2 }}>
                      Crit {fmtP(effectiveCritChancePct(effStats))} · Heavy {fmtP(effectiveHeavyChancePct(effStats))}
                    </div>
                  </div>
                )
              })}
            </div>

            {/* ── Veredito de Upgrade vs Build Base ─────────────────────────── */}
            {baseBuild && candidateUpgrades.length > 0 && (
              <div className="tl-panel" style={{ marginBottom: '1.25rem' }}>
                <div className="tl-eyebrow" style={{ marginBottom: 10 }}>
                  Análise de Upgrades vs "{baseBuild.name}"
                </div>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
                    gap: '0.75rem',
                  }}
                >
                  {candidateUpgrades.map(({ build, color, comparison }) => {
                    const badgeStyle =
                      comparison.verdict === 'upgrade'
                        ? { bg: 'rgba(61, 214, 140, 0.14)', border: 'rgba(61, 214, 140, 0.45)', color: '#3dd68c', text: 'UPGRADE' }
                        : comparison.verdict === 'downgrade'
                          ? { bg: 'rgba(242, 95, 92, 0.14)', border: 'rgba(242, 95, 92, 0.45)', color: '#f25f5c', text: 'REGRESSÃO' }
                          : { bg: 'rgba(168, 181, 212, 0.12)', border: 'rgba(168, 181, 212, 0.35)', color: '#a8b5d4', text: 'NEUTRO' }

                    return (
                      <div
                        key={build.id}
                        style={{
                          padding: '0.75rem 0.9rem',
                          borderRadius: 8,
                          border: `1px solid ${color}55`,
                          background: `${color}08`,
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                          <span style={{ fontWeight: 700, fontSize: '0.88rem', color }}>{build.name}</span>
                          <span
                            className="tl-tag"
                            style={{
                              background: badgeStyle.bg,
                              border: `1px solid ${badgeStyle.border}`,
                              color: badgeStyle.color,
                              fontFamily: 'JetBrains Mono, monospace',
                            }}
                          >
                            {badgeStyle.text} {fmtSignedPct(comparison.trueDpsDeltaPct)}
                          </span>
                        </div>

                        <div
                          className="font-mono"
                          style={{ fontSize: '0.72rem', color: 'var(--text-soft)', marginBottom: 8 }}
                        >
                          DPS Real {fmtSignedPct(comparison.trueDpsDeltaPct)} · Cast{' '}
                          {fmtSignedPct(comparison.avgDamageDeltaPct)} · 60s{' '}
                          {fmtSignedPct(comparison.dmg60sDeltaPct)}
                        </div>

                        {comparison.topGains.length > 0 && (
                          <div style={{ fontSize: '0.72rem', marginBottom: 4 }}>
                            <span style={{ color: '#3dd68c', fontWeight: 600 }}>Principais ganhos: </span>
                            <span style={{ color: 'var(--text-soft)' }}>
                              {comparison.topGains
                                .map(
                                  (g) =>
                                    `${g.label} ${fmtSigned(g.delta, g.unit)} (${fmtSignedPct(g.isolatedTrueDpsPct)})`,
                                )
                                .join(' · ')}
                            </span>
                          </div>
                        )}

                        {comparison.topLosses.length > 0 && (
                          <div style={{ fontSize: '0.72rem' }}>
                            <span style={{ color: '#f25f5c', fontWeight: 600 }}>Trade-offs: </span>
                            <span style={{ color: 'var(--text-soft)' }}>
                              {comparison.topLosses
                                .map(
                                  (l) =>
                                    `${l.label} ${fmtSigned(l.delta, l.unit)} (${fmtSignedPct(l.isolatedTrueDpsPct)})`,
                                )
                                .join(' · ')}
                            </span>
                          </div>
                        )}

                        {comparison.topGains.length === 0 && comparison.topLosses.length === 0 && (
                          <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                            Atributos ofensivos equivalentes à build base.
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>
            )}

            {/* Selected point detail ──────────────────────────────────────── */}
            {selPoint && (
              <div
                className="tl-panel"
                style={{
                  marginBottom: '1.25rem',
                  borderColor: selPoint.color,
                  background: `${selPoint.color}09`,
                  animation: 'tl-modal-slide 0.15s ease',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <div>
                    <div className="tl-eyebrow" style={{ marginBottom: 6, color: selPoint.color }}>
                      {t('comparator.detail.pointSelected')} · {selPoint.axisLabel}
                    </div>
                    <div
                      style={{
                        fontFamily: 'Noto Serif, serif',
                        color: selPoint.color,
                        fontSize: '1.05rem',
                        fontWeight: 700,
                        marginBottom: 10,
                      }}
                    >
                      {selPoint.buildName}
                    </div>
                    <div
                      style={{
                        display: 'flex',
                        gap: '2.5rem',
                        fontFamily: 'JetBrains Mono, monospace',
                        fontSize: '0.8rem',
                        flexWrap: 'wrap',
                      }}
                    >
                      {selPoint.axisKey !== 'dps' && (
                        <span>
                          <span style={{ color: 'var(--text-soft)' }}>{t('comparator.detail.normalized')} </span>
                          <span style={{ color: selPoint.color, fontWeight: 700 }}>
                            {fmtDec(selPoint.normalized, 1)} / 100
                          </span>
                        </span>
                      )}
                      <span>
                        <span style={{ color: 'var(--text-soft)' }}>{t('comparator.detail.realValue')} </span>
                        <span style={{ color: '#e2e4ec', fontWeight: 700 }}>{selPoint.rawValue}</span>
                      </span>
                    </div>
                  </div>
                  <button
                    className="tl-btn-ghost"
                    onClick={() => setSelPoint(null)}
                    style={{ padding: '0.25rem 0.6rem', flexShrink: 0 }}
                  >
                    ✕
                  </button>
                </div>
              </div>
            )}

            {/* Charts ────────────────────────────────────────────────────── */}
            <div style={{ display: 'grid', gridTemplateColumns: '1.25fr 1fr', gap: '1rem', marginBottom: '1.25rem' }}>
              <div className="tl-panel">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                  <div className="tl-eyebrow">{t('comparator.charts.stats')}</div>
                  <button
                    className="tl-btn-ghost"
                    title={t('comparator.chart.maximizeTooltip')}
                    onClick={() => setMaximized('stats')}
                    style={{ padding: '0.3rem 0.5rem', lineHeight: 0, display: 'flex', alignItems: 'center' }}
                  >
                    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                      <path d="M5 2H2v3M9 2h3v3M2 9v3h3M12 9v3h-3" />
                    </svg>
                    <span style={{ marginLeft: 6, fontSize: '0.7rem' }}>{t('comparator.chart.maximizeBtn')}</span>
                  </button>
                </div>
                {renderStats(300)}
              </div>

              <div className="tl-panel">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                  <div className="tl-eyebrow">{METRIC_LABELS[metric]}</div>
                  <button
                    className="tl-btn-ghost"
                    title={t('comparator.chart.maximizeTooltip')}
                    onClick={() => setMaximized('dps')}
                    style={{ padding: '0.3rem 0.5rem', lineHeight: 0, display: 'flex', alignItems: 'center' }}
                  >
                    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                      <path d="M5 2H2v3M9 2h3v3M2 9v3h3M12 9v3h-3" />
                    </svg>
                    <span style={{ marginLeft: 6, fontSize: '0.7rem' }}>{t('comparator.chart.maximizeBtn')}</span>
                  </button>
                </div>
                {renderDps(280)}
              </div>
            </div>

            {/* Equipment diff table (14 slots side-by-side vs Build Base) ──── */}
            {selBuilds.some((b) => b.equippedSlots && Object.keys(b.equippedSlots).length > 0) && (() => {
              const baseSlots = baseBuild?.equippedSlots ?? {}
              const diffSlotKeys = new Set<string>()
              const swapCountByBuild: Record<string, number> = {}
              for (const b of selBuilds) {
                if (b.id === baseBuild?.id) continue
                let swaps = 0
                for (const def of GEAR_SLOT_DEFS) {
                  const baseUid = baseSlots[def.key]
                  const curUid = b.equippedSlots?.[def.key]
                  if (baseUid !== curUid) {
                    swaps += 1
                    diffSlotKeys.add(def.key)
                  }
                }
                swapCountByBuild[b.id] = swaps
              }
              const visibleDefs = onlyDiffSlots
                ? GEAR_SLOT_DEFS.filter((d) => diffSlotKeys.has(d.key))
                : GEAR_SLOT_DEFS

              return (
                <div className="tl-panel" style={{ borderColor: 'rgba(212,175,55,0.35)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 10 }}>
                    <div>
                      <div className="tl-eyebrow" style={{ color: '#f0cc55', margin: 0 }}>
                        ⚔️ Comparação de Equipamentos (15 Slots · O que trocar vs "{baseBuild?.name ?? 'Base'}")
                      </div>
                      <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: 2 }}>
                        Peças destacadas em dourado/verde são as que mudam em relação à Build Base. Passe o mouse sobre qualquer peça para ver stats e rolls heroicos.
                      </div>
                    </div>
                    <button
                      className="tl-btn-ghost"
                      onClick={() => setOnlyDiffSlots((v) => !v)}
                      style={{
                        fontSize: '0.72rem',
                        padding: '0.26rem 0.65rem',
                        borderColor: onlyDiffSlots ? '#f0cc55' : undefined,
                        color: onlyDiffSlots ? '#f0cc55' : undefined,
                        background: onlyDiffSlots ? 'rgba(212,175,55,0.14)' : undefined,
                      }}
                    >
                      {onlyDiffSlots ? `Mostrar todos os 15 slots` : `Mostrar só trocas (${diffSlotKeys.size} slots)`}
                    </button>
                  </div>

                  {/* Cabeçalho das colunas */}
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: `125px repeat(${selBuilds.length}, minmax(175px, 1fr))`,
                      gap: '0.5rem',
                      padding: '0.35rem 0',
                      borderBottom: '1px solid var(--border-gold)',
                      fontSize: '0.72rem',
                      fontWeight: 700,
                      overflowX: 'auto',
                    }}
                  >
                    <div style={{ color: 'var(--text-muted)' }}>Slot</div>
                    {selBuilds.map((b, i) => (
                      <div
                        key={b.id}
                        style={{
                          color: COLORS[i % COLORS.length],
                          opacity: hidden.has(b.id) ? 0.3 : 1,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 6,
                        }}
                      >
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {b.id === baseBuild?.id ? `★ ${b.name}` : b.name}
                        </span>
                        {b.id !== baseBuild?.id && (
                          <span
                            className="font-mono"
                            style={{
                              fontSize: '0.62rem',
                              padding: '1px 6px',
                              borderRadius: 999,
                              background: (swapCountByBuild[b.id] ?? 0) > 0 ? 'rgba(212,175,55,0.16)' : 'rgba(255,255,255,0.05)',
                              color: (swapCountByBuild[b.id] ?? 0) > 0 ? '#f0cc55' : 'var(--text-muted)',
                              flexShrink: 0,
                            }}
                          >
                            {swapCountByBuild[b.id] ?? 0} troca(s)
                          </span>
                        )}
                      </div>
                    ))}
                  </div>

                  {/* Linhas dos 14 slots */}
                  {visibleDefs.length === 0 ? (
                    <div style={{ padding: '1rem 0', fontSize: '0.78rem', color: 'var(--text-muted)', textAlign: 'center' }}>
                      Todas as builds selecionadas usam exatamente as mesmas 15 peças.
                    </div>
                  ) : (
                    <div style={{ overflowX: 'auto' }}>
                      {visibleDefs.map((def) => {
                        const baseUid = baseSlots[def.key]
                        const rowHasDiff = diffSlotKeys.has(def.key)
                        return (
                          <div
                            key={def.key}
                            style={{
                              display: 'grid',
                              gridTemplateColumns: `125px repeat(${selBuilds.length}, minmax(175px, 1fr))`,
                              gap: '0.5rem',
                              padding: '0.38rem 0',
                              borderBottom: '1px solid rgba(255,255,255,0.05)',
                              alignItems: 'center',
                              background: rowHasDiff ? 'rgba(212,175,55,0.03)' : 'transparent',
                            }}
                          >
                            <div style={{ fontSize: '0.71rem', fontWeight: 700, color: rowHasDiff ? '#f0cc55' : 'var(--text-muted)' }}>
                              {def.label}
                            </div>
                            {selBuilds.map((b) => {
                              const uid = b.equippedSlots?.[def.key]
                              const item = uid ? EQUIPMENT_BY_UID.get(uid) ?? null : null
                              const isBase = b.id === baseBuild?.id
                              const isChanged = !isBase && uid !== baseUid
                              const isOwned = Boolean(uid && activeOwned[uid])

                              if (!item) {
                                return (
                                  <div key={b.id} style={{ fontSize: '0.7rem', color: 'var(--text-muted)', opacity: hidden.has(b.id) ? 0.25 : 0.6 }}>
                                    — vazio —
                                  </div>
                                )
                              }

                              return (
                                <WithEquipmentTooltip key={b.id} item={item} extraStats={b.slotExtraStats?.[def.key]}>
                                  <div
                                    style={{
                                      display: 'flex',
                                      alignItems: 'center',
                                      gap: 6,
                                      padding: '0.28rem 0.45rem',
                                      borderRadius: 7,
                                      background: isChanged ? 'rgba(61,214,140,0.09)' : 'rgba(15,17,23,0.65)',
                                      border: `1px solid ${isChanged ? 'rgba(61,214,140,0.45)' : `${gradeBorderColor(item.grade)}40`}`,
                                      opacity: hidden.has(b.id) ? 0.25 : (!isBase && !isChanged ? 0.58 : 1),
                                    }}
                                  >
                                    <EquipmentIcon item={item} size={26} />
                                    <div style={{ minWidth: 0, flex: 1 }}>
                                      <div style={{ fontSize: '0.71rem', fontWeight: isChanged || isBase ? 700 : 500, color: isChanged ? '#e2fbe9' : '#e2e4ec', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                        {item.namePt}
                                      </div>
                                      <div style={{ display: 'flex', gap: 5, alignItems: 'center', fontSize: '0.58rem' }}>
                                        {isBase ? (
                                          <span style={{ color: '#f0cc55', fontWeight: 700 }}>BASE</span>
                                        ) : isChanged ? (
                                          <>
                                            <span style={{ color: '#3dd68c', fontWeight: 800 }}>⇄ TROCAR</span>
                                            <span style={{ color: isOwned ? '#86efac' : '#fbbf24', fontWeight: 700 }}>
                                              {isOwned ? '✓ Arsenal' : '🛒 Farmar'}
                                            </span>
                                          </>
                                        ) : (
                                          <span style={{ color: 'var(--text-muted)' }}>= Igual</span>
                                        )}
                                      </div>
                                    </div>
                                  </div>
                                </WithEquipmentTooltip>
                              )
                            })}
                          </div>
                        )
                      })}
                    </div>
                  )}
                </div>
              )
            })()}

            {/* Stat table with deltas vs Build Base ──────────────────────── */}
            <div className="tl-panel">
              <div className="tl-eyebrow" style={{ marginBottom: 12 }}>
                {t('comparator.table')} · deltas em relação a "{baseBuild?.name ?? 'Base'}"
              </div>

              {/* Header row */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: `175px repeat(${selBuilds.length}, 1fr)`,
                  gap: '0.5rem',
                  padding: '0.35rem 0',
                  borderBottom: '1px solid var(--border-gold)',
                  fontSize: '0.72rem',
                  fontWeight: 700,
                }}
              >
                <div style={{ color: 'var(--text-muted)' }}>Métrica / Atributo</div>
                {selBuilds.map((b, i) => (
                  <div
                    key={b.id}
                    style={{
                      textAlign: 'right',
                      color: COLORS[i % COLORS.length],
                      opacity: hidden.has(b.id) ? 0.3 : 1,
                    }}
                  >
                    {b.id === baseBuild?.id ? `★ ${b.name.slice(0, 18)}` : b.name.slice(0, 20)}
                  </div>
                ))}
              </div>

              {TABLE_ROWS.map((row) => {
                const baseStats = baseBuild ? effectiveStatsMap.get(baseBuild.id) ?? baseBuild.stats : null
                const baseNum = baseStats && row.numeric ? row.numeric(baseStats, baseBuild ?? undefined) : null

                return (
                  <div
                    key={row.label}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: `175px repeat(${selBuilds.length}, 1fr)`,
                      gap: '0.5rem',
                      padding: '0.38rem 0',
                      borderBottom: '1px solid var(--border)',
                    }}
                  >
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-soft)', alignSelf: 'center' }}>
                      {row.label}
                    </div>
                    {selBuilds.map((b, i) => {
                      const eff = effectiveStatsMap.get(b.id) ?? b.stats
                      const isBase = b.id === baseBuild?.id
                      const num = row.numeric ? row.numeric(eff, b) : null
                      let deltaText = ''
                      let deltaColor = 'var(--text-muted)'

                      if (!isBase && baseNum !== null && num !== null) {
                        const rawDelta = num - baseNum
                        if (Math.abs(rawDelta) > 1e-4) {
                          const isGood = row.lowerIsBetter ? rawDelta < 0 : rawDelta > 0
                          deltaColor = isGood ? '#3dd68c' : '#f25f5c'
                          if (row.deltaAsPct) {
                            const pct = baseNum > 0 ? (rawDelta / baseNum) * 100 : 0
                            deltaText = fmtSignedPct(pct)
                          } else {
                            deltaText = fmtSigned(rawDelta, row.deltaSuffix ?? '', row.deltaDecimals ?? 1)
                          }
                        }
                      }

                      return (
                        <div
                          key={b.id}
                          className="font-mono"
                          style={{
                            fontSize: '0.76rem',
                            fontWeight: 600,
                            color: COLORS[i % COLORS.length],
                            textAlign: 'right',
                            opacity: hidden.has(b.id) ? 0.25 : 1,
                            transition: 'opacity 0.2s',
                          }}
                        >
                          <span>{row.value(eff, b)}</span>
                          {deltaText && (
                            <span style={{ marginLeft: 6, fontSize: '0.68rem', color: deltaColor }}>
                              ({deltaText})
                            </span>
                          )}
                        </div>
                      )
                    })}
                  </div>
                )
              })}
            </div>
          </>
        )}
      </div>
    </div>
  )
}

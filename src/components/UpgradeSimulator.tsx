import React, { useEffect, useMemo, useState } from 'react'
import {
  OFFENSIVE_STAT_META,
  applyStatDeltas,
  compareStatsForUpgrade,
  compareUpgradeOptions,
  effectiveCritChancePct,
  effectiveHeavyChancePct,
  type StatDeltaMap,
} from '../engine/upgradeAnalysis'
import { fmt, fmtDec, fmtP, fmtPct } from '../engine/fmt'
import type { Build, BuildStats, SlotExtraStat } from '../engine/types'
import {
  EQUIPMENT_BY_UID,
  EQUIPMENT_CATALOG,
  GEAR_SLOT_DEFS,
  SLOT_LABELS_PT,
  computeItemSwapDeltas,
  equipmentIconUrl,
  formatItemSummary,
  formatStatDeltaLabel,
  gradeBorderColor,
  searchEquipment,
  type CatalogEquipmentItem,
  type EquipmentSlot,
  type GearSlotKey,
} from '../engine/equipmentCatalog'
import { EquipmentPicker } from './EquipmentPicker'
import { SlotVariableStatsEditor } from './SkillCoreAndVars'
import { diffExtraStats } from '../engine/skillCoresCatalog'

interface Props {
  baseBuild: Build
  onSaveAsBuild: (name: string, stats: BuildStats, equippedSlots?: Record<string, number>) => Promise<void>
  onUpdateBaseEquippedSlots?: (equippedSlots: Record<string, number>) => Promise<void>
}

const PRESETS: Array<{ label: string; deltas: StatDeltaMap }> = [
  { label: '+120 Crit',       deltas: { critHitChance: 120 } },
  { label: '+120 Heavy',      deltas: { heavyAttackChance: 120 } },
  { label: '+80 Skill Boost', deltas: { skillDmgBoost: 80 } },
  { label: '+10% Crit Dmg',   deltas: { critDmgPct: 10 } },
  { label: '+5% CDR',         deltas: { cdrPct: 5 } },
  { label: '+5% Atk Spd',     deltas: { attackSpeedPct: 5 } },
  { label: '+50 Max Weapon',  deltas: { maxWeaponDmg: 50 } },
]

function fmtSignedPct(v: number): string {
  if (Math.abs(v) < 0.01) return '0,0%'
  return `${v > 0 ? '+' : ''}${fmtPct(v)}`
}

function fmtSigned(v: number, unit: '' | '%'): string {
  if (Math.abs(v) < 1e-4) return '0'
  const n = Number.isInteger(v) ? v.toLocaleString('pt-BR') : fmtDec(v, 1)
  return `${v > 0 ? '+' : ''}${n}${unit}`
}

function mergeDeltas(base: StatDeltaMap, extra: StatDeltaMap): StatDeltaMap {
  const out: StatDeltaMap = { ...base }
  for (const [k, v] of Object.entries(extra) as Array<[keyof BuildStats, number]>) {
    const sum = Number(((out[k] ?? 0) + v).toFixed(3))
    if (sum === 0) delete out[k]
    else out[k] = sum
  }
  return out
}

function ItemIcon({
  item,
  size = 38,
}: {
  item: CatalogEquipmentItem | null | undefined
  size?: number
}): React.ReactElement {
  const url = equipmentIconUrl(item)
  const border = gradeBorderColor(item?.grade)
  return (
    <div
      style={{
        width: size,
        height: size,
        borderRadius: '50%',
        border: `2px solid ${item ? border : 'var(--border)'}`,
        background: item ? 'radial-gradient(circle, rgba(255,255,255,0.08) 0%, rgba(12,14,20,0.95) 80%)' : 'rgba(255,255,255,0.03)',
        overflow: 'hidden',
        flexShrink: 0,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        boxShadow: item ? `0 0 8px ${border}44` : undefined,
      }}
    >
      {url ? (
        <img
          src={url}
          alt={item?.namePt ?? ''}
          width={size - 4}
          height={size - 4}
          loading="lazy"
          style={{ objectFit: 'contain', display: 'block' }}
        />
      ) : (
        <span style={{ fontSize: size * 0.35, color: 'var(--text-muted)' }}>·</span>
      )}
    </div>
  )
}

function ItemSearchField({
  label,
  placeholder,
  slot,
  value,
  onChange,
  compact = false,
}: {
  label?: string
  placeholder: string
  slot: EquipmentSlot | ''
  value: CatalogEquipmentItem | null
  onChange: (item: CatalogEquipmentItem | null) => void
  compact?: boolean
}): React.ReactElement {
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)

  const matches = useMemo(() => searchEquipment(query, slot, 30), [query, slot])

  return (
    <div style={{ position: 'relative', display: 'flex', flexDirection: 'column', gap: 3, flex: 1, minWidth: 0 }}>
      {label && <span style={{ fontSize: '0.73rem', color: 'var(--text-soft)', fontWeight: 600 }}>{label}</span>}
      <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
        {compact && <ItemIcon item={value} size={36} />}
        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
          <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
            <input
              type="text"
              className="tl-input"
              placeholder={placeholder}
              value={open ? query : value ? value.namePt : query}
              onFocus={() => {
                setOpen(true)
                if (value) setQuery(value.namePt)
              }}
              onBlur={() => setTimeout(() => setOpen(false), 160)}
              onChange={(e) => {
                setQuery(e.target.value)
                setOpen(true)
                if (!e.target.value.trim()) onChange(null)
              }}
              style={{ flex: 1, minWidth: 0, fontSize: compact ? '0.75rem' : '0.76rem', padding: compact ? '0.28rem 0.5rem' : undefined }}
            />
            {(value || query) && (
              <button
                type="button"
                className="tl-btn-ghost"
                onClick={() => {
                  onChange(null)
                  setQuery('')
                  setOpen(false)
                }}
                style={{ padding: '0.22rem 0.45rem', fontSize: '0.7rem', flexShrink: 0 }}
                title="Limpar seleção"
              >
                ✕
              </button>
            )}
          </div>
          {value && (
            <div
              style={{
                fontSize: '0.66rem',
                color: 'var(--text-muted)',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
              title={formatItemSummary(value)}
            >
              <span style={{ color: gradeBorderColor(value.grade), fontWeight: 600 }}>
                {value.grade} +{value.enchantMax}
              </span>
              {' · '}
              {formatItemSummary(value)}
            </div>
          )}
        </div>
      </div>

      {open && (
        <div
          style={{
            position: 'absolute',
            top: '100%',
            left: 0,
            right: 0,
            zIndex: 60,
            marginTop: 4,
            maxHeight: 250,
            overflowY: 'auto',
            borderRadius: 6,
            border: '1px solid var(--border-gold)',
            background: '#12151e',
            boxShadow: '0 10px 28px rgba(0,0,0,0.65)',
          }}
        >
          {matches.length === 0 ? (
            <div style={{ padding: '0.6rem 0.75rem', fontSize: '0.72rem', color: 'var(--text-muted)' }}>
              Nenhum item encontrado para "{query}".
            </div>
          ) : (
            matches.map((item) => (
              <button
                key={item.uid}
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault()
                  onChange(item)
                  setQuery(item.namePt)
                  setOpen(false)
                }}
                style={{
                  width: '100%',
                  textAlign: 'left',
                  border: 'none',
                  borderBottom: '1px solid rgba(255,255,255,0.06)',
                  background: value?.uid === item.uid ? 'rgba(212,175,55,0.16)' : 'transparent',
                  padding: '0.4rem 0.6rem',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                }}
              >
                <ItemIcon item={item} size={32} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6, fontSize: '0.74rem' }}>
                    <span style={{ color: '#e2e4ec', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      <span style={{ color: gradeBorderColor(item.grade), marginRight: 5 }}>
                        [{item.grade} +{item.enchantMax}]
                      </span>
                      {item.namePt}
                    </span>
                    <span style={{ color: 'var(--text-muted)', fontSize: '0.66rem', flexShrink: 0 }}>
                      {SLOT_LABELS_PT[item.slot]}
                    </span>
                  </div>
                  <div style={{ fontSize: '0.66rem', color: 'var(--text-soft)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {formatItemSummary(item)}
                  </div>
                </div>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  )
}

export function UpgradeSimulator({
  baseBuild,
  onSaveAsBuild,
  onUpdateBaseEquippedSlots,
}: Props): React.ReactElement {
  const [mode, setMode] = useState<'paperdoll' | 'ab'>('paperdoll')

  // ── Estado do Planejador por Slot (14 slots) ────────────────────────────────
  const [equippedMap, setEquippedMap] = useState<Record<string, number>>(
    () => ({ ...(baseBuild.equippedSlots ?? {}) }),
  )
  const [substituteMap, setSubstituteMap] = useState<Record<string, number>>({})
  const [curExtraMap, setCurExtraMap] = useState<Record<string, SlotExtraStat[]>>(
    () => ({ ...(baseBuild.slotExtraStats ?? {}) }),
  )
  const [subExtraMap, setSubExtraMap] = useState<Record<string, SlotExtraStat[]>>({})
  const [expandedVarSlots, setExpandedVarSlots] = useState<Record<string, boolean>>({})
  const [saving, setSaving] = useState<string | null>(null)
  const [savedMsg, setSavedMsg] = useState('')

  useEffect(() => {
    setEquippedMap({ ...(baseBuild.equippedSlots ?? {}) })
    setSubstituteMap({})
    setCurExtraMap({ ...(baseBuild.slotExtraStats ?? {}) })
    setSubExtraMap({})
    setExpandedVarSlots({})
  }, [baseBuild.id])

  function handleSetEquipped(slotKey: GearSlotKey, item: CatalogEquipmentItem | null) {
    const next = { ...equippedMap }
    if (item) next[slotKey] = item.uid
    else delete next[slotKey]
    setEquippedMap(next)
    if (onUpdateBaseEquippedSlots) {
      void onUpdateBaseEquippedSlots(next)
    }
  }

  function handleSetSubstitute(slotKey: GearSlotKey, item: CatalogEquipmentItem | null) {
    setSubstituteMap((prev) => {
      const next = { ...prev }
      if (item) next[slotKey] = item.uid
      else delete next[slotKey]
      return next
    })
  }

  // Calcula os deltas totais e por slot do Planejador (inclui status variáveis!)
  const paperdollCalc = useMemo(() => {
    let totalDeltas: StatDeltaMap = {}
    const perSlotDeltaPct: Record<string, number> = {}
    const perSlotDeltas: Record<string, StatDeltaMap> = {}
    let changedCount = 0

    for (const def of GEAR_SLOT_DEFS) {
      const curItem = equippedMap[def.key] ? EQUIPMENT_BY_UID.get(equippedMap[def.key]) ?? null : null
      const subUid = substituteMap[def.key]
      const subItem = subUid ? EQUIPMENT_BY_UID.get(subUid) ?? null : null
      const hasItemSwap = Boolean(subItem && (!curItem || curItem.uid !== subItem.uid))
      const curVars = curExtraMap[def.key] ?? []
      const hasSubVars = def.key in subExtraMap
      const varDelta = hasSubVars
        ? diffExtraStats(curVars, subExtraMap[def.key])
        : hasItemSwap
          ? diffExtraStats(curVars, [])
          : {}
      const hasVarChange = Object.keys(varDelta).length > 0

      if (!hasItemSwap && !hasVarChange) continue

      changedCount += 1
      const itemDelta = hasItemSwap ? computeItemSwapDeltas(curItem, subItem) : {}
      const slotDelta = mergeDeltas(itemDelta, varDelta)
      perSlotDeltas[def.key] = slotDelta
      totalDeltas = mergeDeltas(totalDeltas, slotDelta)

      const singleStats = applyStatDeltas(baseBuild.stats, slotDelta)
      perSlotDeltaPct[def.key] = compareStatsForUpgrade(baseBuild.stats, singleStats).trueDpsDeltaPct
    }

    const newStats = applyStatDeltas(baseBuild.stats, totalDeltas)
    const comparison = compareStatsForUpgrade(baseBuild.stats, newStats)
    return { totalDeltas, perSlotDeltaPct, perSlotDeltas, changedCount, newStats, comparison }
  }, [baseBuild.stats, equippedMap, substituteMap, curExtraMap, subExtraMap])

  async function handleSavePaperdoll() {
    if (paperdollCalc.changedCount === 0) return
    setSaving('paperdoll')
    setSavedMsg('')
    try {
      const mergedSlots = { ...equippedMap, ...substituteMap }
      const newName = `${baseBuild.name} · Nova config (${paperdollCalc.changedCount} troca${paperdollCalc.changedCount > 1 ? 's' : ''})`
      await onSaveAsBuild(newName, paperdollCalc.newStats, mergedSlots)
      setSavedMsg(`Nova configuração "${newName}" salva! Já aparece na aba Comparar Builds Salvas.`)
    } finally {
      setSaving(null)
    }
  }

  // ── Estado da Comparação Rápida (A × B) ─────────────────────────────────────
  const [slot, setSlot] = useState<EquipmentSlot | ''>('')
  const [currentItem, setCurrentItem] = useState<CatalogEquipmentItem | null>(null)
  const [itemA, setItemA] = useState<CatalogEquipmentItem | null>(null)
  const [itemB, setItemB] = useState<CatalogEquipmentItem | null>(null)
  const [extraA, setExtraA] = useState<StatDeltaMap>({})
  const [extraB, setExtraB] = useState<StatDeltaMap>({})
  const [showManual, setShowManual] = useState(false)

  const deltasA = useMemo(() => {
    const swap = itemA ? computeItemSwapDeltas(currentItem, itemA) : {}
    return mergeDeltas(swap, extraA)
  }, [currentItem, itemA, extraA])

  const deltasB = useMemo(() => {
    const swap = itemB ? computeItemSwapDeltas(currentItem, itemB) : {}
    return mergeDeltas(swap, extraB)
  }, [currentItem, itemB, extraB])

  const labelA = itemA ? itemA.namePt : 'Opção A'
  const labelB = itemB ? itemB.namePt : 'Opção B'

  const headToHead = useMemo(
    () =>
      compareUpgradeOptions(
        baseBuild.stats,
        { name: labelA, deltas: deltasA },
        { name: labelB, deltas: deltasB },
      ),
    [baseBuild.stats, labelA, labelB, deltasA, deltasB],
  )

  function setExtraDelta(side: 'A' | 'B', key: keyof BuildStats, raw: string) {
    const parsed = raw.trim() === '' || raw.trim() === '-' ? 0 : Number(raw.replace(',', '.'))
    const setter = side === 'A' ? setExtraA : setExtraB
    setter((prev) => {
      const next = { ...prev }
      if (!Number.isFinite(parsed) || parsed === 0) delete next[key]
      else next[key] = parsed
      return next
    })
  }

  function applyPreset(side: 'A' | 'B', preset: StatDeltaMap) {
    const setter = side === 'A' ? setExtraA : setExtraB
    setter((prev) => mergeDeltas(prev, preset))
  }

  async function handleSaveAB(side: 'A' | 'B') {
    const sim = side === 'A' ? headToHead.optionA : headToHead.optionB
    const item = side === 'A' ? itemA : itemB
    setSaving(side)
    setSavedMsg('')
    try {
      const cleanName = item
        ? `${baseBuild.name} · ${currentItem ? `${currentItem.namePt} → ` : ''}${item.namePt}`
        : `${baseBuild.name} · ${sim.name}`
      await onSaveAsBuild(cleanName, sim.stats)
      setSavedMsg(`Build "${cleanName}" salva! Já aparece na aba Comparar Builds Salvas.`)
    } finally {
      setSaving(null)
    }
  }

  const { optionA, optionB, winner, marginTrueDpsPct } = headToHead
  const hasAnyAB = Object.keys(deltasA).length > 0 || Object.keys(deltasB).length > 0

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      {/* Seletor de modo interno */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <div
          style={{
            display: 'inline-flex',
            border: '1px solid var(--border)',
            borderRadius: 6,
            overflow: 'hidden',
            background: 'var(--bg-card)',
          }}
        >
          {([
            { id: 'paperdoll', label: '🛡️ Planejador por Slot (Atual × Substituto)' },
            { id: 'ab',        label: '⚖️ Comparação Rápida (A × B)' },
          ] as const).map((tab) => (
            <button
              key={tab.id}
              onClick={() => setMode(tab.id)}
              style={{
                border: 'none',
                padding: '0.35rem 0.8rem',
                fontSize: '0.76rem',
                cursor: 'pointer',
                background: mode === tab.id ? 'rgba(212, 175, 55, 0.2)' : 'transparent',
                color: mode === tab.id ? '#f0cc55' : 'var(--text-soft)',
                fontWeight: mode === tab.id ? 700 : 500,
              }}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
          {EQUIPMENT_CATALOG.length.toLocaleString('pt-BR')} equipamentos oficiais com ícones do cliente TL
        </div>
      </div>

      {savedMsg && (
        <div
          className="tl-panel"
          style={{ padding: '0.55rem 0.9rem', fontSize: '0.78rem', color: '#3dd68c', borderColor: 'rgba(61,214,140,0.4)' }}
        >
          ✓ {savedMsg}
        </div>
      )}

      {mode === 'paperdoll' ? (
        <>
          {/* Painel STICKY de Resultado Global da Nova Configuração */}
          <div
            className="tl-panel"
            style={{
              position: 'sticky',
              top: 0,
              zIndex: 25,
              background: '#11141e',
              boxShadow: '0 8px 24px rgba(0,0,0,0.45)',
              borderColor:
                paperdollCalc.changedCount === 0
                  ? 'var(--border)'
                  : paperdollCalc.comparison.trueDpsDeltaPct >= 0
                    ? 'var(--border-gold)'
                    : 'rgba(242, 95, 92, 0.45)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 10 }}>
              <div>
                <div className="tl-eyebrow">
                  Nova Configuração sobre "{baseBuild.name}" ·{' '}
                  {paperdollCalc.changedCount === 0
                    ? 'nenhuma substituição selecionada'
                    : `${paperdollCalc.changedCount} peça${paperdollCalc.changedCount > 1 ? 's' : ''} substituída${paperdollCalc.changedCount > 1 ? 's' : ''}`}
                </div>
                <div style={{ fontSize: '0.78rem', color: 'var(--text-soft)', marginTop: 2 }}>
                  Selecione suas peças atuais na coluna da esquerda (salvas automaticamente na build) e teste substitutas na coluna ao lado.
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  className="tl-btn-ghost"
                  disabled={paperdollCalc.changedCount === 0}
                  onClick={() => { setSubstituteMap({}); setSubExtraMap({}) }}
                  style={{ fontSize: '0.74rem', padding: '0.3rem 0.7rem' }}
                >
                  Limpar substitutos
                </button>
                <button
                  className="tl-btn"
                  disabled={saving !== null || paperdollCalc.changedCount === 0}
                  onClick={() => void handleSavePaperdoll()}
                  style={{ fontSize: '0.74rem', padding: '0.32rem 0.8rem' }}
                >
                  {saving === 'paperdoll' ? 'Salvando…' : 'Salvar Nova Configuração como Build'}
                </button>
              </div>
            </div>

            {/* KPIs Antes → Depois */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(165px, 1fr))', gap: '0.6rem' }}>
              {[
                {
                  label: 'DPS Real (c/ CDR & AS)',
                  before: paperdollCalc.comparison.baseResult.trueDps,
                  after: paperdollCalc.comparison.candidateResult.trueDps,
                  pct: paperdollCalc.comparison.trueDpsDeltaPct,
                },
                {
                  label: 'Dano por Cast',
                  before: paperdollCalc.comparison.baseResult.avgDamage,
                  after: paperdollCalc.comparison.candidateResult.avgDamage,
                  pct: paperdollCalc.comparison.avgDamageDeltaPct,
                },
                {
                  label: 'Dano em 60s',
                  before: paperdollCalc.comparison.baseResult.totalDmg60s,
                  after: paperdollCalc.comparison.candidateResult.totalDmg60s,
                  pct: paperdollCalc.comparison.dmg60sDeltaPct,
                },
              ].map((kpi) => {
                const cls = kpi.pct > 0.15 ? 'tl-gain-pos' : kpi.pct < -0.15 ? 'tl-gain-neg' : 'tl-gain-neu'
                return (
                  <div
                    key={kpi.label}
                    style={{
                      padding: '0.55rem 0.75rem',
                      borderRadius: 6,
                      background: 'var(--bg-card)',
                      border: '1px solid var(--border)',
                    }}
                  >
                    <div style={{ fontSize: 10, color: 'var(--text-muted)', textTransform: 'uppercase' }}>{kpi.label}</div>
                    <div className="font-mono" style={{ fontSize: '0.96rem', fontWeight: 700, color: '#e2e4ec', marginTop: 2 }}>
                      {fmt(kpi.after)}
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, marginTop: 2 }}>
                      <span style={{ color: 'var(--text-muted)' }}>antes {fmt(kpi.before)}</span>
                      <span className={`font-mono ${cls}`} style={{ fontWeight: 700 }}>
                        {fmtSignedPct(kpi.pct)}
                      </span>
                    </div>
                  </div>
                )
              })}

              <div
                style={{
                  padding: '0.55rem 0.75rem',
                  borderRadius: 6,
                  background: 'var(--bg-card)',
                  border: '1px solid var(--border)',
                }}
              >
                <div style={{ fontSize: 10, color: 'var(--text-muted)', textTransform: 'uppercase' }}>Crit / Heavy Efetivo</div>
                <div className="font-mono" style={{ fontSize: '0.82rem', fontWeight: 700, color: '#e2e4ec', marginTop: 3 }}>
                  Crit {fmtP(effectiveCritChancePct(baseBuild.stats))} → {fmtP(effectiveCritChancePct(paperdollCalc.newStats))}
                </div>
                <div className="font-mono" style={{ fontSize: '0.82rem', color: 'var(--text-soft)', marginTop: 2 }}>
                  Heavy {fmtP(effectiveHeavyChancePct(baseBuild.stats))} → {fmtP(effectiveHeavyChancePct(paperdollCalc.newStats))}
                </div>
              </div>
            </div>

            {(paperdollCalc.comparison.topGains.length > 0 || paperdollCalc.comparison.topLosses.length > 0) && (
              <div style={{ marginTop: 10, paddingTop: 8, borderTop: '1px solid var(--border)', fontSize: '0.74rem', display: 'flex', gap: 16, flexWrap: 'wrap' }}>
                {paperdollCalc.comparison.topGains.length > 0 && (
                  <div>
                    <span style={{ color: '#3dd68c', fontWeight: 600 }}>Ganhos: </span>
                    <span style={{ color: 'var(--text-soft)' }}>
                      {paperdollCalc.comparison.topGains
                        .map((g) => `${g.label} ${fmtSigned(g.delta, g.unit)} (${fmtSignedPct(g.isolatedTrueDpsPct)})`)
                        .join(' · ')}
                    </span>
                  </div>
                )}
                {paperdollCalc.comparison.topLosses.length > 0 && (
                  <div>
                    <span style={{ color: '#f25f5c', fontWeight: 600 }}>Trade-offs: </span>
                    <span style={{ color: 'var(--text-soft)' }}>
                      {paperdollCalc.comparison.topLosses
                        .map((l) => `${l.label} ${fmtSigned(l.delta, l.unit)} (${fmtSignedPct(l.isolatedTrueDpsPct)})`)
                        .join(' · ')}
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Lista de 14 Slots agrupada por categoria: Armas | Armaduras | Acessórios */}
          {([
            { title: '⚔️ Armas (2)', color: '#f0cc55', keys: ['weaponMain', 'weaponOff'] },
            { title: '🛡️ Armaduras (6)', color: '#c084fc', keys: ['head', 'cloak', 'chest', 'hands', 'legs', 'feet'] },
            { title: '💍 Acessórios (6)', color: '#38bdf8', keys: ['necklace', 'bracelet', 'ring1', 'ring2', 'earring', 'belt'] },
          ] as const).map((group) => (
            <div key={group.title} className="tl-panel" style={{ padding: '0.75rem 1rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <div className="tl-eyebrow" style={{ color: group.color }}>{group.title}</div>
                <span style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>
                  Peça Equipada Atual → Peça Substituta · Impacto isolado no DPS Real
                </span>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {GEAR_SLOT_DEFS.filter((d) => (group.keys as readonly string[]).includes(d.key)).map((def) => {
                  const curItem = equippedMap[def.key] ? EQUIPMENT_BY_UID.get(equippedMap[def.key]) ?? null : null
                  const subItem = substituteMap[def.key] ? EQUIPMENT_BY_UID.get(substituteMap[def.key]) ?? null : null
                  const pct = paperdollCalc.perSlotDeltaPct[def.key]
                  const hasSwap = pct !== undefined
                  const isMissingCurrent = !curItem && Boolean(subItem)
                  const slotDeltas = paperdollCalc.perSlotDeltas[def.key] ?? {}
                  const deltaChips = Object.entries(slotDeltas).slice(0, 5)
                  const curVars = curExtraMap[def.key] ?? []
                  const subVars = subExtraMap[def.key] ?? []
                  const showVarsRow =
                    curItem?.grade === 'Heroico' ||
                    subItem?.grade === 'Heroico' ||
                    curVars.length > 0 ||
                    subVars.length > 0 ||
                    Boolean(expandedVarSlots[def.key])

                  return (
                    <div
                      key={def.key}
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 4,
                        padding: '0.45rem 0.55rem',
                        borderRadius: 8,
                        background: hasSwap ? 'rgba(212, 175, 55, 0.05)' : 'rgba(255,255,255,0.015)',
                        border: `1px solid ${isMissingCurrent ? 'rgba(240, 150, 90, 0.5)' : hasSwap ? 'rgba(212, 175, 55, 0.35)' : 'var(--border)'}`,
                      }}
                    >
                      <div
                        style={{
                          display: 'grid',
                          gridTemplateColumns: '115px minmax(220px, 1fr) 22px minmax(220px, 1fr) 78px',
                          gap: '0.55rem',
                          alignItems: 'center',
                        }}
                      >
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                          <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#e2e4ec' }}>
                            {def.label}
                          </span>
                          <button
                            type="button"
                            onClick={() => setExpandedVarSlots((prev) => ({ ...prev, [def.key]: !prev[def.key] }))}
                            style={{
                              alignSelf: 'flex-start',
                              background: 'none',
                              border: 'none',
                              padding: 0,
                              fontSize: '0.62rem',
                              color: showVarsRow ? '#f0965a' : 'var(--text-muted)',
                              cursor: 'pointer',
                            }}
                          >
                            {showVarsRow ? '▾ Variáveis' : '▸ + Variáveis'}
                          </button>
                        </div>

                        <EquipmentPicker
                          compact
                          slot={def.slot}
                          placeholder={`Equipada (${def.label})…`}
                          value={curItem}
                          extraStats={curVars}
                          onChange={(it) => handleSetEquipped(def.key, it)}
                        />

                        <div style={{ textAlign: 'center', color: hasSwap ? '#f0cc55' : 'var(--text-muted)', fontWeight: 700 }}>
                          →
                        </div>

                        <EquipmentPicker
                          compact
                          slot={def.slot}
                          placeholder={`Testar substituta…`}
                          value={subItem}
                          extraStats={subVars}
                          onChange={(it) => handleSetSubstitute(def.key, it)}
                        />

                        <div
                          className="font-mono"
                          style={{
                            textAlign: 'right',
                            fontSize: '0.8rem',
                            fontWeight: 700,
                            color: !hasSwap
                              ? 'var(--text-muted)'
                              : pct > 0.1
                                ? '#3dd68c'
                                : pct < -0.1
                                  ? '#f25f5c'
                                  : '#a8b5d4',
                          }}
                        >
                          {hasSwap ? fmtSignedPct(pct) : '—'}
                        </div>
                      </div>

                      {showVarsRow && (
                        <div
                          style={{
                            display: 'grid',
                            gridTemplateColumns: '115px minmax(220px, 1fr) 22px minmax(220px, 1fr) 78px',
                            gap: '0.55rem',
                            alignItems: 'start',
                            paddingTop: 2,
                          }}
                        >
                          <div style={{ fontSize: '0.62rem', color: '#f0965a', paddingTop: 6 }}>
                            Status variáveis
                          </div>
                          <SlotVariableStatsEditor
                            values={curVars}
                            maxRows={curItem?.randomStatSlots ?? (def.slot === 'weapon' ? 2 : 3)}
                            options={curItem?.randomStatOptions}
                            onChange={(next) => setCurExtraMap((prev) => ({ ...prev, [def.key]: next }))}
                          />
                          <div />
                          <SlotVariableStatsEditor
                            values={subVars}
                            maxRows={subItem?.randomStatSlots ?? (def.slot === 'weapon' ? 2 : 3)}
                            options={subItem?.randomStatOptions}
                            accentColor="#d4af37"
                            onChange={(next) => setSubExtraMap((prev) => ({ ...prev, [def.key]: next }))}
                          />
                          <div />
                        </div>
                      )}

                      {(deltaChips.length > 0 || isMissingCurrent) && (
                        <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap', paddingLeft: 123, alignItems: 'center' }}>
                          {isMissingCurrent && (
                            <span style={{ fontSize: '0.67rem', padding: '1px 6px', borderRadius: 4, background: 'rgba(240,150,90,0.16)', color: '#f0965a', border: '1px solid rgba(240,150,90,0.35)' }}>
                              ⚠️ Peça atual vazia — somando stats brutos (defina a peça atual para um delta exato)
                            </span>
                          )}
                          {deltaChips.map(([k, v]) => (
                            <span
                              key={k}
                              style={{
                                fontSize: '0.66rem',
                                fontFamily: 'JetBrains Mono, monospace',
                                padding: '1px 6px',
                                borderRadius: 4,
                                background: (v as number) > 0 ? 'rgba(61,214,140,0.12)' : 'rgba(242,95,92,0.12)',
                                color: (v as number) > 0 ? '#3dd68c' : '#f25f5c',
                              }}
                            >
                              {formatStatDeltaLabel(k as keyof BuildStats, v as number)}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>
          ))}
        </>
      ) : (
        /* ── Modo Comparação Rápida (A × B) ─────────────────────────────────── */
        <>
          <div
            className="tl-panel"
            style={{
              borderColor: winner === 'tie' ? 'var(--border)' : 'var(--border-gold)',
              background: winner === 'tie' ? undefined : 'rgba(212, 175, 55, 0.05)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 12 }}>
              <div>
                <div className="tl-eyebrow" style={{ marginBottom: 3 }}>
                  Comparação Rápida (A × B) sobre "{baseBuild.name}"
                </div>
                {!hasAnyAB ? (
                  <div style={{ fontSize: '0.84rem', color: 'var(--text-soft)' }}>
                    Escolha sua <strong style={{ color: '#e2e4ec' }}>peça atual</strong> (opcional) e pesquise a <strong style={{ color: '#7c5cfc' }}>Peça A</strong> e a <strong style={{ color: '#00d4ff' }}>Peça B</strong> diretamente nos cards abaixo.
                  </div>
                ) : winner === 'tie' ? (
                  <div style={{ fontSize: '0.96rem', fontWeight: 700, color: '#e2e4ec' }}>
                    Empate técnico entre {labelA} e {labelB}
                  </div>
                ) : (
                  <div style={{ fontSize: '1.02rem', fontWeight: 700, color: '#f0cc55' }}>
                    🏆 {winner === 'A' ? labelA : labelB} vence por{' '}
                    <span className="font-mono" style={{ color: '#3dd68c' }}>
                      +{fmtPct(marginTrueDpsPct)}
                    </span>{' '}
                    de DPS Real
                  </div>
                )}
              </div>
              <div className="font-mono" style={{ fontSize: '0.76rem', color: 'var(--text-soft)' }}>
                Base: DPS Real {fmt(optionA.comparison.baseResult.trueDps)} · Cast{' '}
                {fmt(optionA.comparison.baseResult.avgDamage)}
              </div>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '170px minmax(260px, 1fr)',
                gap: 10,
                alignItems: 'start',
                paddingTop: 10,
                borderTop: '1px solid var(--border)',
              }}
            >
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.73rem', color: 'var(--text-soft)', fontWeight: 600 }}>
                Tipo / Slot
                <select
                  className="tl-input"
                  aria-label="Filtrar slot"
                  value={slot}
                  onChange={(e) => setSlot(e.target.value as EquipmentSlot | '')}
                  style={{ fontSize: '0.76rem' }}
                >
                  <option value="">Todos os slots</option>
                  {(Object.keys(SLOT_LABELS_PT) as EquipmentSlot[]).map((s) => (
                    <option key={s} value={s}>
                      {SLOT_LABELS_PT[s]}
                    </option>
                  ))}
                </select>
              </label>

              <ItemSearchField
                compact
                label="Sua peça atual (que vai sair — opcional)"
                placeholder="Digite o nome da sua peça atual…"
                slot={slot}
                value={currentItem}
                onChange={setCurrentItem}
              />
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: '1rem' }}>
            {([
              { side: 'A' as const, sim: optionA, item: itemA, setItem: setItemA, extra: extraA, setExtra: setExtraA, deltas: deltasA, color: '#7c5cfc' },
              { side: 'B' as const, sim: optionB, item: itemB, setItem: setItemB, extra: extraB, setExtra: setExtraB, deltas: deltasB, color: '#00d4ff' },
            ]).map(({ side, sim, item, setItem, extra, setExtra, deltas, color }) => {
              const isWinner = winner === side && hasAnyAB
              const comp = sim.comparison
              const deltaCls =
                comp.trueDpsDeltaPct > 0.15
                  ? 'tl-gain-pos'
                  : comp.trueDpsDeltaPct < -0.15
                    ? 'tl-gain-neg'
                    : 'tl-gain-neu'

              return (
                <div
                  key={side}
                  className="tl-panel"
                  style={{
                    borderColor: isWinner ? '#d4af37' : `${color}55`,
                    background: isWinner ? 'rgba(212, 175, 55, 0.04)' : undefined,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 10,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span
                        style={{
                          width: 24,
                          height: 24,
                          borderRadius: 6,
                          background: `${color}22`,
                          border: `1px solid ${color}`,
                          color,
                          fontWeight: 800,
                          fontSize: '0.78rem',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        {side}
                      </span>
                      <span style={{ fontWeight: 700, fontSize: '0.88rem', color: '#e2e4ec' }}>Opção {side}</span>
                      {isWinner && <span className="tl-tag tl-tag-gold">MELHOR</span>}
                    </div>
                    <button
                      className="tl-btn-ghost"
                      onClick={() => {
                        setItem(null)
                        setExtra({})
                      }}
                      style={{ fontSize: '0.7rem', padding: '0.2rem 0.5rem' }}
                    >
                      Limpar
                    </button>
                  </div>

                  <ItemSearchField
                    compact
                    label={`Peça candidata ${side}`}
                    placeholder={`Pesquisar peça ${side} por nome…`}
                    slot={slot}
                    value={item}
                    onChange={setItem}
                  />

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '0.5rem' }}>
                    <div style={{ padding: '0.45rem 0.6rem', borderRadius: 6, background: 'var(--bg-card)', border: '1px solid var(--border)' }}>
                      <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>DPS Real</div>
                      <div className="font-mono" style={{ fontSize: '0.88rem', fontWeight: 700, color: '#e2e4ec' }}>
                        {fmt(comp.candidateResult.trueDps)}
                      </div>
                      <div className={`font-mono ${deltaCls}`} style={{ fontSize: 11, fontWeight: 700 }}>
                        {fmtSignedPct(comp.trueDpsDeltaPct)}
                      </div>
                    </div>
                    <div style={{ padding: '0.45rem 0.6rem', borderRadius: 6, background: 'var(--bg-card)', border: '1px solid var(--border)' }}>
                      <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>Dano / Cast</div>
                      <div className="font-mono" style={{ fontSize: '0.88rem', fontWeight: 700, color: '#e2e4ec' }}>
                        {fmt(comp.candidateResult.avgDamage)}
                      </div>
                      <div className="font-mono" style={{ fontSize: 11, color: comp.avgDamageDeltaPct >= 0 ? '#3dd68c' : '#f25f5c' }}>
                        {fmtSignedPct(comp.avgDamageDeltaPct)}
                      </div>
                    </div>
                    <div style={{ padding: '0.45rem 0.6rem', borderRadius: 6, background: 'var(--bg-card)', border: '1px solid var(--border)' }}>
                      <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>Crit / Heavy</div>
                      <div className="font-mono" style={{ fontSize: '0.76rem', fontWeight: 600, color: '#e2e4ec', marginTop: 2 }}>
                        {fmtP(effectiveCritChancePct(sim.stats))}
                      </div>
                      <div className="font-mono" style={{ fontSize: '0.76rem', color: 'var(--text-soft)' }}>
                        {fmtP(effectiveHeavyChancePct(sim.stats))}
                      </div>
                    </div>
                  </div>

                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                    {PRESETS.map((p) => (
                      <button
                        key={p.label}
                        className="tl-btn-ghost"
                        onClick={() => applyPreset(side, p.deltas)}
                        style={{ fontSize: '0.66rem', padding: '0.18rem 0.45rem' }}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>

                  {showManual && (
                    <div style={{ paddingTop: 8, borderTop: '1px solid var(--border)', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.35rem 0.65rem' }}>
                      {OFFENSIVE_STAT_META.map((meta) => {
                        const val = extra[meta.key]
                        const totalDelta = deltas[meta.key]
                        return (
                          <label
                            key={meta.key}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: 6,
                              fontSize: '0.7rem',
                              color: totalDelta ? '#e2e4ec' : 'var(--text-soft)',
                            }}
                          >
                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {meta.label}
                            </span>
                            <input
                              type="number"
                              step="any"
                              className="tl-input font-mono"
                              placeholder="0"
                              value={val ?? ''}
                              onChange={(e) => setExtraDelta(side, meta.key, e.target.value)}
                              style={{ width: 66, textAlign: 'right', fontSize: '0.72rem', padding: '0.18rem 0.35rem' }}
                            />
                          </label>
                        )
                      })}
                    </div>
                  )}

                  <div style={{ marginTop: 'auto', paddingTop: 6, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <button
                      className="tl-btn-ghost"
                      onClick={() => setShowManual((v) => !v)}
                      style={{ fontSize: '0.7rem', padding: '0.25rem 0.55rem' }}
                    >
                      {showManual ? 'Ocultar ajuste fino' : 'Ajustar stats manualmente'}
                    </button>
                    <button
                      className="tl-btn-ghost"
                      disabled={saving !== null || Object.keys(deltas).length === 0}
                      onClick={() => void handleSaveAB(side)}
                      style={{ fontSize: '0.74rem', padding: '0.3rem 0.7rem' }}
                    >
                      {saving === side ? 'Salvando…' : `Salvar Opção ${side} como Build`}
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}

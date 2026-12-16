import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  SKILL_CORE_BY_ID,
  VARIABLE_STAT_OPTIONS,
  searchSkillCores,
} from '../engine/skillCoresCatalog'
import { SKILL_CORE_EFFECTS } from '../engine/skillCoreEffects'
import { WEAPON_CATEGORY_LABELS_PT, type ItemTraitGroup, type RandomStatOption } from '../engine/equipmentCatalog'
import type { ExtraSlotStatKey, SlotExtraStat } from '../engine/types'

export function SkillCoreIcon({
  icon,
  size = 22,
}: {
  icon?: string
  size?: number
}): React.ReactElement {
  if (!icon) {
    return (
      <span
        style={{
          width: size,
          height: size,
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: Math.round(size * 0.65),
          flexShrink: 0,
        }}
      >
        💎
      </span>
    )
  }
  return (
    <img
      src={`./core-icons/${icon}`}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      style={{
        width: size,
        height: size,
        borderRadius: 5,
        objectFit: 'cover',
        border: '1px solid rgba(240,150,90,0.45)',
        background: '#0d1018',
        flexShrink: 0,
      }}
    />
  )
}

export function SkillCorePicker({
  target,
  label,
  valueId,
  allowedWeapons,
  onChange,
}: {
  target: 'weapon' | 'armor' | 'accessory'
  label: string
  valueId?: string
  allowedWeapons?: string[]
  onChange: (coreId: string | undefined) => void
}): React.ReactElement {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const rootRef = useRef<HTMLDivElement | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)

  const selected = valueId ? SKILL_CORE_BY_ID.get(valueId) ?? null : null

  useEffect(() => {
    if (!open) return
    const onOut = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false)
    }
    const onEsc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onOut)
    document.addEventListener('keydown', onEsc)
    return () => {
      document.removeEventListener('mousedown', onOut)
      document.removeEventListener('keydown', onEsc)
    }
  }, [open])

  const results = useMemo(() => {
    if (!open) return []
    const allowed = new Set((allowedWeapons ?? []).filter(Boolean))
    const all = searchSkillCores(query, target, allowed.size > 0 ? 180 : 40)
    if (allowed.size === 0) return all
    return all
      .filter((c) => {
        const reqW = c.weaponCategory || SKILL_CORE_EFFECTS[c.id]?.requiredWeapon
        return Boolean(reqW && allowed.has(reqW))
      })
      .slice(0, 40)
  }, [open, query, target, allowedWeapons])

  return (
    <div ref={rootRef} style={{ position: 'relative', minWidth: 0 }}>
      <div style={{ fontSize: '0.62rem', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 700, marginBottom: 2 }}>
        {label}
      </div>
      <div
        role="button"
        tabIndex={0}
        onClick={() => {
          setQuery('')
          setOpen(true)
          setTimeout(() => inputRef.current?.focus(), 10)
        }}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setQuery(''); setOpen(true) } }}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          padding: '0.32rem 0.5rem',
          borderRadius: 6,
          border: `1px solid ${open ? 'var(--gold)' : selected ? 'rgba(240,150,90,0.45)' : 'var(--border)'}`,
          background: selected ? 'rgba(240,150,90,0.08)' : 'rgba(255,255,255,0.025)',
          cursor: 'pointer',
        }}
        title={selected ? `${selected.namePt} (${selected.nameEn})${selected.note ? `\n${selected.note}` : ''}` : `Selecionar ${label}`}
      >
        <SkillCoreIcon icon={selected?.icon} size={20} />
        <div style={{ flex: 1, minWidth: 0 }}>
          {selected ? (
            <div style={{ fontSize: '0.74rem', fontWeight: 600, color: '#f4c89a', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {selected.namePt}
            </div>
          ) : (
            <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Selecionar núcleo…</div>
          )}
        </div>
        {selected && (
          <button
            type="button"
            title="Remover núcleo"
            onClick={(e) => { e.stopPropagation(); onChange(undefined) }}
            style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: '0.75rem', padding: '0 2px' }}
          >
            ✕
          </button>
        )}
      </div>

      {open && (
        <div
          style={{
            position: 'absolute',
            top: 'calc(100% + 4px)',
            left: 0,
            right: 0,
            minWidth: 270,
            zIndex: 70,
            background: '#131620',
            border: '1px solid #f0965a',
            borderRadius: 8,
            boxShadow: '0 12px 32px rgba(0,0,0,0.72)',
            padding: '0.45rem',
          }}
        >
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar núcleo (PT ou EN, ex: Emboscada, Massacre)..."
            style={{
              width: '100%',
              padding: '0.35rem 0.5rem',
              borderRadius: 5,
              border: '1px solid var(--border)',
              background: 'var(--bg)',
              color: 'var(--text)',
              fontSize: '0.75rem',
              outline: 'none',
              marginBottom: '0.35rem',
            }}
          />
          <div style={{ maxHeight: 210, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 2 }}>
            {results.length === 0 ? (
              <div style={{ padding: '0.5rem', fontSize: '0.72rem', color: 'var(--text-muted)', textAlign: 'center' }}>
                Nenhum núcleo encontrado.
              </div>
            ) : (
              results.map((core) => (
                <button
                  key={core.id}
                  type="button"
                  onClick={() => {
                    onChange(core.id)
                    setOpen(false)
                  }}
                  style={{
                    width: '100%',
                    textAlign: 'left',
                    padding: '0.34rem 0.45rem',
                    borderRadius: 5,
                    border: `1px solid ${core.id === valueId ? '#f0965a' : 'transparent'}`,
                    background: core.id === valueId ? 'rgba(240,150,90,0.16)' : 'rgba(255,255,255,0.02)',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                  }}
                >
                  <SkillCoreIcon icon={core.icon} size={24} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, justifyContent: 'space-between' }}>
                      <span style={{ fontSize: '0.75rem', fontWeight: 600, color: '#f0e6d2', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{core.namePt}</span>
                      {core.weaponCategory && (
                        <span style={{ fontSize: '0.62rem', color: '#f0965a', fontWeight: 600, flexShrink: 0 }}>
                          {WEAPON_CATEGORY_LABELS_PT[core.weaponCategory] ?? core.weaponCategory}
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: '0.64rem', color: 'var(--text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {core.nameEn}{core.note ? ` · ${core.note}` : ''}
                    </div>
                  </div>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  )
}

export function SlotVariableStatsEditor({
  values,
  onChange,
  accentColor = '#f0965a',
  maxRows = 2,
  options,
}: {
  values: SlotExtraStat[]
  onChange: (next: SlotExtraStat[]) => void
  accentColor?: string
  maxRows?: number
  /** Pool oficial de rolls variáveis e valores fixos da peça (de TLItemRandomStatGroup + TLStatsItemBaseValue). */
  options?: RandomStatOption[]
}): React.ReactElement {
  const hasOfficialPool = Boolean(options && options.length > 0)

  function updateRow(idx: number, patch: Partial<SlotExtraStat>) {
    const next = values.map((row, i) => (i === idx ? { ...row, ...patch } : row))
    onChange(next)
  }

  function handleSelectStat(idx: number, nextStat: ExtraSlotStatKey) {
    if (hasOfficialPool && options) {
      const opt = options.find((o) => o.stat === nextStat)
      updateRow(idx, { stat: nextStat, value: opt ? opt.value : values[idx]?.value ?? 0 })
    } else {
      updateRow(idx, { stat: nextStat })
    }
  }

  function addRow() {
    if (values.length >= maxRows) return
    const used = new Set(values.map((v) => v.stat))
    if (hasOfficialPool && options) {
      const first = options.find((o) => !used.has(o.stat)) ?? options[0]
      onChange([...values, { stat: first.stat, value: first.value }])
      return
    }
    const fallback = VARIABLE_STAT_OPTIONS.find((o) => !used.has(o.key)) ?? VARIABLE_STAT_OPTIONS[0]
    onChange([...values, { stat: fallback.key, value: fallback.pct ? 5 : 120 }])
  }

  function removeRow(idx: number) {
    onChange(values.filter((_, i) => i !== idx))
  }

  const usedStats = new Set(values.map((v) => v.stat))

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginTop: 4 }}>
      {values.map((row, idx) => {
        const officialOpt = options?.find((o) => o.stat === row.stat)
        const meta = VARIABLE_STAT_OPTIONS.find((o) => o.key === row.stat)
        return (
          <div key={idx} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <span style={{ fontSize: '0.62rem', color: accentColor, fontWeight: 700, minWidth: 26 }}>
              Var {idx + 1}
            </span>
            <select
              value={row.stat}
              onChange={(e) => handleSelectStat(idx, e.target.value as ExtraSlotStatKey)}
              style={{
                flex: 1,
                minWidth: 0,
                padding: '0.18rem 0.3rem',
                borderRadius: 5,
                border: `1px solid ${accentColor}44`,
                background: 'rgba(15,17,23,0.9)',
                color: '#e2e4ec',
                fontSize: '0.68rem',
              }}
            >
              {hasOfficialPool && options ? (
                <>
                  {!officialOpt && (
                    <option value={row.stat}>
                      {meta?.label ?? String(row.stat)} (fora da tabela)
                    </option>
                  )}
                  {options.map((opt) => {
                    const taken = usedStats.has(opt.stat) && opt.stat !== row.stat
                    const sign = opt.value > 0 ? '+' : ''
                    return (
                      <option key={`${opt.stat}_${opt.scope ?? 'all'}`} value={opt.stat} disabled={taken}>
                        {opt.labelPt} ({sign}{opt.value}{opt.unit})
                      </option>
                    )
                  })}
                </>
              ) : (
                VARIABLE_STAT_OPTIONS.map((opt) => (
                  <option key={opt.key} value={opt.key}>
                    {opt.label}
                  </option>
                ))
              )}
            </select>
            <input
              type="number"
              step={meta?.step ?? 1}
              value={row.value}
              readOnly={hasOfficialPool && Boolean(officialOpt)}
              title={hasOfficialPool && officialOpt ? 'Valor fixo oficial da tabela do jogo (Lv.75)' : 'Valor numérico'}
              onChange={(e) => updateRow(idx, { value: Number(e.target.value) || 0 })}
              style={{
                width: 64,
                padding: '0.18rem 0.32rem',
                borderRadius: 5,
                border: `1px solid ${accentColor}44`,
                background: hasOfficialPool && officialOpt ? 'rgba(240,150,90,0.1)' : 'rgba(15,17,23,0.9)',
                color: '#f0cc55',
                fontSize: '0.7rem',
                fontFamily: 'JetBrains Mono, monospace',
                textAlign: 'right',
              }}
            />
            <button
              type="button"
              title="Remover status variável"
              onClick={() => removeRow(idx)}
              style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: '0.72rem', padding: '0 2px' }}
            >
              ✕
            </button>
          </div>
        )
      })}
      {values.length < maxRows && (
        <button
          type="button"
          onClick={addRow}
          style={{
            alignSelf: 'flex-start',
            fontSize: '0.65rem',
            padding: '0.12rem 0.45rem',
            borderRadius: 4,
            border: `1px dashed ${accentColor}66`,
            background: 'rgba(240,150,90,0.06)',
            color: accentColor,
            cursor: 'pointer',
          }}
        >
          + Status variável ({values.length}/{maxRows})
        </button>
      )}
    </div>
  )
}

/**
 * Editor de Características (Traits) travado nas opções oficiais de TLItemTraitGroup + TLItemTraits.
 * Impede escolhas inválidas ou duplicadas e exibe o valor exato oficial (4/4).
 */
export function SlotTraitsEditor({
  traitGroup,
  traits,
  uniqueTrait,
  onChangeTraits,
  onChangeUniqueTrait,
  maxNormal = 3,
}: {
  traitGroup: ItemTraitGroup
  traits: string[]
  uniqueTrait?: string
  onChangeTraits: (next: string[]) => void
  onChangeUniqueTrait: (next?: string) => void
  maxNormal?: number
}): React.ReactElement {
  const used = new Set(traits)

  function setTraitAt(idx: number, nextId: string) {
    const next = traits.slice()
    next[idx] = nextId
    onChangeTraits(next)
  }

  function addTrait() {
    if (traits.length >= maxNormal) return
    const first = traitGroup.normal.find((o) => !used.has(o.id)) ?? traitGroup.normal[0]
    if (!first) return
    onChangeTraits([...traits, first.id])
  }

  function removeTrait(idx: number) {
    onChangeTraits(traits.filter((_, i) => i !== idx))
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
      {traits.map((tid, idx) => {
        const opt = traitGroup.normal.find((o) => o.id === tid)
        const sign = opt && opt.value > 0 ? '+' : ''
        return (
          <div key={idx} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <span style={{ fontSize: '0.62rem', color: '#60a5fa', fontWeight: 700, minWidth: 34 }}>
              Trait {idx + 1}
            </span>
            <select
              value={tid}
              onChange={(e) => setTraitAt(idx, e.target.value)}
              style={{
                flex: 1,
                minWidth: 0,
                padding: '0.18rem 0.3rem',
                borderRadius: 5,
                border: '1px solid rgba(96,165,250,0.35)',
                background: 'rgba(15,17,23,0.9)',
                color: '#e2e4ec',
                fontSize: '0.68rem',
              }}
            >
              {traitGroup.normal.map((o) => {
                const taken = used.has(o.id) && o.id !== tid
                const s = o.value > 0 ? '+' : ''
                return (
                  <option key={o.id} value={o.id} disabled={taken}>
                    {o.labelPt} ({s}{o.value}{o.unit})
                  </option>
                )
              })}
            </select>
            <span
              className="font-mono"
              title="Valor fixo oficial da característica (4/4)"
              style={{
                minWidth: 50,
                textAlign: 'right',
                fontSize: '0.69rem',
                color: '#93c5fd',
                fontWeight: 600,
              }}
            >
              {opt ? `${sign}${opt.value}${opt.unit}` : '—'}
            </span>
            <button
              type="button"
              title="Remover característica"
              onClick={() => removeTrait(idx)}
              style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: '0.72rem', padding: '0 2px' }}
            >
              ✕
            </button>
          </div>
        )
      })}

      {traits.length < maxNormal && traitGroup.normal.length > 0 && (
        <button
          type="button"
          onClick={addTrait}
          style={{
            alignSelf: 'flex-start',
            fontSize: '0.65rem',
            padding: '0.12rem 0.45rem',
            borderRadius: 4,
            border: '1px dashed rgba(96,165,250,0.5)',
            background: 'rgba(96,165,250,0.07)',
            color: '#93c5fd',
            cursor: 'pointer',
          }}
        >
          + Característica oficial ({traits.length}/{maxNormal})
        </button>
      )}

      {traitGroup.unique && traitGroup.unique.length > 0 && (
        <div style={{ marginTop: 4, paddingTop: 6, borderTop: '1px solid rgba(255,255,255,0.06)' }}>
          <div style={{ fontSize: '0.63rem', color: '#f0cc55', fontWeight: 700, marginBottom: 3 }}>
            ★ 4ª Característica Heroica (exclusiva)
          </div>
          <select
            value={uniqueTrait ?? ''}
            onChange={(e) => onChangeUniqueTrait(e.target.value || undefined)}
            style={{
              width: '100%',
              padding: '0.22rem 0.35rem',
              borderRadius: 5,
              border: '1px solid rgba(212,175,55,0.45)',
              background: 'rgba(15,17,23,0.9)',
              color: '#f0cc55',
              fontSize: '0.7rem',
            }}
          >
            <option value="">— Nenhuma selecionada —</option>
            {traitGroup.unique.map((o) => {
              const s = o.value > 0 ? '+' : ''
              return (
                <option key={o.id} value={o.id}>
                  {o.labelPt} ({s}{o.value}{o.unit})
                </option>
              )
            })}
          </select>
        </div>
      )}
    </div>
  )
}

import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  type CatalogEquipmentItem,
  type EquipmentSlot,
  WEAPON_CATEGORY_LABELS_PT,
  equipmentIconUrl,
  formatItemSummary,
  gradeBorderColor,
  searchEquipment,
} from '../engine/equipmentCatalog'
import type { SlotExtraStat } from '../engine/types'
import { WithEquipmentTooltip } from './EquipmentTooltip'

interface EquipmentPickerProps {
  slot: EquipmentSlot
  value: CatalogEquipmentItem | null
  onChange: (item: CatalogEquipmentItem | null) => void
  placeholder?: string
  compact?: boolean
  defaultWeaponCategory?: string
  extraStats?: SlotExtraStat[]
}

const GRADE_FILTERS = ['', 'Heroico', 'Épico II', 'Épico', 'Raro'] as const
const WEAPON_CATEGORIES = ['Gauntlet', 'Dagger', 'Sword2h', 'Sword', 'Bow', 'Crossbow', 'Staff', 'Wand', 'Spear', 'Orb'] as const

export function EquipmentIcon({
  item,
  size = 36,
  emptyLabel = '—',
}: {
  item: CatalogEquipmentItem | null
  size?: number
  emptyLabel?: string
}): React.ReactElement {
  const url = equipmentIconUrl(item)
  const border = item ? gradeBorderColor(item.grade) : 'rgba(255,255,255,0.12)'
  const badge = item
    ? item.itemLevel
      ? `${item.itemLevel}`
      : item.enchantMax > 0
        ? `+${item.enchantMax}`
        : ''
    : ''

  return (
    <div
      style={{
        position: 'relative',
        width: size,
        height: size,
        borderRadius: Math.max(6, Math.round(size * 0.18)),
        border: `1.5px solid ${border}`,
        background: item ? 'rgba(15,17,23,0.92)' : 'rgba(255,255,255,0.02)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
        flexShrink: 0,
        boxShadow: item?.grade === 'Heroico' ? '0 0 10px rgba(240,150,90,0.28)' : undefined,
      }}
    >
      {url ? (
        <img
          src={url}
          alt={item?.namePt ?? ''}
          style={{ width: size - 4, height: size - 4, objectFit: 'contain' }}
          loading="lazy"
        />
      ) : (
        <span style={{ fontSize: Math.max(10, Math.round(size * 0.3)), color: 'var(--text-muted)' }}>
          {emptyLabel}
        </span>
      )}
      {badge && size >= 30 && (
        <span
          style={{
            position: 'absolute',
            bottom: 0,
            right: 0,
            padding: '0 3px',
            fontSize: '0.58rem',
            lineHeight: '1.15',
            fontWeight: 700,
            fontFamily: 'var(--font-mono)',
            background: 'rgba(10,12,18,0.88)',
            color: item?.grade === 'Heroico' ? '#f0965a' : '#e5d4a1',
            borderTopLeftRadius: 4,
          }}
        >
          {badge}
        </span>
      )}
    </div>
  )
}

export function EquipmentPicker({
  slot,
  value,
  onChange,
  placeholder = 'Escolher peça...',
  compact = false,
  defaultWeaponCategory = '',
  extraStats,
}: EquipmentPickerProps): React.ReactElement {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [gradeFilter, setGradeFilter] = useState<string>('')
  const [weaponCat, setWeaponCat] = useState<string>(defaultWeaponCategory)
  const rootRef = useRef<HTMLDivElement | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    if (!open) return
    const onOutside = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onOutside)
    document.addEventListener('keydown', onEsc)
    return () => {
      document.removeEventListener('mousedown', onOutside)
      document.removeEventListener('keydown', onEsc)
    }
  }, [open])

  const results = useMemo(() => {
    if (!open) return []
    return searchEquipment(query, slot, 40, {
      grade: gradeFilter || undefined,
      category: slot === 'weapon' && weaponCat ? weaponCat : undefined,
    })
  }, [open, query, slot, gradeFilter, weaponCat])

  function openPicker() {
    setQuery('')
    setOpen(true)
    setTimeout(() => inputRef.current?.focus(), 10)
  }

  return (
    <div ref={rootRef} style={{ position: 'relative', minWidth: 0, width: '100%' }}>
      <WithEquipmentTooltip item={value} extraStats={extraStats} disabled={open}>
      <div
        onClick={openPicker}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openPicker() } }}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '0.5rem',
          padding: compact ? '0.32rem 0.45rem' : '0.45rem 0.6rem',
          borderRadius: 8,
          border: `1px solid ${open ? 'var(--gold)' : value ? `${gradeBorderColor(value.grade)}55` : 'var(--border)'}`,
          background: open ? 'rgba(212,175,55,0.06)' : 'rgba(255,255,255,0.025)',
          cursor: 'pointer',
          minWidth: 0,
          transition: 'border-color 0.15s',
        }}
      >
        <EquipmentIcon item={value} size={compact ? 32 : 38} />
        <div style={{ flex: 1, minWidth: 0 }}>
          {value ? (
            <>
              <div style={{
                fontSize: compact ? '0.78rem' : '0.84rem',
                fontWeight: 600,
                color: 'var(--text)',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}>
                {value.namePt}
              </div>
              <div style={{
                fontSize: '0.67rem',
                color: 'var(--text-muted)',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}>
                <span style={{ color: gradeBorderColor(value.grade), fontWeight: 600 }}>{value.grade}</span>
                {value.setNamePt ? ` · ${value.setNamePt}` : ''}
                {' · '}
                {formatItemSummary(value)}
              </div>
            </>
          ) : (
            <div style={{ fontSize: compact ? '0.76rem' : '0.82rem', color: 'var(--text-muted)' }}>
              {placeholder}
            </div>
          )}
        </div>
        {value && (
          <button
            type="button"
            title="Limpar slot"
            onClick={(e) => {
              e.stopPropagation()
              onChange(null)
            }}
            style={{
              background: 'none',
              border: 'none',
              color: 'var(--text-muted)',
              cursor: 'pointer',
              padding: '0.15rem 0.3rem',
              fontSize: '0.85rem',
              lineHeight: 1,
              flexShrink: 0,
            }}
          >
            ✕
          </button>
        )}
      </div>
      </WithEquipmentTooltip>

      {open && (
        <div
          style={{
            position: 'absolute',
            top: 'calc(100% + 4px)',
            left: 0,
            right: 0,
            minWidth: 320,
            zIndex: 60,
            background: '#131620',
            border: '1px solid var(--gold)',
            borderRadius: 10,
            boxShadow: '0 14px 36px rgba(0,0,0,0.72)',
            padding: '0.5rem',
          }}
        >
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar por nome, conjunto (ex: ancestral) ou tipo..."
            style={{
              width: '100%',
              padding: '0.42rem 0.6rem',
              borderRadius: 6,
              border: '1px solid var(--border)',
              background: 'var(--bg)',
              color: 'var(--text)',
              fontSize: '0.8rem',
              outline: 'none',
              marginBottom: '0.4rem',
            }}
          />

          {/* Filtros de raridade */}
          <div style={{ display: 'flex', gap: '0.28rem', flexWrap: 'wrap', marginBottom: slot === 'weapon' ? '0.35rem' : '0.45rem' }}>
            {GRADE_FILTERS.map((g) => {
              const active = gradeFilter === g
              return (
                <button
                  key={g || 'all'}
                  type="button"
                  onClick={() => setGradeFilter(g)}
                  style={{
                    padding: '0.16rem 0.45rem',
                    borderRadius: 5,
                    fontSize: '0.67rem',
                    fontWeight: active ? 700 : 500,
                    cursor: 'pointer',
                    border: `1px solid ${active ? (g ? gradeBorderColor(g) : 'var(--gold)') : 'rgba(255,255,255,0.1)'}`,
                    background: active ? 'rgba(212,175,55,0.16)' : 'rgba(255,255,255,0.03)',
                    color: active ? (g ? gradeBorderColor(g) : 'var(--gold-l)') : 'var(--text-muted)',
                  }}
                >
                  {g || 'Todas raridades'}
                </button>
              )
            })}
          </div>

          {/* Filtros de tipo de arma */}
          {slot === 'weapon' && (
            <div style={{ display: 'flex', gap: '0.25rem', flexWrap: 'wrap', marginBottom: '0.45rem' }}>
              <button
                type="button"
                onClick={() => setWeaponCat('')}
                style={{
                  padding: '0.14rem 0.42rem',
                  borderRadius: 5,
                  fontSize: '0.65rem',
                  cursor: 'pointer',
                  border: `1px solid ${!weaponCat ? 'var(--gold)' : 'rgba(255,255,255,0.1)'}`,
                  background: !weaponCat ? 'rgba(212,175,55,0.15)' : 'rgba(255,255,255,0.03)',
                  color: !weaponCat ? 'var(--gold-l)' : 'var(--text-muted)',
                }}
              >
                Todas armas
              </button>
              {WEAPON_CATEGORIES.map((cat) => {
                const active = weaponCat === cat
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setWeaponCat(active ? '' : cat)}
                    style={{
                      padding: '0.14rem 0.42rem',
                      borderRadius: 5,
                      fontSize: '0.65rem',
                      cursor: 'pointer',
                      border: `1px solid ${active ? 'var(--gold)' : 'rgba(255,255,255,0.1)'}`,
                      background: active ? 'rgba(212,175,55,0.15)' : 'rgba(255,255,255,0.03)',
                      color: active ? 'var(--gold-l)' : 'var(--text-muted)',
                    }}
                  >
                    {WEAPON_CATEGORY_LABELS_PT[cat] ?? cat}
                  </button>
                )
              })}
            </div>
          )}

          {/* Lista de resultados */}
          <div style={{ maxHeight: 260, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
            {results.length === 0 ? (
              <div style={{ padding: '0.65rem', fontSize: '0.75rem', color: 'var(--text-muted)', textAlign: 'center' }}>
                Nenhuma peça encontrada com esse filtro.
              </div>
            ) : (
              results.map((item) => {
                const selected = value?.uid === item.uid
                return (
                  <WithEquipmentTooltip key={item.uid} item={item}>
                  <button
                    type="button"
                    onClick={() => {
                      onChange(item)
                      setOpen(false)
                    }}
                    style={{
                      width: '100%',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.5rem',
                      padding: '0.38rem 0.45rem',
                      borderRadius: 7,
                      border: `1px solid ${selected ? 'var(--gold)' : 'transparent'}`,
                      background: selected ? 'rgba(212,175,55,0.12)' : 'rgba(255,255,255,0.02)',
                      color: 'var(--text)',
                      cursor: 'pointer',
                      textAlign: 'left',
                    }}
                  >
                    <EquipmentIcon item={item} size={34} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
                        <span style={{ fontSize: '0.79rem', fontWeight: 600, color: 'var(--text)' }}>
                          {item.namePt}
                        </span>
                        <span style={{ fontSize: '0.64rem', fontWeight: 700, color: gradeBorderColor(item.grade) }}>
                          {item.grade}
                        </span>
                        {item.setNamePt && (
                          <span style={{
                            fontSize: '0.62rem',
                            padding: '0.05rem 0.32rem',
                            borderRadius: 4,
                            background: 'rgba(192,132,252,0.14)',
                            color: '#d8b4fe',
                          }}>
                            {item.setNamePt}
                          </span>
                        )}
                      </div>
                      <div style={{ fontSize: '0.67rem', color: 'var(--text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {formatItemSummary(item)}
                      </div>
                    </div>
                  </button>
                  </WithEquipmentTooltip>
                )
              })
            )}
          </div>
        </div>
      )}
    </div>
  )
}

import React, { useState } from 'react'
import { createPortal } from 'react-dom'
import equipmentSourcesRaw from '../data/equipmentSources.json'

const SOURCES_BY_UID = ((equipmentSourcesRaw as { byUid?: Record<string, { craftable?: boolean; sources?: string[]; dropsFrom?: string[] }> }).byUid ?? {})
import {
  getSlotLabel,
  getWeaponCategoryLabel,
  getItemDisplayName,
  STAT_LABELS_PT,
  equipmentIconUrl,
  gradeBorderColor,
  type CatalogEquipmentItem,
} from '../engine/equipmentCatalog'
import { formatExtraSlotStat } from '../engine/skillCoresCatalog'
import type { BuildStats, SlotExtraStat } from '../engine/types'
import { useLangText } from '../i18n/useT'

const SCOPE_LABELS: Record<string, { textPt: string; textEn: string; color: string }> = {
  melee:  { textPt: 'Corpo a Corpo', textEn: 'Melee',  color: '#f0965a' },
  ranged: { textPt: 'Distância',     textEn: 'Ranged', color: '#38bdf8' },
  magic:  { textPt: 'Mágico',        textEn: 'Magic',  color: '#c084fc' },
}

const ATTR_LABELS_PT: Record<string, string> = {
  STR: 'Força',
  DEX: 'Destreza',
  WIS: 'Sabedoria',
  PER: 'Percepção',
  CON: 'Fortaleza',
}

const ATTR_LABELS_EN: Record<string, string> = {
  STR: 'Strength',
  DEX: 'Dexterity',
  WIS: 'Wisdom',
  PER: 'Perception',
  CON: 'Fortitude',
}

const STAT_LABELS_EN: Partial<Record<keyof BuildStats, string>> = {
  minWeaponDmg: 'Min Weapon Dmg',
  maxWeaponDmg: 'Max Weapon Dmg',
  critHitChance: 'Critical Hit',
  bossCritChance: 'Boss Critical Hit',
  heavyAttackChance: 'Heavy Attack',
  bossHeavyChance: 'Boss Heavy Attack',
  critDmgPct: 'Critical Damage',
  heavyAttackDmgComp: 'Heavy Attack Dmg',
  skillDmgBoost: 'Skill Damage Boost',
  speciesDmgBoost: 'Species Damage',
  bonusDmg: 'Bonus Damage',
  cdrPct: 'Cooldown Speed',
  attackSpeedPct: 'Attack Speed',
}

interface EquipmentTooltipCardProps {
  item: CatalogEquipmentItem
  extraStats?: SlotExtraStat[]
  anchorRect: DOMRect
}

function EquipmentTooltipCard({ item, extraStats, anchorRect }: EquipmentTooltipCardProps): React.ReactElement {
  const { isEn, tr } = useLangText()
  const border = gradeBorderColor(item.grade)
  const icon = equipmentIconUrl(item)
  const displayName = getItemDisplayName(item, isEn)
  const secondaryName = isEn ? item.namePt : item.nameEn
  const tooltipWidth = 310
  const estHeight = 260

  const spaceRight = window.innerWidth - anchorRect.right
  const left =
    spaceRight >= tooltipWidth + 16
      ? anchorRect.right + 10
      : Math.max(10, anchorRect.left - tooltipWidth - 10)
  const top = Math.min(
    Math.max(10, anchorRect.top - 8),
    Math.max(10, window.innerHeight - estHeight - 12),
  )

  const levelBadge = item.itemLevel
    ? (isEn ? `Lv.${item.itemLevel}` : `Nv.${item.itemLevel}`)
    : item.enchantMax > 0
      ? `+${item.enchantMax}`
      : ''
  const slotLabel =
    item.slot === 'weapon'
      ? getWeaponCategoryLabel(item.category, isEn) || tr('Arma', 'Weapon')
      : getSlotLabel(item.slot, isEn)

  const attrEntries = Object.entries(item.attributes ?? {}).filter(([, v]) => typeof v === 'number' && v !== 0)
  const statEntries = Object.entries(item.stats ?? {}).filter(
    ([k, v]) => k !== 'minWeaponDmg' && k !== 'maxWeaponDmg' && typeof v === 'number' && v !== 0,
  )
  const hasWeaponDmg = Boolean(item.stats.minWeaponDmg || item.stats.maxWeaponDmg)

  return createPortal(
    <div
      style={{
        position: 'fixed',
        top,
        left,
        width: tooltipWidth,
        zIndex: 99999,
        pointerEvents: 'none',
        background: 'rgba(13, 15, 22, 0.98)',
        border: `1.5px solid ${border}`,
        borderRadius: 10,
        boxShadow: `0 16px 40px rgba(0, 0, 0, 0.82), 0 0 18px ${border}33`,
        padding: '0.7rem 0.8rem',
        color: '#e6e8f0',
        fontFamily: 'Inter, system-ui, sans-serif',
      }}
    >
      {/* Cabeçalho */}
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', paddingBottom: 8, borderBottom: '1px solid rgba(255,255,255,0.08)' }}>
        <div
          style={{
            width: 44,
            height: 44,
            borderRadius: 8,
            border: `1.5px solid ${border}`,
            background: '#0b0d13',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            overflow: 'hidden',
            flexShrink: 0,
          }}
        >
          {icon && <img src={icon} alt={displayName} width={40} height={40} style={{ objectFit: 'contain' }} />}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: '0.84rem', fontWeight: 700, color: border, lineHeight: 1.25 }}>
            {displayName}
          </div>
          {secondaryName && secondaryName !== displayName && (
            <div style={{ fontSize: '0.67rem', color: '#8d95ab', marginTop: 1 }}>
              {secondaryName}
            </div>
          )}
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 4, fontSize: '0.66rem', color: '#b7bfd4' }}>
            <span style={{ color: border, fontWeight: 700 }}>{item.grade}</span>
            <span>·</span>
            <span>{slotLabel}</span>
            {levelBadge && (
              <>
                <span>·</span>
                <span style={{ color: '#f0cc55', fontFamily: 'JetBrains Mono, monospace', fontWeight: 700 }}>{levelBadge}</span>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Conjunto */}
      {item.setNamePt && (
        <div
          style={{
            marginTop: 7,
            padding: '0.25rem 0.5rem',
            borderRadius: 5,
            background: 'rgba(192, 132, 252, 0.12)',
            border: '1px solid rgba(192, 132, 252, 0.3)',
            fontSize: '0.7rem',
            color: '#e9d5ff',
            fontWeight: 600,
          }}
        >
          ✨ {item.setNamePt}
        </div>
      )}

      {/* Dano Base de Arma */}
      {hasWeaponDmg && (
        <div
          style={{
            marginTop: 7,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            padding: '0.32rem 0.5rem',
            borderRadius: 6,
            background: 'rgba(212, 175, 55, 0.1)',
            border: '1px solid rgba(212, 175, 55, 0.25)',
            fontSize: '0.74rem',
          }}
        >
          <span style={{ color: '#d4af37', fontWeight: 600 }}>{tr('Dano Base da Arma', 'Base Weapon Damage')}</span>
          <span style={{ fontFamily: 'JetBrains Mono, monospace', fontWeight: 700, color: '#f5e19a' }}>
            {item.stats.minWeaponDmg ?? 0} ~ {item.stats.maxWeaponDmg ?? 0}
          </span>
        </div>
      )}

      {/* Atributos Principais */}
      {attrEntries.length > 0 && (
        <div style={{ marginTop: 8 }}>
          <div style={{ fontSize: '0.62rem', color: '#8d95ab', textTransform: 'uppercase', fontWeight: 700, marginBottom: 4 }}>
            {tr('Atributos', 'Attributes')}
          </div>
          <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
            {attrEntries.map(([k, v]) => (
              <span
                key={k}
                style={{
                  fontSize: '0.7rem',
                  fontFamily: 'JetBrains Mono, monospace',
                  padding: '2px 7px',
                  borderRadius: 5,
                  background: 'rgba(124, 92, 252, 0.14)',
                  border: '1px solid rgba(124, 92, 252, 0.3)',
                  color: '#c4b5fd',
                  fontWeight: 600,
                }}
              >
                {(isEn ? ATTR_LABELS_EN[k] : ATTR_LABELS_PT[k]) ?? k} +{v}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Status Fixos */}
      {statEntries.length > 0 && (
        <div style={{ marginTop: 8 }}>
          <div style={{ fontSize: '0.62rem', color: '#8d95ab', textTransform: 'uppercase', fontWeight: 700, marginBottom: 4 }}>
            {tr('Status Fixos', 'Fixed Stats')}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
            {statEntries.map(([k, v]) => {
              const meta = STAT_LABELS_PT[k as keyof BuildStats]
              const labelStr = isEn ? (STAT_LABELS_EN[k as keyof BuildStats] ?? meta?.label ?? k) : (meta?.label ?? k)
              const scopeKey = item.statScopes?.[k as keyof BuildStats]
              const scope = scopeKey ? SCOPE_LABELS[scopeKey] : null
              const valStr = Number.isInteger(v) ? String(v) : (isEn ? (v as number).toFixed(1) : (v as number).toFixed(1).replace('.', ','))
              return (
                <div key={k} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.73rem', gap: 6 }}>
                  <span style={{ color: '#cfd5e6' }}>
                    {labelStr}
                    {scope && (
                      <span style={{ marginLeft: 5, fontSize: '0.63rem', color: scope.color, fontWeight: 600 }}>
                        ({isEn ? scope.textEn : scope.textPt})
                      </span>
                    )}
                  </span>
                  <span style={{ fontFamily: 'JetBrains Mono, monospace', fontWeight: 700, color: '#3dd68c' }}>
                    +{valStr}{meta?.pct ? '%' : ''}
                  </span>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* Status Variáveis configurados */}
      {extraStats && extraStats.length > 0 && (
        <div style={{ marginTop: 8, paddingTop: 6, borderTop: '1px solid rgba(255,255,255,0.08)' }}>
          <div style={{ fontSize: '0.62rem', color: '#f0965a', textTransform: 'uppercase', fontWeight: 700, marginBottom: 4 }}>
            {tr('Status Variáveis (Simulados / Heroico)', 'Variable Stats (Heroic / Rolls)')}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
            {extraStats.map((row, idx) => (
              <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.72rem' }}>
                <span style={{ color: '#f4c89a' }}>{tr('Linha', 'Line')} {idx + 1}</span>
                <span style={{ fontFamily: 'JetBrains Mono, monospace', fontWeight: 700, color: '#f0cc55' }}>
                  {formatExtraSlotStat(row.stat, row.value)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {!hasWeaponDmg && attrEntries.length === 0 && statEntries.length === 0 && (!extraStats || extraStats.length === 0) && (
        <div style={{ marginTop: 8, fontSize: '0.71rem', color: '#8d95ab', fontStyle: 'italic' }}>
          {tr('Sem status ofensivos fixos (verifique atributos defensivos ou status variáveis).', 'No fixed offensive stats (check defensive attributes or variable rolls).')}
        </div>
      )}

      {item.grade === 'Heroico' && (!extraStats || extraStats.length === 0) && (
        <div style={{ marginTop: 7, fontSize: '0.67rem', color: '#f0965a' }}>
          {tr('💎 Peça Heroica · aceita status variáveis e Núcleo de Habilidade', '💎 Heroic Piece · supports variable rolls & Skill Core')}
        </div>
      )}

      {(() => {
        const src = SOURCES_BY_UID[String(item.uid)]
        if (!src) return null
        const labels = [
          ...(src.sources ?? []),
          ...(src.craftable ? ['Craftável (Ferreiro / Litografia)'] : []),
        ]
        if (!labels.length) return null
        return (
          <div style={{ marginTop: 7, padding: '0.32rem 0.5rem', borderRadius: 6, background: 'rgba(56,189,248,0.08)', border: '1px solid rgba(56,189,248,0.25)', fontSize: '0.67rem', color: '#bae6fd' }}>
            <strong>📍 Onde conseguir:</strong> {labels.join(' · ')}
          </div>
        )
      })()}

      <div style={{ marginTop: 8, paddingTop: 5, borderTop: '1px solid rgba(255,255,255,0.06)', fontSize: '0.62rem', color: '#6b7280', fontFamily: 'JetBrains Mono, monospace', display: 'flex', justifyContent: 'space-between' }}>
        <span>UID {item.uid}</span>
        <span>{item.symbol}</span>
      </div>
    </div>,
    document.body,
  )
}

export function WithEquipmentTooltip({
  item,
  extraStats,
  disabled = false,
  children,
}: {
  item: CatalogEquipmentItem | null
  extraStats?: SlotExtraStat[]
  disabled?: boolean
  children: React.ReactElement
}): React.ReactElement {
  const [rect, setRect] = useState<DOMRect | null>(null)

  if (!item || disabled) return children

  return (
    <div
      style={{ display: 'contents' }}
      onMouseEnter={(e) => {
        const el = e.currentTarget.firstElementChild as HTMLElement | null
        if (el) setRect(el.getBoundingClientRect())
      }}
      onMouseLeave={() => setRect(null)}
    >
      {children}
      {rect && <EquipmentTooltipCard item={item} extraStats={extraStats} anchorRect={rect} />}
    </div>
  )
}

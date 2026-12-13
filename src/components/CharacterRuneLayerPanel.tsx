import React, { useEffect, useMemo, useState } from 'react'
import {
  RUNE_COLOR_META,
  RUNE_SLOT_DEFS,
  aggregateRuneSlots,
  calcRuneValue,
  getRuneOptions,
  resolveSlotSynergy,
} from '../engine/runeCatalog'
import type {
  CharacterProfile,
  CharacterRunePreset,
  RuneColor,
  RuneSocketEntry,
} from '../engine/types'

interface Props {
  character: CharacterProfile
  onSavePreset: (preset: CharacterRunePreset) => Promise<void>
  onDeletePreset: (presetId: string) => Promise<void>
  onSelectActivePreset: (presetId: string | undefined) => Promise<void>
  onFlash: (msg: string) => void
}

function createEmptyRunePreset(name = 'Novo Preset de Runas'): CharacterRunePreset {
  const agg = aggregateRuneSlots({})
  return {
    id: `rune_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name,
    slots: {},
    attrs: agg.attrs,
    offensive: agg.offensive,
    defensive: agg.defensive,
    updatedAt: new Date().toISOString(),
  }
}

const COLORS: RuneColor[] = ['Attack', 'Defense', 'Assist']

export function CharacterRuneLayerPanel({
  character,
  onSavePreset,
  onDeletePreset,
  onSelectActivePreset,
  onFlash,
}: Props): React.ReactElement {
  const presets = character.runePresets ?? []
  const activeId = character.activeRunePresetId ?? presets[0]?.id

  const [draft, setDraft] = useState<CharacterRunePreset>(() => {
    const found = presets.find((p) => p.id === activeId)
    return found ? structuredClone(found) : createEmptyRunePreset(`${character.name} · Runas`)
  })
  const [dirty, setDirty] = useState(false)
  const [groupFilter, setGroupFilter] = useState<'all' | 'weapon' | 'armor' | 'accessory'>('all')
  const [defaultLevel, setDefaultLevel] = useState<number>(80)
  const [syncingOverlay, setSyncingOverlay] = useState(false)

  async function handleSyncRunesFromOverlay() {
    setSyncingOverlay(true)
    try {
      const snap = await window.overlayAPI?.characterPresets?.()
      const builds = snap?.buildPresets ?? []
      if (builds.length === 0) {
        onFlash('Nenhum preset de Runas capturado ainda pelo Overlay. Ligue o Overlay e entre no personagem (login) 1 vez.')
        return
      }
      let imported = 0
      let lastSaved: CharacterRunePreset | null = null
      for (const bp of builds) {
        const rawSlots = bp.runeSlots ?? {}
        const cleanSlots: Record<string, RuneSocketEntry[]> = {}
        let validRunes = 0
        for (const [skey, list] of Object.entries(rawSlots)) {
          cleanSlots[skey] = list.slice(0, 3).map((r) => {
            if (r.statSymbol) validRunes += 1
            return {
              color: r.color,
              statSymbol: r.statSymbol || '',
              level: r.level || 80,
              instanceId: r.instanceId ?? undefined,
            }
          })
        }
        if (validRunes === 0) continue
        const agg = aggregateRuneSlots(cleanSlots)
        const preset: CharacterRunePreset = {
          id: `rune_net_${bp.index}`,
          name: `${character.name} · ${bp.name} (Jogo)`,
          slots: cleanSlots,
          attrs: agg.attrs,
          offensive: agg.offensive,
          defensive: agg.defensive,
          updatedAt: new Date().toISOString(),
          notes: `Sincronizado do login (${agg.totalRunes} runas, ${agg.activeSynergies} sinergias)`,
        }
        await onSavePreset(preset)
        lastSaved = preset
        imported += 1
      }
      if (lastSaved) {
        setDraft(structuredClone(lastSaved))
        setDirty(false)
        onFlash(`✅ ${imported} preset(s) de Runas & Sinergias sincronizado(s) direto do jogo!`)
      } else {
        onFlash('Os presets capturados ainda não tinham runas resolvidas. Entre no personagem com o Overlay ligado.')
      }
    } catch {
      onFlash('Não foi possível ler os presets de Runas do Overlay.')
    } finally {
      setSyncingOverlay(false)
    }
  }

  useEffect(() => {
    const found = (character.runePresets ?? []).find(
      (p) => p.id === (character.activeRunePresetId ?? character.runePresets?.[0]?.id),
    )
    if (found) {
      setDraft(structuredClone(found))
      setDirty(false)
    }
  }, [character.id, character.activeRunePresetId])

  const aggregated = useMemo(() => aggregateRuneSlots(draft.slots), [draft.slots])

  function getSlotSockets(slotKey: string): RuneSocketEntry[] {
    const cur = draft.slots[slotKey] ?? []
    const out: RuneSocketEntry[] = [
      cur[0] ?? { color: 'Attack', statSymbol: '', level: defaultLevel },
      cur[1] ?? { color: 'Attack', statSymbol: '', level: defaultLevel },
      cur[2] ?? { color: 'Assist', statSymbol: '', level: defaultLevel },
    ]
    return out
  }

  function updateSocket(slotKey: string, idx: number, patch: Partial<RuneSocketEntry>) {
    setDraft((prev) => {
      const list = [
        prev.slots[slotKey]?.[0] ?? { color: 'Attack', statSymbol: '', level: defaultLevel },
        prev.slots[slotKey]?.[1] ?? { color: 'Attack', statSymbol: '', level: defaultLevel },
        prev.slots[slotKey]?.[2] ?? { color: 'Assist', statSymbol: '', level: defaultLevel },
      ]
      const updated: RuneSocketEntry = { ...list[idx], ...patch }
      if (patch.color && patch.color !== list[idx].color && patch.statSymbol === undefined) {
        updated.statSymbol = ''
      }
      list[idx] = updated
      const nextSlots = { ...prev.slots, [slotKey]: list }
      const agg = aggregateRuneSlots(nextSlots)
      return {
        ...prev,
        slots: nextSlots,
        attrs: agg.attrs,
        offensive: agg.offensive,
        defensive: agg.defensive,
      }
    })
    setDirty(true)
  }

  function applyLevelToAll(lvl: number) {
    setDraft((prev) => {
      const nextSlots: Record<string, RuneSocketEntry[]> = {}
      for (const [k, list] of Object.entries(prev.slots)) {
        nextSlots[k] = list.map((s) => ({ ...s, level: lvl }))
      }
      const agg = aggregateRuneSlots(nextSlots)
      return { ...prev, slots: nextSlots, attrs: agg.attrs, offensive: agg.offensive, defensive: agg.defensive }
    })
    setDirty(true)
  }

  async function handleSave() {
    const agg = aggregateRuneSlots(draft.slots)
    const toSave: CharacterRunePreset = {
      ...draft,
      attrs: agg.attrs,
      offensive: agg.offensive,
      defensive: agg.defensive,
      updatedAt: new Date().toISOString(),
    }
    await onSavePreset(toSave)
    setDraft(toSave)
    setDirty(false)
    onFlash(`✅ Preset de Runas "${toSave.name}" salvo na Camada 3 (${agg.totalRunes} runas, ${agg.activeSynergies} sinergias)!`)
  }

  const summaryChips = useMemo(() => {
    const rows: Array<{ label: string; value: string; color: string }> = []
    const a = aggregated.attrs
    if (a.STR) rows.push({ label: 'FOR', value: `+${a.STR}`, color: '#f0cc55' })
    if (a.DEX) rows.push({ label: 'DES', value: `+${a.DEX}`, color: '#f0cc55' })
    if (a.WIS) rows.push({ label: 'SAB', value: `+${a.WIS}`, color: '#f0cc55' })
    if (a.PER) rows.push({ label: 'PER', value: `+${a.PER}`, color: '#f0cc55' })
    if (a.CON) rows.push({ label: 'CON', value: `+${a.CON}`, color: '#f0cc55' })
    const o = aggregated.offensive
    if (o.critHitChance) rows.push({ label: 'Crítico', value: `+${o.critHitChance}`, color: '#f0cc55' })
    if (o.bossCritChance) rows.push({ label: 'Crit Boss', value: `+${o.bossCritChance}`, color: '#fbbf24' })
    if (o.critDmgPct) rows.push({ label: 'Dano Crít.', value: `+${o.critDmgPct}%`, color: '#f59e0b' })
    if (o.heavyAttackChance) rows.push({ label: 'Pesado', value: `+${o.heavyAttackChance}`, color: '#c084fc' })
    if (o.bossHeavyChance) rows.push({ label: 'Pesado Boss', value: `+${o.bossHeavyChance}`, color: '#a78bfa' })
    if (o.skillDmgBoost) rows.push({ label: 'Amplif. Skill', value: `+${o.skillDmgBoost}`, color: '#38bdf8' })
    if (o.bonusDmg) rows.push({ label: 'Bônus Dano', value: `+${o.bonusDmg}`, color: '#fb923c' })
    if (o.attackSpeedPct) rows.push({ label: 'Vel. Ataque', value: `+${o.attackSpeedPct}%`, color: '#38bdf8' })
    if (o.cdrPct) rows.push({ label: 'CDR', value: `+${o.cdrPct}%`, color: '#34d399' })
    const d = aggregated.defensive
    if (d.maxHealth) rows.push({ label: 'Vida Máx.', value: `+${d.maxHealth}`, color: '#f87171' })
    if (d.damageReduction) rows.push({ label: 'Red. Dano', value: `+${d.damageReduction}`, color: '#fbbf24' })
    if (d.skillDamageResist) rows.push({ label: 'Resist. Skill', value: `+${d.skillDamageResist}`, color: '#2dd4bf' })
    return rows
  }, [aggregated])

  const visibleSlots = RUNE_SLOT_DEFS.filter((s) => groupFilter === 'all' || s.group === groupFilter)

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
      {/* Barra de Presets */}
      <div className="tl-panel" style={{ borderColor: 'rgba(56,189,248,0.4)', padding: '0.8rem 1rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <select
            className="tl-input"
            value={presets.some((p) => p.id === draft.id) ? draft.id : ''}
            onChange={(e) => {
              const found = presets.find((p) => p.id === e.target.value)
              if (found) {
                setDraft(structuredClone(found))
                setDirty(false)
                void onSelectActivePreset(found.id)
              }
            }}
            style={{ fontSize: '0.78rem', padding: '0.3rem 0.55rem', fontWeight: 700, minWidth: 220 }}
          >
            {presets.length === 0 && <option value="">Nenhum preset de Runas salvo</option>}
            {presets.map((p) => (
              <option key={p.id} value={p.id}>
                💎 {p.name}
              </option>
            ))}
          </select>

          <input
            className="tl-input"
            value={draft.name}
            onChange={(e) => { setDraft((p) => ({ ...p, name: e.target.value })); setDirty(true) }}
            placeholder="Nome do preset de Runas"
            style={{ fontSize: '0.78rem', width: 220 }}
          />

          <button
            className="tl-btn-ghost"
            onClick={() => { setDraft(createEmptyRunePreset(`${character.name} · Runas #${presets.length + 1}`)); setDirty(true) }}
            style={{ fontSize: '0.74rem' }}
          >
            + Novo Preset
          </button>

          {presets.some((p) => p.id === draft.id) && (
            <button
              className="tl-btn-ghost"
              onClick={() => void onDeletePreset(draft.id)}
              style={{ fontSize: '0.74rem', color: '#fca5a5', borderColor: 'rgba(248,113,113,0.35)' }}
            >
              Excluir
            </button>
          )}
        </div>

        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <button
            className="tl-btn-ghost"
            disabled={syncingOverlay}
            onClick={() => void handleSyncRunesFromOverlay()}
            style={{ fontSize: '0.75rem', borderColor: 'rgba(61,214,140,0.45)', color: '#3dd68c', fontWeight: 700 }}
          >
            {syncingOverlay ? 'Sincronizando...' : '📡 Sincronizar Runas do Jogo (Overlay)'}
          </button>
          <button
            className="tl-btn"
            onClick={() => void handleSave()}
            disabled={!dirty && presets.some((p) => p.id === draft.id)}
            style={{ fontSize: '0.78rem', padding: '0.4rem 1rem' }}
          >
            💾 Salvar Preset de Runas
          </button>
        </div>
      </div>

      {/* Resumo Consolidado da Camada 3 */}
      <div className="tl-panel" style={{ padding: '0.75rem 1rem', borderColor: 'rgba(61,214,140,0.35)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6, flexWrap: 'wrap', gap: 8 }}>
          <div className="tl-eyebrow" style={{ color: '#3dd68c' }}>
            ✨ Totais da Camada 3 — {aggregated.totalRunes} runas · {aggregated.activeSynergies} sinergias oficiais ativas
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.72rem' }}>
            <span style={{ color: 'var(--text-muted)' }}>Nível padrão:</span>
            <input
              type="number"
              min={1}
              max={120}
              className="tl-input font-mono"
              value={defaultLevel}
              onChange={(e) => setDefaultLevel(Math.max(1, Math.min(120, Number(e.target.value) || 80)))}
              style={{ width: 54, fontSize: '0.74rem', textAlign: 'center', padding: '0.16rem 0.25rem' }}
            />
            <button
              className="tl-btn-ghost"
              onClick={() => applyLevelToAll(defaultLevel)}
              style={{ fontSize: '0.68rem', padding: '0.16rem 0.5rem' }}
            >
              Aplicar Nv.{defaultLevel} em todas
            </button>
          </div>
        </div>
        {summaryChips.length === 0 ? (
          <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
            Selecione as 3 runas de cada slot abaixo — os valores por nível e a Sinergia oficial de cada peça são calculados automaticamente pelo datamine.
          </div>
        ) : (
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {summaryChips.map((r) => (
              <span
                key={r.label}
                className="font-mono"
                style={{
                  fontSize: '0.73rem',
                  padding: '3px 9px',
                  borderRadius: 6,
                  background: 'rgba(255,255,255,0.04)',
                  border: '1px solid rgba(255,255,255,0.1)',
                  color: r.color,
                  fontWeight: 700,
                }}
              >
                {r.label}: {r.value}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Filtro de grupo */}
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        {([
          ['all', 'Todos os 14 slots'],
          ['weapon', '⚔️ Armas (2)'],
          ['armor', '🛡️ Armaduras (6)'],
          ['accessory', '💍 Acessórios (6)'],
        ] as const).map(([id, label]) => (
          <button
            key={id}
            className="tl-btn-ghost"
            onClick={() => setGroupFilter(id)}
            style={{
              fontSize: '0.73rem',
              padding: '0.24rem 0.65rem',
              borderColor: groupFilter === id ? '#38bdf8' : undefined,
              color: groupFilter === id ? '#7dd3fc' : undefined,
              background: groupFilter === id ? 'rgba(56,189,248,0.12)' : undefined,
            }}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Grade dos Slots */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(410px, 1fr))', gap: '0.75rem' }}>
        {visibleSlots.map((slot) => {
          const sockets = getSlotSockets(slot.slotKey)
          const filled = sockets.filter((s) => Boolean(s.statSymbol))
          const synergy = resolveSlotSynergy(slot.category, filled)

          return (
            <div key={slot.slotKey} className="tl-panel" style={{ padding: '0.75rem 0.9rem', display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: '0.8rem', fontWeight: 800, color: '#f0cc55' }}>
                  {slot.labelPt}
                </span>
                {synergy ? (
                  <span
                    className="font-mono"
                    style={{
                      fontSize: '0.67rem',
                      padding: '2px 7px',
                      borderRadius: 5,
                      background: 'rgba(61,214,140,0.14)',
                      border: '1px solid rgba(61,214,140,0.4)',
                      color: '#3dd68c',
                      fontWeight: 700,
                    }}
                  >
                    ✨ Sinergia: {synergy.stats.map((st) => `${st.labelPt} +${st.value}${st.isPct ? '%' : ''}`).join(' · ')}
                  </span>
                ) : (
                  <span style={{ fontSize: '0.65rem', color: 'var(--text-muted)' }}>
                    Preencha 3 runas p/ Sinergia
                  </span>
                )}
              </div>

              {sockets.map((sock, idx) => {
                const opts = getRuneOptions(slot.category, sock.color)
                const selectedOpt = opts.find((o) => o.symbol === sock.statSymbol) ?? null
                const val = selectedOpt ? calcRuneValue(selectedOpt, sock.level) : null
                const cMeta = RUNE_COLOR_META[sock.color]

                return (
                  <div key={idx} style={{ display: 'grid', gridTemplateColumns: '98px 1fr 56px 58px', gap: 5, alignItems: 'center' }}>
                    <select
                      className="tl-input"
                      value={sock.color}
                      onChange={(e) => updateSocket(slot.slotKey, idx, { color: e.target.value as RuneColor })}
                      style={{
                        fontSize: '0.7rem',
                        padding: '0.2rem 0.3rem',
                        color: cMeta.color,
                        background: cMeta.bg,
                        fontWeight: 700,
                      }}
                    >
                      {COLORS.map((c) => (
                        <option key={c} value={c} style={{ background: '#11131a', color: RUNE_COLOR_META[c].color }}>
                          {c === 'Attack' ? '🔴 Ataque' : c === 'Defense' ? '🔵 Defesa' : '🟡 Suporte'}
                        </option>
                      ))}
                    </select>

                    <select
                      className="tl-input"
                      value={sock.statSymbol}
                      onChange={(e) => updateSocket(slot.slotKey, idx, { statSymbol: e.target.value })}
                      style={{ fontSize: '0.71rem', padding: '0.2rem 0.35rem' }}
                    >
                      <option value="">— Vazio —</option>
                      {opts.map((o) => (
                        <option key={o.symbol} value={o.symbol}>
                          {o.labelPt}
                        </option>
                      ))}
                    </select>

                    <input
                      type="number"
                      min={1}
                      max={120}
                      className="tl-input font-mono"
                      value={sock.level}
                      onChange={(e) => updateSocket(slot.slotKey, idx, { level: Math.max(1, Math.min(120, Number(e.target.value) || 1)) })}
                      title="Nível da Runa"
                      style={{ fontSize: '0.72rem', textAlign: 'center', padding: '0.2rem 0.25rem' }}
                    />

                    <span
                      className="font-mono"
                      style={{
                        fontSize: '0.72rem',
                        textAlign: 'right',
                        fontWeight: 700,
                        color: val !== null ? '#3dd68c' : 'var(--text-muted)',
                      }}
                    >
                      {val !== null ? `+${val}${selectedOpt?.isPct ? '%' : ''}` : '—'}
                    </span>
                  </div>
                )
              })}
            </div>
          )
        })}
      </div>
    </div>
  )
}

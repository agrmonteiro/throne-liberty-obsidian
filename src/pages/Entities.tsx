import React, { useEffect, useMemo, useState } from 'react'
import { useOverlay } from '../hooks/useOverlay'
import { characterStatRows } from '../engine/characterStats'
import type { EntitiesSnapshot, EntityKind, EntityRecord } from '../engine/entityStore'
import { overlaySkillNames } from '../engine/overlaySkillReference'
import { EQUIPMENT_BY_UID, equipmentIconUrl, gradeBorderColor } from '../engine/equipmentCatalog'
import { fmt, fmtP } from '../engine/fmt'

const KIND_LABELS: Record<EntityKind, { label: string; color: string; icon: string }> = {
  'local-player': { label: 'Você (Local)',   color: '#f0cc55', icon: '★' },
  player:         { label: 'Personagem',     color: '#00d4ff', icon: '👤' },
  monster:        { label: 'Monstro / Chefe', color: '#f25f5c', icon: '👹' },
  unknown:        { label: 'Entidade',       color: '#a8b5d4', icon: '◈' },
}

export function Entities({
  onOpenBuildImport,
}: {
  onOpenBuildImport?: () => void
} = {}): React.ReactElement {
  const { state: overlayState, act: overlayAct } = useOverlay()
  const overlayBusy = ['live', 'starting', 'replay'].includes(overlayState.status)

  const [snapshot, setSnapshot] = useState<EntitiesSnapshot | null>(null)
  const [filterKind, setFilterKind] = useState<'all' | 'players' | 'monsters'>('all')
  const [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [statFilter, setStatFilter] = useState('')
  const [autoRefresh, setAutoRefresh] = useState(true)

  async function refresh(): Promise<void> {
    if (!window.overlayAPI?.entities) return
    try {
      const next = await window.overlayAPI.entities()
      setSnapshot(next)
    } catch {
      // ignora erro transitório
    }
  }

  useEffect(() => {
    void refresh()
    if (!autoRefresh) return
    const timer = setInterval(() => void refresh(), 2000)
    return () => clearInterval(timer)
  }, [autoRefresh, overlayState.status])

  const filtered = useMemo(() => {
    const list = snapshot?.entities ?? []
    const q = query.trim().toLowerCase()
    return list.filter((e) => {
      if (filterKind === 'players' && e.kind !== 'local-player' && e.kind !== 'player') return false
      if (filterKind === 'monsters' && e.kind !== 'monster') return false
      if (q) {
        const hay = `${e.name ?? ''} ${e.entityId} ${e.npcId ?? ''}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [snapshot, filterKind, query])

  const selectedEntity: EntityRecord | null = useMemo(() => {
    if (!snapshot?.entities.length) return null
    if (selectedId !== null) {
      const found = snapshot.entities.find((e) => e.entityId === selectedId)
      if (found) return found
    }
    return filtered[0] ?? snapshot.entities[0] ?? null
  }, [snapshot, selectedId, filtered])

  const localStatRows = useMemo(() => {
    if (!selectedEntity?.isLocal || !snapshot?.localStats) return []
    const all = characterStatRows(snapshot.localStats)
    const q = statFilter.trim().toLowerCase()
    if (!q) return all
    return all.filter(
      (r) => r.name.toLowerCase().includes(q) || r.english.toLowerCase().includes(q) || r.id.includes(q),
    )
  }, [selectedEntity, snapshot?.localStats, statFilter])

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
      <div className="tl-hero" style={{ flexShrink: 0 }}>
        <h1>Entidades ao Vivo</h1>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <p style={{ margin: 0 }}>
            Dados consolidados por entidade (Personagens, Monstros e Chefes) direto dos pacotes da sessão.
          </p>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span
              className="tl-tag"
              style={{
                fontSize: '0.72rem',
                background: overlayState.status === 'live' ? 'rgba(61,214,140,0.14)' : 'rgba(240,150,90,0.14)',
                border: `1px solid ${overlayState.status === 'live' ? 'rgba(61,214,140,0.4)' : 'rgba(240,150,90,0.4)'}`,
                color: overlayState.status === 'live' ? '#3dd68c' : '#f0965a',
              }}
            >
              ● {overlayState.status === 'live' ? 'Overlay ativo' : overlayState.status === 'starting' ? 'Iniciando…' : 'Overlay parado'}
            </span>
            <button
              className={overlayBusy ? 'tl-btn-ghost' : 'tl-btn'}
              onClick={() => overlayAct(() => (overlayBusy ? window.overlayAPI.stop() : window.overlayAPI.start()))}
              style={{ fontSize: '0.76rem', padding: '0.32rem 0.75rem' }}
            >
              {overlayBusy ? '■ Parar overlay' : '▶ Iniciar overlay'}
            </button>
            <label style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: '0.74rem', color: 'var(--text-soft)', cursor: 'pointer' }}>
              <input type="checkbox" checked={autoRefresh} onChange={(e) => setAutoRefresh(e.target.checked)} />
              Auto (2s)
            </label>
            <button className="tl-btn-ghost" onClick={() => void refresh()} style={{ fontSize: '0.74rem', padding: '0.3rem 0.65rem' }}>
              Atualizar
            </button>
          </div>
        </div>
      </div>

      <div style={{ flex: 1, overflowY: 'auto', padding: '0 1.75rem 2rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        {/* Barra de resumo e filtros */}
        <div className="tl-panel" style={{ padding: '0.75rem 1rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {([
              { id: 'all',      label: `Todas (${snapshot?.counts.total ?? 0})` },
              { id: 'players',  label: `Personagens (${snapshot?.counts.players ?? 0})` },
              { id: 'monsters', label: `Monstros / Chefes (${snapshot?.counts.monsters ?? 0})` },
            ] as const).map((tab) => (
              <button
                key={tab.id}
                onClick={() => setFilterKind(tab.id)}
                className="tl-btn-ghost"
                style={{
                  fontSize: '0.76rem',
                  padding: '0.3rem 0.7rem',
                  borderColor: filterKind === tab.id ? '#d4af37' : undefined,
                  color: filterKind === tab.id ? '#f0cc55' : undefined,
                  background: filterKind === tab.id ? 'rgba(212,175,55,0.14)' : undefined,
                }}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <input
            type="text"
            className="tl-input"
            placeholder="Filtrar por nome ou entityId…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            style={{ minWidth: 220, fontSize: '0.78rem' }}
          />
        </div>

        {/* Layout 2 colunas: Lista de entidades × Detalhes da entidade selecionada */}
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(280px, 0.9fr) 1.4fr', gap: '1rem', alignItems: 'start' }}>
          {/* Lista */}
          <div className="tl-panel" style={{ maxHeight: 580, overflowY: 'auto', padding: '0.75rem' }}>
            <div className="tl-eyebrow" style={{ marginBottom: 8 }}>Entidades observadas na sessão</div>
            {filtered.length === 0 ? (
              <div style={{ padding: '2rem 1rem', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.82rem' }}>
                {overlayBusy
                  ? 'Nenhuma entidade correspondente observada ainda. Entre em combate, troque de área ou relogue com o personagem.'
                  : 'Inicie o overlay para capturar personagens e monstros em tempo real.'}
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {filtered.map((ent) => {
                  const meta = KIND_LABELS[ent.kind]
                  const isSel = selectedEntity?.entityId === ent.entityId
                  return (
                    <button
                      key={ent.entityId}
                      onClick={() => setSelectedId(ent.entityId)}
                      style={{
                        textAlign: 'left',
                        cursor: 'pointer',
                        padding: '0.6rem 0.75rem',
                        borderRadius: 8,
                        border: `1px solid ${isSel ? meta.color : 'var(--border)'}`,
                        background: isSel ? `${meta.color}14` : 'var(--bg-card)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 4,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                        <span style={{ fontWeight: 700, fontSize: '0.84rem', color: meta.color }}>
                          {meta.icon} {ent.name || `Entidade #${ent.entityId}`}
                        </span>
                        <span className="font-mono" style={{ fontSize: '0.66rem', color: 'var(--text-muted)' }}>
                          #{ent.entityId}
                        </span>
                      </div>
                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', fontSize: '0.7rem', color: 'var(--text-soft)' }}>
                        <span>{meta.label}</span>
                        {ent.activeBuffs.length > 0 && <span>· {ent.activeBuffs.length} buff(s)</span>}
                        {ent.combat.damageDealt > 0 && <span>· Dano {fmt(ent.combat.damageDealt)}</span>}
                        {ent.combat.damageTaken > 0 && <span>· Recebido {fmt(ent.combat.damageTaken)}</span>}
                        {ent.hasFullStats && <span style={{ color: '#3dd68c' }}>· {ent.statsCount} status</span>}
                      </div>
                    </button>
                  )
                })}
              </div>
            )}
          </div>

          {/* Detalhes */}
          <div className="tl-panel" style={{ minHeight: 360 }}>
            {!selectedEntity ? (
              <div style={{ padding: '3rem 1rem', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.84rem' }}>
                Selecione um personagem ou monstro à esquerda para ver seus dados completos.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                {/* Header da entidade */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, flexWrap: 'wrap' }}>
                  <div>
                    <div className="tl-eyebrow" style={{ color: KIND_LABELS[selectedEntity.kind].color }}>
                      {KIND_LABELS[selectedEntity.kind].icon} {KIND_LABELS[selectedEntity.kind].label}
                      {selectedEntity.npcRank ? ` · ${selectedEntity.npcRank}` : ''}
                      {selectedEntity.npcLevel ? ` · Nv. ${selectedEntity.npcLevel}` : ''}
                    </div>
                    <div style={{ fontFamily: 'Noto Serif, serif', fontSize: '1.2rem', fontWeight: 700, color: '#e2e4ec', marginTop: 2 }}>
                      {selectedEntity.name || `Entidade #${selectedEntity.entityId}`}
                    </div>
                    <div className="font-mono" style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: 2 }}>
                      Entity ID: {selectedEntity.entityId}
                      {selectedEntity.npcId ? ` · NPC ID: ${selectedEntity.npcId}` : ''}
                      {' · '}Estado: {selectedEntity.isAlive ? 'Vivo' : 'Abatido'}
                    </div>
                  </div>
                  {selectedEntity.isLocal && onOpenBuildImport && (
                    <button className="tl-btn" onClick={onOpenBuildImport} style={{ fontSize: '0.76rem' }}>
                      Importar ficha para Builds →
                    </button>
                  )}
                </div>

                {/* KPIs de Combate */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(135px, 1fr))', gap: '0.6rem' }}>
                  <div className="tl-stat-card" style={{ padding: '0.55rem 0.7rem' }}>
                    <div className="tl-eyebrow">Dano Causado</div>
                    <div className="font-mono" style={{ fontSize: '0.95rem', fontWeight: 700, color: '#f0cc55' }}>
                      {fmt(selectedEntity.combat.damageDealt)}
                    </div>
                    <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>
                      Crit {fmtP(selectedEntity.combat.critRateDealtPct)} · Heavy {fmtP(selectedEntity.combat.heavyRateDealtPct)}
                    </div>
                  </div>
                  <div className="tl-stat-card" style={{ padding: '0.55rem 0.7rem' }}>
                    <div className="tl-eyebrow">Dano Recebido</div>
                    <div className="font-mono" style={{ fontSize: '0.95rem', fontWeight: 700, color: '#f25f5c' }}>
                      {fmt(selectedEntity.combat.damageTaken)}
                    </div>
                    <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>
                      Crit {fmtP(selectedEntity.combat.critRateTakenPct)} · Heavy {fmtP(selectedEntity.combat.heavyRateTakenPct)}
                    </div>
                  </div>
                  <div className="tl-stat-card" style={{ padding: '0.55rem 0.7rem' }}>
                    <div className="tl-eyebrow">Cura Feita / Rec.</div>
                    <div className="font-mono" style={{ fontSize: '0.88rem', fontWeight: 700, color: '#3dd68c' }}>
                      {fmt(selectedEntity.combat.healingDone)} / {fmt(selectedEntity.combat.healingReceived)}
                    </div>
                    <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>
                      {selectedEntity.combat.hitsDealt} golpes dados · {selectedEntity.combat.hitsTaken} sofridos
                    </div>
                  </div>
                </div>

                {/* Equipamentos observados nos pacotes (0x12346f79 / 0x12346f6d) */}
                {selectedEntity.equippedItemUids.length > 0 && (
                  <div>
                    <div className="tl-eyebrow" style={{ marginBottom: 6 }}>
                      Equipamentos Equipados ({selectedEntity.equippedItemUids.length})
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(195px, 1fr))', gap: 6 }}>
                      {selectedEntity.equippedItemUids.map((uid) => {
                        const item = EQUIPMENT_BY_UID.get(uid)
                        const icon = equipmentIconUrl(item)
                        const border = gradeBorderColor(item?.grade)
                        return (
                          <div
                            key={uid}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: 8,
                              padding: '0.35rem 0.5rem',
                              borderRadius: 6,
                              background: 'var(--bg-card)',
                              border: `1px solid ${item ? `${border}66` : 'var(--border)'}`,
                            }}
                          >
                            <div
                              style={{
                                width: 32,
                                height: 32,
                                borderRadius: '50%',
                                border: `2px solid ${border}`,
                                overflow: 'hidden',
                                flexShrink: 0,
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                background: '#0e1017',
                              }}
                            >
                              {icon ? (
                                <img src={icon} alt={item?.namePt ?? ''} width={28} height={28} style={{ objectFit: 'contain' }} />
                              ) : (
                                <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>?</span>
                              )}
                            </div>
                            <div style={{ minWidth: 0 }}>
                              <div style={{ fontSize: '0.72rem', fontWeight: 600, color: '#e2e4ec', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {item?.namePt ?? `Item #${uid}`}
                              </div>
                              {item && (
                                <div style={{ fontSize: '0.64rem', color: border }}>
                                  {item.grade} +{item.enchantMax}
                                </div>
                              )}
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )}

                {/* Buffs / Debuffs ativos */}
                <div>
                  <div className="tl-eyebrow" style={{ marginBottom: 6 }}>
                    Buffs & Debuffs Ativos ({selectedEntity.activeBuffs.length})
                  </div>
                  {selectedEntity.activeBuffs.length === 0 ? (
                    <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                      Nenhum efeito ativo observado nesta entidade.
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {selectedEntity.activeBuffs.map((b) => (
                        <span
                          key={b.effectId}
                          className="tl-tag"
                          style={{
                            fontSize: '0.72rem',
                            background: 'rgba(124, 92, 252, 0.14)',
                            border: '1px solid rgba(124, 92, 252, 0.35)',
                            color: '#e2e4ec',
                          }}
                          title={`Effect ID: ${b.effectId} · Origem: #${b.sourceId}`}
                        >
                          {b.name}
                          {b.stacks && b.stacks > 1 ? ` ×${b.stacks}` : ''}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {/* Top Skills observadas */}
                {selectedEntity.combat.topSkills.length > 0 && (
                  <div>
                    <div className="tl-eyebrow" style={{ marginBottom: 6 }}>Principais Habilidades Usadas</div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      {selectedEntity.combat.topSkills.map((sk) => (
                        <div
                          key={sk.skillId}
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            fontSize: '0.76rem',
                            padding: '0.25rem 0',
                            borderBottom: '1px solid var(--border)',
                          }}
                        >
                          <span style={{ color: 'var(--text)' }}>
                            {overlaySkillNames[String(sk.skillId)] ?? `Skill ${sk.skillId}`}
                          </span>
                          <span className="font-mono" style={{ color: '#f0cc55' }}>
                            {fmt(sk.damage)} ({sk.hits}x)
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Atributos da ficha local */}
                {selectedEntity.isLocal && snapshot?.localStats && (
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                      <div className="tl-eyebrow">
                        Atributos da Ficha Local ({Object.keys(snapshot.localStats.values).length})
                      </div>
                      <input
                        type="text"
                        className="tl-input"
                        placeholder="Filtrar atributo…"
                        value={statFilter}
                        onChange={(e) => setStatFilter(e.target.value)}
                        style={{ width: 180, fontSize: '0.72rem', padding: '0.2rem 0.5rem' }}
                      />
                    </div>
                    <div style={{ maxHeight: 240, overflowY: 'auto' }}>
                      <table style={{ width: '100%', fontSize: '0.75rem', borderCollapse: 'collapse' }}>
                        <tbody>
                          {localStatRows.map((r) => (
                            <tr key={r.id} style={{ borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
                              <td style={{ padding: '3px 0', color: 'var(--text-soft)' }}>{r.name}</td>
                              <td className="font-mono" style={{ padding: '3px 0', textAlign: 'right', color: '#e2e4ec', fontWeight: 600 }}>
                                {r.display}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

import React, { useMemo, useState } from 'react'
import type { Build, CharacterCombatProfile, CharacterProfile } from '../engine/types'
import { EQUIPMENT_BY_UID, GEAR_SLOT_DEFS, gradeBorderColor } from '../engine/equipmentCatalog'
import { EquipmentIcon } from './EquipmentPicker'
import { WithEquipmentTooltip } from './EquipmentTooltip'

interface Props {
  character: CharacterProfile
  characterBuilds: Build[]
  onSaveProfile: (profile: CharacterCombatProfile) => Promise<void>
  onDeleteProfile: (profileId: string) => Promise<void>
  onApplyProfile: (profile: CharacterCombatProfile) => Promise<void>
  onOpenBisOptimizer?: (profile: CharacterCombatProfile, linkedBuild: Build | null) => void
  onFlash: (msg: string) => void
}

export function CharacterCombatProfilesPanel({
  character,
  characterBuilds,
  onSaveProfile,
  onDeleteProfile,
  onApplyProfile,
  onOpenBisOptimizer,
  onFlash,
}: Props): React.ReactElement {
  const profiles = character.combatProfiles ?? []
  const masteryPresets = character.masteryPresets ?? []
  const artifactPresets = character.artifactPresets ?? []
  const runePresets = character.runePresets ?? []
  const skillCoreSets = character.skillCoreSets ?? []

  const [selectedId, setSelectedId] = useState<string | null>(
    character.activeCombatProfileId ?? profiles[0]?.id ?? null,
  )
  const [newName, setNewName] = useState('')
  const [showNew, setShowNew] = useState(false)

  const selected = useMemo(
    () => profiles.find((p) => p.id === selectedId) ?? profiles[0] ?? null,
    [profiles, selectedId],
  )

  const linkedBuild = useMemo(
    () => (selected?.buildId ? characterBuilds.find((b) => b.id === selected.buildId) ?? null : null),
    [selected, characterBuilds],
  )

  const linkedMastery = useMemo(
    () => (selected?.masteryPresetId ? masteryPresets.find((m) => m.id === selected.masteryPresetId) ?? null : null),
    [selected, masteryPresets],
  )

  const linkedArtifact = useMemo(
    () => (selected?.artifactPresetId ? artifactPresets.find((a) => a.id === selected.artifactPresetId) ?? null : null),
    [selected, artifactPresets],
  )

  const linkedRune = useMemo(
    () => (selected?.runePresetId ? runePresets.find((r) => r.id === selected.runePresetId) ?? null : null),
    [selected, runePresets],
  )

  async function handlePatch(patch: Partial<CharacterCombatProfile>) {
    if (!selected) return
    await onSaveProfile({
      ...selected,
      ...patch,
      updatedAt: new Date().toISOString(),
    })
  }

  async function handleCreate() {
    const nm = newName.trim()
    if (!nm) return
    const created: CharacterCombatProfile = {
      id: `cp_custom_${Date.now()}`,
      name: nm,
      buildId: characterBuilds[0]?.id,
      artifactPresetId: character.activeArtifactPresetId ?? artifactPresets[0]?.id,
      runePresetId: character.activeRunePresetId ?? runePresets[0]?.id,
      masteryPresetId: character.activeMasteryPresetId ?? masteryPresets[0]?.id,
      skillCoreSetId: skillCoreSets[0]?.id,
      updatedAt: new Date().toISOString(),
    }
    await onSaveProfile(created)
    setSelectedId(created.id)
    setNewName('')
    setShowNew(false)
    onFlash(`✅ Perfil de Combate "${nm}" criado!`)
  }

  return (
    <div style={{ display: 'grid', gridTemplateColumns: '260px 1fr', gap: '1rem', alignItems: 'start' }}>
      {/* Coluna Esquerda: Lista de Perfis de Combate (igual ao jogo) */}
      <div className="tl-panel" style={{ padding: '0.85rem', display: 'flex', flexDirection: 'column', gap: 8, borderColor: 'rgba(192,132,252,0.35)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
          <span className="tl-eyebrow" style={{ color: '#d8b4fe', margin: 0 }}>
            ⚙️ Perfis de Combate ({profiles.length})
          </span>
          <button
            className="tl-btn-ghost"
            onClick={() => setShowNew((v) => !v)}
            style={{ fontSize: '0.68rem', padding: '0.18rem 0.5rem' }}
          >
            + Novo
          </button>
        </div>

        {showNew && (
          <div style={{ display: 'flex', gap: 6 }}>
            <input
              className="tl-input"
              placeholder="Ex.: claw_boss"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') void handleCreate() }}
              style={{ flex: 1, fontSize: '0.74rem', padding: '0.26rem 0.5rem' }}
            />
            <button className="tl-btn" onClick={() => void handleCreate()} style={{ fontSize: '0.72rem', padding: '0.26rem 0.6rem' }}>
              Criar
            </button>
          </div>
        )}

        {profiles.length === 0 ? (
          <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', padding: '0.9rem 0.3rem', lineHeight: 1.45 }}>
            Nenhum perfil de combate ainda. Clique em <strong>🚀 Sincronizar Conta (Login)</strong> acima para importar automaticamente os conjuntos do jogo.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
            {profiles.map((p) => {
              const isSel = selected?.id === p.id
              const isActive = character.activeCombatProfileId === p.id
              const b = p.buildId ? characterBuilds.find((x) => x.id === p.buildId) : null
              const slotCount = b?.equippedSlots ? Object.keys(b.equippedSlots).length : 0
              return (
                <button
                  key={p.id}
                  onClick={() => setSelectedId(p.id)}
                  style={{
                    textAlign: 'left',
                    padding: '0.55rem 0.7rem',
                    borderRadius: 7,
                    cursor: 'pointer',
                    background: isSel ? 'rgba(192,132,252,0.16)' : 'rgba(255,255,255,0.025)',
                    border: `1px solid ${isSel ? '#c084fc' : 'rgba(255,255,255,0.08)'}`,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 2,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                    <span style={{ fontSize: '0.8rem', fontWeight: 700, color: isSel ? '#f3e8ff' : '#e2e4ec', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {p.name}
                    </span>
                    {isActive && (
                      <span style={{ fontSize: '0.58rem', fontWeight: 800, padding: '1px 5px', borderRadius: 4, background: 'rgba(61,214,140,0.18)', color: '#3dd68c' }}>
                        ATIVO
                      </span>
                    )}
                  </div>
                  <div style={{ fontSize: '0.66rem', color: 'var(--text-muted)' }}>
                    {slotCount > 0 ? `${slotCount}/15 peças` : 'Sem peças'}
                    {p.masteryPresetId ? ' · Maestria ✓' : ''}
                    {p.runePresetId ? ' · Runas ✓' : ''}
                  </div>
                </button>
              )
            })}
          </div>
        )}
      </div>

      {/* Coluna Direita: Árvore do Perfil (espelho das Configurações de Combate do jogo) */}
      {selected ? (
        <div className="tl-panel" style={{ padding: '1rem 1.15rem', display: 'flex', flexDirection: 'column', gap: 14, borderColor: 'rgba(212,175,55,0.35)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 1, minWidth: 220 }}>
              <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 700 }}>
                Nome Predefinido:
              </span>
              <input
                className="tl-input"
                value={selected.name}
                onChange={(e) => void handlePatch({ name: e.target.value })}
                style={{ fontSize: '0.86rem', fontWeight: 700, color: '#f0cc55', maxWidth: 260, padding: '0.3rem 0.6rem' }}
              />
            </div>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                className="tl-btn"
                onClick={async () => {
                  await onApplyProfile(selected)
                  onFlash(`✅ Perfil "${selected.name}" aplicado! Build, Maestria, Artefatos e Runas ativados.`)
                }}
                style={{ background: 'linear-gradient(135deg, #d4af37, #f0cc55)', color: '#11131a', fontWeight: 800, fontSize: '0.78rem', padding: '0.42rem 0.95rem' }}
              >
                ✅ Aplicar Perfil
              </button>
              {onOpenBisOptimizer && (
                <button
                  className="tl-btn-ghost"
                  onClick={async () => {
                    await onApplyProfile(selected)
                    onOpenBisOptimizer(selected, linkedBuild)
                  }}
                  title="Aplica este perfil (Build + Maestrias + Artefatos + Runas) e já abre o Otimizador BiS com as armas e núcleos dele"
                  style={{ fontSize: '0.75rem' }}
                >
                  🎯 Abrir no BiS
                </button>
              )}
              <button
                className="tl-btn-ghost"
                onClick={async () => {
                  await onDeleteProfile(selected.id)
                  onFlash(`Perfil "${selected.name}" removido.`)
                }}
                style={{ fontSize: '0.72rem', color: '#fca5a5', borderColor: 'rgba(248,113,113,0.35)' }}
              >
                Excluir
              </button>
            </div>
          </div>

          {/* Os 4 seletores agrupados exatamente como no jogo */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
            {/* 1. Conjunto de Equipamento + Artefatos + Atributos + Runas (agrupamento único do jogo) */}
            <div style={{ display: 'grid', gridTemplateColumns: '230px 1fr', gap: 10, alignItems: 'center', padding: '0.55rem 0.75rem', borderRadius: 8, background: 'rgba(255,255,255,0.025)', border: '1px solid rgba(255,255,255,0.08)' }}>
              <div style={{ fontSize: '0.76rem', fontWeight: 700, color: '#f0cc55' }}>
                🛡️ Conjunto de Equipamento & Atributos
              </div>
              <select
                className="tl-input"
                value={selected.buildId ?? ''}
                onChange={(e) => {
                  const nextBuildId = e.target.value || undefined
                  // Se for conjunto sincronizado (build_net_<charId>_<idx>), acopla automaticamente o mesmo conjunto de Artefatos e Runas!
                  const m = nextBuildId?.match(/^build_net_.+_(\d+)$/)
                  const idx = m?.[1]
                  const pairedArt = idx && artifactPresets.some((a) => a.id === `art_net_${idx}`) ? `art_net_${idx}` : selected.artifactPresetId
                  const pairedRune = idx && runePresets.some((r) => r.id === `rune_net_${idx}`) ? `rune_net_${idx}` : selected.runePresetId
                  void handlePatch({ buildId: nextBuildId, artifactPresetId: pairedArt, runePresetId: pairedRune })
                }}
                style={{ width: '100%', fontSize: '0.78rem', padding: '0.32rem 0.55rem' }}
              >
                <option value="">— Nenhum conjunto selecionado —</option>
                {characterBuilds.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({Object.keys(b.equippedSlots ?? {}).length}/15 peças)
                  </option>
                ))}
              </select>
            </div>

            {/* 2. Conjunto de Artefatos (acoplado ao mesmo agrupamento no jogo, editável) */}
            <div style={{ display: 'grid', gridTemplateColumns: '230px 1fr', gap: 10, alignItems: 'center', padding: '0.55rem 0.75rem', borderRadius: 8, background: 'rgba(255,255,255,0.025)', border: '1px solid rgba(255,255,255,0.08)' }}>
              <div style={{ fontSize: '0.76rem', fontWeight: 700, color: '#d8b4fe' }}>
                🔮 Conjunto de Artefatos (Camada 2)
              </div>
              <select
                className="tl-input"
                value={selected.artifactPresetId ?? ''}
                onChange={(e) => void handlePatch({ artifactPresetId: e.target.value || undefined })}
                style={{ width: '100%', fontSize: '0.78rem', padding: '0.32rem 0.55rem' }}
              >
                <option value="">— Nenhum preset de artefatos —</option>
                {artifactPresets.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}{a.setName ? ` · ${a.setName}` : ''}
                  </option>
                ))}
              </select>
            </div>

            {/* 3. Conjunto de Runas & Sinergias */}
            <div style={{ display: 'grid', gridTemplateColumns: '230px 1fr', gap: 10, alignItems: 'center', padding: '0.55rem 0.75rem', borderRadius: 8, background: 'rgba(255,255,255,0.025)', border: '1px solid rgba(255,255,255,0.08)' }}>
              <div style={{ fontSize: '0.76rem', fontWeight: 700, color: '#7dd3fc' }}>
                💎 Conjunto de Runas (Camada 3)
              </div>
              <select
                className="tl-input"
                value={selected.runePresetId ?? ''}
                onChange={(e) => void handlePatch({ runePresetId: e.target.value || undefined })}
                style={{ width: '100%', fontSize: '0.78rem', padding: '0.32rem 0.55rem' }}
              >
                <option value="">— Nenhum preset de runas —</option>
                {runePresets.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </div>

            {/* 4. Conjunto de Núcleos de Habilidade */}
            <div style={{ display: 'grid', gridTemplateColumns: '230px 1fr', gap: 10, alignItems: 'center', padding: '0.55rem 0.75rem', borderRadius: 8, background: 'rgba(255,255,255,0.025)', border: '1px solid rgba(255,255,255,0.08)' }}>
              <div style={{ fontSize: '0.76rem', fontWeight: 700, color: '#fbbf24' }}>
                💠 Conjunto de Núcleos de Habilidade
              </div>
              <select
                className="tl-input"
                value={selected.skillCoreSetId ?? ''}
                onChange={(e) => void handlePatch({ skillCoreSetId: e.target.value ? Number(e.target.value) : undefined })}
                style={{ width: '100%', fontSize: '0.78rem', padding: '0.32rem 0.55rem' }}
              >
                <option value="">— Selecionar conjunto de núcleos ({skillCoreSets.length} no jogo) —</option>
                {skillCoreSets.map((sc) => (
                  <option key={sc.id} value={sc.id}>
                    {sc.name}
                  </option>
                ))}
              </select>
            </div>

            {/* 5. Conjunto de Maestria de Armas */}
            <div style={{ display: 'grid', gridTemplateColumns: '230px 1fr', gap: 10, alignItems: 'center', padding: '0.55rem 0.75rem', borderRadius: 8, background: 'rgba(255,255,255,0.025)', border: '1px solid rgba(255,255,255,0.08)' }}>
              <div style={{ fontSize: '0.76rem', fontWeight: 700, color: '#93c5fd' }}>
                ⚔️ Conjunto de Maestria de Armas
              </div>
              <select
                className="tl-input"
                value={selected.masteryPresetId ?? ''}
                onChange={(e) => void handlePatch({ masteryPresetId: e.target.value || undefined })}
                style={{ width: '100%', fontSize: '0.78rem', padding: '0.32rem 0.55rem' }}
              >
                <option value="">— Nenhum preset de maestria —</option>
                {masteryPresets.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.weapons.map((w) => w.weaponName).join(' + ')})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Prévia visual das 14 peças do conjunto selecionado */}
          {linkedBuild?.equippedSlots && Object.keys(linkedBuild.equippedSlots).length > 0 && (
            <div style={{ paddingTop: 6, borderTop: '1px solid rgba(255,255,255,0.07)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, flexWrap: 'wrap', gap: 6 }}>
                <span className="tl-eyebrow" style={{ color: '#e2e4ec', margin: 0 }}>
                  Equipamento do Perfil · {linkedBuild.weaponCombo}
                </span>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', fontSize: '0.68rem', color: 'var(--text-muted)' }}>
                  {linkedMastery && <span style={{ color: '#93c5fd' }}>⚔️ {linkedMastery.name}</span>}
                  {linkedArtifact && <span style={{ color: '#d8b4fe' }}>🔮 {linkedArtifact.setName || linkedArtifact.name}</span>}
                  {linkedRune && <span style={{ color: '#7dd3fc' }}>💎 {linkedRune.name}</span>}
                </div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(185px, 1fr))', gap: 6 }}>
                {GEAR_SLOT_DEFS.map((def) => {
                  const uid = linkedBuild.equippedSlots?.[def.key]
                  const item = uid ? EQUIPMENT_BY_UID.get(uid) ?? null : null
                  if (!item) return null
                  return (
                    <WithEquipmentTooltip key={def.key} item={item} extraStats={linkedBuild.slotExtraStats?.[def.key]}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '0.32rem 0.45rem', borderRadius: 7, background: 'rgba(15,17,23,0.9)', border: `1px solid ${gradeBorderColor(item.grade)}55` }}>
                        <EquipmentIcon item={item} size={28} />
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ fontSize: '0.58rem', color: 'var(--text-muted)', textTransform: 'uppercase' }}>{def.label}</div>
                          <div style={{ fontSize: '0.7rem', fontWeight: 600, color: '#e2e4ec', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {item.namePt}
                          </div>
                        </div>
                      </div>
                    </WithEquipmentTooltip>
                  )
                })}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="tl-panel" style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.82rem' }}>
          Selecione ou crie um Perfil de Combate à esquerda, ou clique em <strong>🚀 Sincronizar Conta (Login)</strong> para importar todos os conjuntos do jogo automaticamente.
        </div>
      )}
    </div>
  )
}

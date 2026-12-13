import React, { useEffect, useMemo, useRef, useState } from 'react'
import { aggregateArtifactLayer, readArtifactPrint } from '../engine/artifactOcr'
import type { CharacterArtifactPreset, CharacterProfile } from '../engine/types'

interface Props {
  character: CharacterProfile
  onSavePreset: (preset: CharacterArtifactPreset) => Promise<void>
  onDeletePreset: (presetId: string) => Promise<void>
  onSelectActivePreset: (presetId: string | undefined) => Promise<void>
  onFlash: (msg: string) => void
}

function createEmptyArtifactPreset(name = 'Novo Preset de Artefatos'): CharacterArtifactPreset {
  const agg = aggregateArtifactLayer({}, {})
  return {
    id: `art_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name,
    artifactStats: {},
    setBonuses: {},
    stoneSkills: [],
    attrs: agg.attrs,
    offensive: agg.offensive,
    defensive: agg.defensive,
    updatedAt: new Date().toISOString(),
  }
}

export function CharacterArtifactLayerPanel({
  character,
  onSavePreset,
  onDeletePreset,
  onSelectActivePreset,
  onFlash,
}: Props): React.ReactElement {
  const presets = character.artifactPresets ?? []
  const activeId = character.activeArtifactPresetId ?? presets[0]?.id

  const [draft, setDraft] = useState<CharacterArtifactPreset>(() => {
    const found = presets.find((p) => p.id === activeId)
    return found ? structuredClone(found) : createEmptyArtifactPreset(`${character.name} · Artefatos`)
  })
  const [dirty, setDirty] = useState(false)
  const [ocrBusy, setOcrBusy] = useState(false)
  const [ocrStatus, setOcrStatus] = useState('')
  const [newStatName, setNewStatName] = useState('')
  const [newStatVal, setNewStatVal] = useState('')
  const [newSetName, setNewSetName] = useState('')
  const [newSetVal, setNewSetVal] = useState('')
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    const found = (character.artifactPresets ?? []).find(
      (p) => p.id === (character.activeArtifactPresetId ?? character.artifactPresets?.[0]?.id),
    )
    if (found) {
      setDraft(structuredClone(found))
      setDirty(false)
    }
  }, [character.id, character.activeArtifactPresetId])

  const aggregated = useMemo(
    () => aggregateArtifactLayer(draft.artifactStats, draft.setBonuses),
    [draft.artifactStats, draft.setBonuses],
  )

  async function processBlobs(blobs: Array<{ blob: Blob; label: string }>) {
    if (blobs.length === 0) return
    setOcrBusy(true)
    try {
      let nextStats = { ...draft.artifactStats }
      let nextSetBonuses = { ...draft.setBonuses }
      let nextSetTitle = draft.setName
      let nextName = draft.name

      for (let i = 0; i < blobs.length; i++) {
        const { blob, label } = blobs[i]
        setOcrStatus(`Lendo print ${i + 1}/${blobs.length} (${label})...`)
        const parsed = await readArtifactPrint(blob, (lbl, pct) => {
          setOcrStatus(`${lbl} (${pct}%)`)
        })
        nextStats = { ...nextStats, ...parsed.artifactStats }
        if (Object.keys(parsed.setBonuses).length > 0) {
          nextSetBonuses = parsed.setBonuses
        }
        if (parsed.setName) nextSetTitle = parsed.setName
        if (parsed.presetName && Object.keys(draft.artifactStats).length === 0) {
          nextName = `${character.name} · ${parsed.presetName}`
        }
      }

      const agg = aggregateArtifactLayer(nextStats, nextSetBonuses)
      setDraft((prev) => ({
        ...prev,
        name: nextName,
        setName: nextSetTitle,
        artifactStats: nextStats,
        setBonuses: nextSetBonuses,
        attrs: agg.attrs,
        offensive: agg.offensive,
        defensive: agg.defensive,
      }))
      setDirty(true)
      onFlash(
        `✅ Print de Artefatos lido: ${Object.keys(nextStats).length} status dos 6 artefatos + ${Object.keys(nextSetBonuses).length} bônus de conjunto${nextSetTitle ? ` (${nextSetTitle})` : ''}! Revise e clique em Salvar.`,
      )
    } catch (err) {
      onFlash(`Erro ao ler print de Artefatos: ${err instanceof Error ? err.message : String(err)}`)
    } finally {
      setOcrBusy(false)
      setOcrStatus('')
    }
  }

  useEffect(() => {
    function onPaste(e: ClipboardEvent) {
      const items = e.clipboardData?.items
      if (!items) return
      const imgs: Array<{ blob: Blob; label: string }> = []
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const f = item.getAsFile()
          if (f) imgs.push({ blob: f, label: f.name || 'clipboard.png' })
        }
      }
      if (imgs.length > 0) {
        e.preventDefault()
        void processBlobs(imgs)
      }
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  })

  async function handleSave() {
    const agg = aggregateArtifactLayer(draft.artifactStats, draft.setBonuses)
    const toSave: CharacterArtifactPreset = {
      ...draft,
      attrs: agg.attrs,
      offensive: agg.offensive,
      defensive: agg.defensive,
      updatedAt: new Date().toISOString(),
    }
    await onSavePreset(toSave)
    setDraft(toSave)
    setDirty(false)
    onFlash(`✅ Preset de Artefatos "${toSave.name}" salvo na Camada 2!`)
  }

  const summaryChips = useMemo(() => {
    const rows: Array<{ label: string; value: string; color: string }> = []
    const o = aggregated.offensive
    if (o.minWeaponDmg || o.maxWeaponDmg) rows.push({ label: 'Dano Arma', value: `+${o.minWeaponDmg} / +${o.maxWeaponDmg}`, color: '#e2e4ec' })
    if (o.critHitChance) rows.push({ label: 'Crítico', value: `+${o.critHitChance}`, color: '#f0cc55' })
    if (o.critDmgPct) rows.push({ label: 'Dano Crítico', value: `+${o.critDmgPct}%`, color: '#f59e0b' })
    if (o.heavyAttackChance) rows.push({ label: 'Ataque Pesado', value: `+${o.heavyAttackChance}`, color: '#c084fc' })
    if (o.heavyAttackDmgComp) rows.push({ label: 'Dano Pesado', value: `+${o.heavyAttackDmgComp}%`, color: '#a78bfa' })
    if (o.skillDmgBoost) rows.push({ label: 'Amplif. Skill', value: `+${o.skillDmgBoost}`, color: '#38bdf8' })
    if (o.bonusDmg) rows.push({ label: 'Bônus de Dano', value: `+${o.bonusDmg}`, color: '#fb923c' })
    if (o.attackSpeedPct) rows.push({ label: 'Vel. Ataque', value: `+${o.attackSpeedPct}%`, color: '#38bdf8' })
    if (o.cdrPct) rows.push({ label: 'CDR', value: `+${o.cdrPct}%`, color: '#34d399' })
    const d = aggregated.defensive
    if (d.maxHealth) rows.push({ label: 'Vida Máx.', value: `+${d.maxHealth}`, color: '#f87171' })
    if (d.meleeEndurance || d.rangedEndurance || d.magicEndurance) {
      rows.push({ label: 'Tolerância (M/D/Mg)', value: `${d.meleeEndurance}/${d.rangedEndurance}/${d.magicEndurance}`, color: '#a78bfa' })
    }
    return rows
  }, [aggregated])

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
      {/* Barra de Presets */}
      <div className="tl-panel" style={{ borderColor: 'rgba(192,132,252,0.4)', padding: '0.8rem 1rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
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
            style={{ fontSize: '0.78rem', padding: '0.3rem 0.55rem', fontWeight: 700, minWidth: 230 }}
          >
            {presets.length === 0 && <option value="">Nenhum preset de Artefato salvo</option>}
            {presets.map((p) => (
              <option key={p.id} value={p.id}>
                🔮 {p.name}{p.setName ? ` · ${p.setName}` : ''}
              </option>
            ))}
          </select>

          <input
            className="tl-input"
            value={draft.name}
            onChange={(e) => { setDraft((p) => ({ ...p, name: e.target.value })); setDirty(true) }}
            placeholder="Nome do preset (ex.: Arauto do Caos 6/6)"
            style={{ fontSize: '0.78rem', width: 250 }}
          />

          <button
            className="tl-btn-ghost"
            onClick={() => { setDraft(createEmptyArtifactPreset(`${character.name} · Artefato #${presets.length + 1}`)); setDirty(true) }}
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

        <button
          className="tl-btn"
          onClick={() => void handleSave()}
          disabled={!dirty && presets.some((p) => p.id === draft.id)}
          style={{ fontSize: '0.78rem', padding: '0.4rem 1rem' }}
        >
          💾 Salvar Preset de Artefatos
        </button>
      </div>

      {/* Leitor de Print Setorizado */}
      <div
        className="tl-panel"
        style={{
          borderColor: ocrBusy ? '#f0cc55' : 'rgba(192,132,252,0.45)',
          background: 'rgba(192,132,252,0.06)',
          padding: '0.9rem 1.05rem',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 12,
          flexWrap: 'wrap',
        }}
      >
        <div style={{ flex: 1, minWidth: 260 }}>
          <div className="tl-eyebrow" style={{ color: '#d8b4fe', marginBottom: 4 }}>
            📷 Leitor de Print Setorizado — Artefatos (Camada 2)
          </div>
          <div style={{ fontSize: '0.73rem', color: 'var(--text-soft)', lineHeight: 1.45 }}>
            <strong>Cole o print da tela de Artefato com Ctrl+V</strong> ou selecione o arquivo. O leitor recorta e lê automaticamente o <strong>Setor A (Resumo dos 6 Artefatos)</strong> + <strong>Setor B (Bônus de Conjunto 2/4/6)</strong> e soma tudo na Camada 2.
          </div>
          {ocrStatus && (
            <div className="font-mono" style={{ fontSize: '0.73rem', color: '#f0cc55', marginTop: 6, fontWeight: 700 }}>
              ⏳ {ocrStatus}
            </div>
          )}
        </div>

        <div>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            multiple
            style={{ display: 'none' }}
            onChange={(e) => {
              const files = Array.from(e.target.files ?? [])
              e.target.value = ''
              void processBlobs(files.map((f) => ({ blob: f, label: f.name })))
            }}
          />
          <button
            className="tl-btn"
            disabled={ocrBusy}
            onClick={() => fileInputRef.current?.click()}
            style={{ fontSize: '0.78rem', padding: '0.45rem 1rem', background: 'linear-gradient(135deg, #a855f7, #c084fc)', color: '#0b1020', fontWeight: 800 }}
          >
            {ocrBusy ? '⏳ Lendo OCR...' : '📂 Selecionar Print de Artefato'}
          </button>
        </div>
      </div>

      {/* Resumo Consolidado Camada 2 */}
      <div className="tl-panel" style={{ padding: '0.75rem 1rem', borderColor: 'rgba(61,214,140,0.35)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6, flexWrap: 'wrap', gap: 8 }}>
          <div className="tl-eyebrow" style={{ color: '#3dd68c' }}>
            ✨ Totais Somados da Camada 2 (6 Artefatos + Bônus de Conjunto → Motor)
          </div>
          {draft.setName && (
            <span className="font-mono" style={{ fontSize: '0.73rem', color: '#d8b4fe', fontWeight: 700 }}>
              Conjunto: {draft.setName}
            </span>
          )}
        </div>
        {summaryChips.length === 0 ? (
          <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
            Cole o print da tela de Artefato (Ctrl+V) acima para preencher automaticamente.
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

      {/* 2 Colunas: Setor A (Resumo dos 6 Artefatos) | Setor B (Bônus de Conjunto) */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: '0.9rem' }}>
        {/* Setor A */}
        <div className="tl-panel" style={{ padding: '0.85rem 1rem', display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div className="tl-eyebrow" style={{ color: '#f0cc55' }}>
            Setor A · Status dos 6 Artefatos ({Object.keys(draft.artifactStats).length})
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {Object.entries(draft.artifactStats).map(([label, val]) => (
              <div key={label} style={{ display: 'grid', gridTemplateColumns: '1fr 80px 26px', gap: 6, alignItems: 'center' }}>
                <span style={{ fontSize: '0.74rem', color: '#e2e4ec' }}>{label}</span>
                <input
                  type="number"
                  step="0.1"
                  className="tl-input font-mono"
                  value={val}
                  onChange={(e) => {
                    const num = Number(e.target.value)
                    setDraft((p) => ({
                      ...p,
                      artifactStats: { ...p.artifactStats, [label]: Number.isFinite(num) ? num : 0 },
                    }))
                    setDirty(true)
                  }}
                  style={{ fontSize: '0.75rem', textAlign: 'right', padding: '0.18rem 0.35rem', color: '#3dd68c', fontWeight: 700 }}
                />
                <button
                  className="tl-btn-ghost"
                  onClick={() => {
                    setDraft((p) => {
                      const next = { ...p.artifactStats }
                      delete next[label]
                      return { ...p, artifactStats: next }
                    })
                    setDirty(true)
                  }}
                  style={{ padding: '0.1rem 0.3rem', fontSize: '0.7rem', color: '#94a3b8' }}
                >
                  ×
                </button>
              </div>
            ))}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 80px auto', gap: 6, marginTop: 4 }}>
            <input
              className="tl-input"
              placeholder="Adicionar status (ex.: Dano Base)"
              value={newStatName}
              onChange={(e) => setNewStatName(e.target.value)}
              style={{ fontSize: '0.72rem', padding: '0.2rem 0.45rem' }}
            />
            <input
              type="number"
              step="0.1"
              className="tl-input font-mono"
              placeholder="Valor"
              value={newStatVal}
              onChange={(e) => setNewStatVal(e.target.value)}
              style={{ fontSize: '0.72rem', padding: '0.2rem 0.35rem', textAlign: 'right' }}
            />
            <button
              className="tl-btn-ghost"
              onClick={() => {
                const k = newStatName.trim()
                const v = Number(newStatVal)
                if (!k || !Number.isFinite(v)) return
                setDraft((p) => ({ ...p, artifactStats: { ...p.artifactStats, [k]: v } }))
                setNewStatName(''); setNewStatVal(''); setDirty(true)
              }}
              style={{ fontSize: '0.72rem', padding: '0.2rem 0.55rem' }}
            >
              +
            </button>
          </div>
        </div>

        {/* Setor B */}
        <div className="tl-panel" style={{ padding: '0.85rem 1rem', display: 'flex', flexDirection: 'column', gap: 8, borderColor: 'rgba(192,132,252,0.35)' }}>
          <div className="tl-eyebrow" style={{ color: '#d8b4fe' }}>
            Setor B · Bônus de Conjunto Ativo ({Object.keys(draft.setBonuses).length})
          </div>
          <input
            className="tl-input"
            placeholder="Nome do conjunto (ex.: Arauto do Caos (6/6))"
            value={draft.setName ?? ''}
            onChange={(e) => { setDraft((p) => ({ ...p, setName: e.target.value })); setDirty(true) }}
            style={{ fontSize: '0.76rem', color: '#d8b4fe', fontWeight: 700 }}
          />
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {Object.entries(draft.setBonuses).map(([label, val]) => (
              <div key={label} style={{ display: 'grid', gridTemplateColumns: '1fr 80px 26px', gap: 6, alignItems: 'center' }}>
                <span style={{ fontSize: '0.74rem', color: '#e2e4ec' }}>{label}</span>
                <input
                  type="number"
                  step="0.1"
                  className="tl-input font-mono"
                  value={val}
                  onChange={(e) => {
                    const num = Number(e.target.value)
                    setDraft((p) => ({
                      ...p,
                      setBonuses: { ...p.setBonuses, [label]: Number.isFinite(num) ? num : 0 },
                    }))
                    setDirty(true)
                  }}
                  style={{ fontSize: '0.75rem', textAlign: 'right', padding: '0.18rem 0.35rem', color: '#d8b4fe', fontWeight: 700 }}
                />
                <button
                  className="tl-btn-ghost"
                  onClick={() => {
                    setDraft((p) => {
                      const next = { ...p.setBonuses }
                      delete next[label]
                      return { ...p, setBonuses: next }
                    })
                    setDirty(true)
                  }}
                  style={{ padding: '0.1rem 0.3rem', fontSize: '0.7rem', color: '#94a3b8' }}
                >
                  ×
                </button>
              </div>
            ))}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 80px auto', gap: 6, marginTop: 4 }}>
            <input
              className="tl-input"
              placeholder="Adicionar bônus de conjunto (ex.: Dano Crítico)"
              value={newSetName}
              onChange={(e) => setNewSetName(e.target.value)}
              style={{ fontSize: '0.72rem', padding: '0.2rem 0.45rem' }}
            />
            <input
              type="number"
              step="0.1"
              className="tl-input font-mono"
              placeholder="Valor"
              value={newSetVal}
              onChange={(e) => setNewSetVal(e.target.value)}
              style={{ fontSize: '0.72rem', padding: '0.2rem 0.35rem', textAlign: 'right' }}
            />
            <button
              className="tl-btn-ghost"
              onClick={() => {
                const k = newSetName.trim()
                const v = Number(newSetVal)
                if (!k || !Number.isFinite(v)) return
                setDraft((p) => ({ ...p, setBonuses: { ...p.setBonuses, [k]: v } }))
                setNewSetName(''); setNewSetVal(''); setDirty(true)
              }}
              style={{ fontSize: '0.72rem', padding: '0.2rem 0.55rem' }}
            >
              +
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

import React, { useEffect, useMemo, useRef, useState } from 'react'
import { aggregateMasteryWeapons, readMasteryPrint } from '../engine/masteryOcr'
import {
  MASTERY_WEAPONS_LIST,
  computeMasteryStatsFromTree,
  detectActiveNodesFromTreeScreenshot,
  resolveMasteryWeapon,
} from '../engine/masteryCatalog'
import { MasteryTreeInteractive } from './MasteryTreeInteractive'
import type { CharacterMasteryPreset, CharacterProfile, MasteryWeaponProfile } from '../engine/types'

interface Props {
  character: CharacterProfile
  onSavePreset: (preset: CharacterMasteryPreset) => Promise<void>
  onDeletePreset: (presetId: string) => Promise<void>
  onSelectActivePreset: (presetId: string | undefined) => Promise<void>
  onFlash: (msg: string) => void
}

function createEmptyPreset(name = 'Novo Preset de Maestria'): CharacterMasteryPreset {
  const agg = aggregateMasteryWeapons([])
  return {
    id: `mast_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name,
    weapons: [],
    attrs: agg.attrs,
    offensive: agg.offensive,
    defensive: agg.defensive,
    updatedAt: new Date().toISOString(),
  }
}

export function CharacterMasteryLayerPanel({
  character,
  onSavePreset,
  onDeletePreset,
  onSelectActivePreset,
  onFlash,
}: Props): React.ReactElement {
  const presets = character.masteryPresets ?? []
  const activeId = character.activeMasteryPresetId ?? presets[0]?.id

  const [draft, setDraft] = useState<CharacterMasteryPreset>(() => {
    const found = presets.find((p) => p.id === activeId)
    return found ? structuredClone(found) : createEmptyPreset(`${character.name} · Maestrias`)
  })
  const [dirty, setDirty] = useState(false)
  const [ocrBusy, setOcrBusy] = useState(false)
  const [ocrStatus, setOcrStatus] = useState('')
  const [syncingOverlay, setSyncingOverlay] = useState(false)
  const [newEffectName, setNewEffectName] = useState<Record<number, string>>({})
  const [newEffectVal, setNewEffectVal] = useState<Record<number, string>>({})
  const [newNodeName, setNewNodeName] = useState<Record<number, string>>({})
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    const found = (character.masteryPresets ?? []).find((p) => p.id === (character.activeMasteryPresetId ?? character.masteryPresets?.[0]?.id))
    if (found) {
      setDraft(structuredClone(found))
      setDirty(false)
    }
  }, [character.id, character.activeMasteryPresetId])

  const aggregated = useMemo(() => aggregateMasteryWeapons(draft.weapons), [draft.weapons])

  async function processImageBlobs(blobs: Array<{ blob: Blob; label: string }>) {
    if (blobs.length === 0) return
    setOcrBusy(true)
    try {
      let nextWeapons: MasteryWeaponProfile[] = structuredClone(draft.weapons)
      let nextGeneralLvl = draft.generalMasteryLevel
      let totalEffects = 0
      let totalNodes = 0

      for (let i = 0; i < blobs.length; i++) {
        const { blob, label } = blobs[i]
        setOcrStatus(`Lendo print ${i + 1}/${blobs.length} (${label})... 0%`)
        const parsed = await readMasteryPrint(blob, (pct) => {
          setOcrStatus(`Lendo print ${i + 1}/${blobs.length} (${label})... ${pct}%`)
        })

        if (parsed.generalMasteryLevel) nextGeneralLvl = parsed.generalMasteryLevel

        const official = resolveMasteryWeapon(parsed.weaponName)
        const detectedNodes = official ? await detectActiveNodesFromTreeScreenshot(blob, official) : {}
        const treeEffects = official && Object.keys(detectedNodes).length > 0
          ? computeMasteryStatsFromTree(official, detectedNodes).appliedEffects
          : parsed.appliedEffects

        const effEntries = Object.entries(treeEffects)
        totalEffects += effEntries.length
        totalNodes += Object.keys(detectedNodes).length + parsed.specialNodes.length

        const existingIdx = nextWeapons.findIndex(
          (w) =>
            (official && w.weaponKey === official.key) ||
            w.weaponName.toLowerCase() === (official?.namePt ?? parsed.weaponName).toLowerCase(),
        )
        if (existingIdx >= 0) {
          const cur = nextWeapons[existingIdx]
          const mergedNodes = { ...(cur.nodeLevels ?? {}), ...detectedNodes }
          const mergedEffects =
            official && Object.values(mergedNodes).some((v) => v > 0)
              ? computeMasteryStatsFromTree(official, mergedNodes).appliedEffects
              : { ...cur.appliedEffects, ...parsed.appliedEffects }
          nextWeapons[existingIdx] = {
            ...cur,
            weaponKey: official?.key ?? cur.weaponKey,
            weaponName: official?.namePt ?? cur.weaponName,
            masteryLevel: parsed.masteryLevel ?? cur.masteryLevel,
            nodeLevels: mergedNodes,
            appliedEffects: mergedEffects,
            specialNodes: Array.from(new Set([...cur.specialNodes, ...parsed.specialNodes])),
          }
        } else {
          nextWeapons.push({
            weaponKey: official?.key,
            weaponName: official?.namePt ?? parsed.weaponName,
            masteryLevel: parsed.masteryLevel,
            nodeLevels: detectedNodes,
            appliedEffects: treeEffects,
            specialNodes: parsed.specialNodes,
          })
        }
      }

      const agg = aggregateMasteryWeapons(nextWeapons)
      const autoName =
        draft.weapons.length === 0 && nextWeapons.length > 0
          ? `${character.name} · ${nextWeapons.map((w) => w.weaponName).join(' + ')}`
          : draft.name

      setDraft((prev) => ({
        ...prev,
        name: autoName,
        generalMasteryLevel: nextGeneralLvl,
        weapons: nextWeapons,
        attrs: agg.attrs,
        offensive: agg.offensive,
        defensive: agg.defensive,
      }))
      setDirty(true)
      onFlash(`✅ ${blobs.length} print(s) lido(s): ${totalEffects} efeitos aplicados e ${totalNodes} nós especiais reconhecidos! Revise abaixo e clique em Salvar.`)
    } catch (err) {
      onFlash(`Erro ao ler print de Maestria: ${err instanceof Error ? err.message : String(err)}`)
    } finally {
      setOcrBusy(false)
      setOcrStatus('')
    }
  }

  // Suporte global a Ctrl+V enquanto a aba de Maestrias estiver aberta
  useEffect(() => {
    function onPaste(e: ClipboardEvent) {
      const items = e.clipboardData?.items
      if (!items) return
      const imgs: Array<{ blob: Blob; label: string }> = []
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile()
          if (file) imgs.push({ blob: file, label: file.name || 'clipboard.png' })
        }
      }
      if (imgs.length > 0) {
        e.preventDefault()
        void processImageBlobs(imgs)
      }
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  })

  function updateWeapon(idx: number, updater: (w: MasteryWeaponProfile) => MasteryWeaponProfile) {
    setDraft((prev) => {
      const nextWeapons = prev.weapons.map((w, i) => (i === idx ? updater(w) : w))
      const agg = aggregateMasteryWeapons(nextWeapons)
      return { ...prev, weapons: nextWeapons, attrs: agg.attrs, offensive: agg.offensive, defensive: agg.defensive }
    })
    setDirty(true)
  }

  function removeWeapon(idx: number) {
    setDraft((prev) => {
      const nextWeapons = prev.weapons.filter((_, i) => i !== idx)
      const agg = aggregateMasteryWeapons(nextWeapons)
      return { ...prev, weapons: nextWeapons, attrs: agg.attrs, offensive: agg.offensive, defensive: agg.defensive }
    })
    setDirty(true)
  }

  async function handleSyncMasteriesFromOverlay() {
    setSyncingOverlay(true)
    try {
      const snap = await window.overlayAPI?.characterPresets?.()
      const rawList = snap?.masteryPresets ?? []
      if (rawList.length === 0) {
        onFlash('Nenhum preset de Maestria capturado ainda pelo Overlay. Ligue a captura e entre no personagem (login) uma vez — o pacote 0x12341e6b envia todos os seus presets de Maestria automaticamente.')
        return
      }
      // Mapeia cada nodeNumber oficial para sua arma no masteryCatalog.json
      const nodeToWeapon = new Map<number, typeof MASTERY_WEAPONS_LIST[number]>()
      for (const mw of MASTERY_WEAPONS_LIST) {
        for (const n of mw.nodes) nodeToWeapon.set(n.nodeNumber, mw)
      }

      let importedCount = 0
      let lastSaved: CharacterMasteryPreset | null = null
      for (const raw of rawList) {
        const weapons: MasteryWeaponProfile[] = []
        for (const nodeMap of Object.values(raw.weapons ?? {})) {
          const entries = Object.entries(nodeMap)
            .map(([k, v]) => [Number(k), Number(v)] as const)
            .filter(([n, l]) => Number.isFinite(n) && l > 0)
          if (entries.length === 0) continue
          const weapon = nodeToWeapon.get(entries[0][0])
          if (!weapon) continue
          const levels: Record<number, number> = {}
          for (const [n, l] of entries) levels[n] = l
          const calc = computeMasteryStatsFromTree(weapon, levels)
          weapons.push({
            weaponKey: weapon.key,
            weaponName: weapon.namePt,
            nodeLevels: levels,
            appliedEffects: calc.appliedEffects,
            specialNodes: [],
          })
        }
        if (weapons.length === 0) continue
        const agg = aggregateMasteryWeapons(weapons)
        const preset: CharacterMasteryPreset = {
          id: `mast_net_${raw.id}`,
          name: `${character.name} · ${raw.name || `Preset ${raw.id}`} (Jogo)`,
          weapons,
          attrs: agg.attrs,
          offensive: agg.offensive,
          defensive: agg.defensive,
          updatedAt: new Date().toISOString(),
          notes: 'Sincronizado automaticamente do pacote 0x12341e6b',
        }
        await onSavePreset(preset)
        lastSaved = preset
        importedCount += 1
      }
      if (lastSaved) {
        setDraft(structuredClone(lastSaved))
        setDirty(false)
        onFlash(`✅ ${importedCount} preset(s) de Maestria sincronizado(s) direto do jogo (níveis exatos 1..10 de cada nó)!`)
      } else {
        onFlash('Os presets capturados não continham nós pontuados.')
      }
    } catch {
      onFlash('Não foi possível ler os presets de Maestria do Overlay.')
    } finally {
      setSyncingOverlay(false)
    }
  }

  async function handleSave() {
    const agg = aggregateMasteryWeapons(draft.weapons)
    const toSave: CharacterMasteryPreset = {
      ...draft,
      attrs: agg.attrs,
      offensive: agg.offensive,
      defensive: agg.defensive,
      updatedAt: new Date().toISOString(),
    }
    await onSavePreset(toSave)
    setDraft(toSave)
    setDirty(false)
    onFlash(`✅ Preset de Maestria "${toSave.name}" salvo na Camada 1!`)
  }

  const nonZeroSummary = useMemo(() => {
    const rows: Array<{ label: string; value: string; color: string }> = []
    const a = aggregated.attrs
    if (a.STR) rows.push({ label: 'FOR', value: `+${a.STR}`, color: '#f0cc55' })
    if (a.DEX) rows.push({ label: 'DES', value: `+${a.DEX}`, color: '#f0cc55' })
    if (a.WIS) rows.push({ label: 'SAB', value: `+${a.WIS}`, color: '#f0cc55' })
    if (a.PER) rows.push({ label: 'PER', value: `+${a.PER}`, color: '#f0cc55' })
    if (a.CON) rows.push({ label: 'CON', value: `+${a.CON}`, color: '#f0cc55' })

    const o = aggregated.offensive
    if (o.minWeaponDmg || o.maxWeaponDmg) rows.push({ label: 'Dano Arma', value: `+${o.minWeaponDmg} / +${o.maxWeaponDmg}`, color: '#e2e4ec' })
    if (o.critHitChance) rows.push({ label: 'Crítico', value: `${o.critHitChance > 0 ? '+' : ''}${o.critHitChance}`, color: '#f0cc55' })
    if (o.critDmgPct) rows.push({ label: 'Dano Crítico', value: `${o.critDmgPct > 0 ? '+' : ''}${o.critDmgPct}%`, color: '#f59e0b' })
    if (o.heavyAttackChance) rows.push({ label: 'Ataque Pesado', value: `${o.heavyAttackChance > 0 ? '+' : ''}${o.heavyAttackChance}`, color: '#c084fc' })
    if (o.heavyAttackDmgComp) rows.push({ label: 'Dano Pesado', value: `${o.heavyAttackDmgComp > 0 ? '+' : ''}${o.heavyAttackDmgComp}%`, color: '#a78bfa' })
    if (o.skillDmgBoost) rows.push({ label: 'Amplif. Skill', value: `${o.skillDmgBoost > 0 ? '+' : ''}${o.skillDmgBoost}`, color: '#38bdf8' })
    if (o.bonusDmg) rows.push({ label: 'Bônus de Dano', value: `${o.bonusDmg > 0 ? '+' : ''}${o.bonusDmg}`, color: '#fb923c' })
    if (o.attackSpeedPct) rows.push({ label: 'Vel. Ataque', value: `${o.attackSpeedPct > 0 ? '+' : ''}${o.attackSpeedPct}%`, color: '#38bdf8' })
    if (o.cdrPct) rows.push({ label: 'CDR', value: `${o.cdrPct > 0 ? '+' : ''}${o.cdrPct}%`, color: '#34d399' })

    const d = aggregated.defensive
    if (d.maxHealth) rows.push({ label: 'Vida Máx.', value: `${d.maxHealth > 0 ? '+' : ''}${d.maxHealth}`, color: '#f87171' })
    if (d.skillDamageResist) rows.push({ label: 'Resist. Skill', value: `${d.skillDamageResist > 0 ? '+' : ''}${d.skillDamageResist}`, color: '#2dd4bf' })
    if (d.damageReduction) rows.push({ label: 'Redução Dano', value: `${d.damageReduction > 0 ? '+' : ''}${d.damageReduction}`, color: '#fbbf24' })
    return rows
  }, [aggregated])

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
      {/* ── Barra de Presets de Maestria ── */}
      <div className="tl-panel" style={{ borderColor: 'rgba(212,175,55,0.4)', padding: '0.8rem 1rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <select
            className="tl-input"
            value={presets.some((p) => p.id === draft.id) ? draft.id : ''}
            onChange={(e) => {
              const id = e.target.value
              const found = presets.find((p) => p.id === id)
              if (found) {
                setDraft(structuredClone(found))
                setDirty(false)
                void onSelectActivePreset(found.id)
              }
            }}
            style={{ fontSize: '0.78rem', padding: '0.3rem 0.55rem', fontWeight: 700, minWidth: 230 }}
          >
            {presets.length === 0 && <option value="">Nenhum preset salvo ainda</option>}
            {presets.map((p) => (
              <option key={p.id} value={p.id}>
                ⚔️ {p.name} ({p.weapons.map((w) => w.weaponName).join(' + ') || 'vazio'})
              </option>
            ))}
          </select>

          <input
            className="tl-input"
            value={draft.name}
            onChange={(e) => { setDraft((prev) => ({ ...prev, name: e.target.value })); setDirty(true) }}
            placeholder="Nome do preset (ex.: Predador · Manoplas + Adagas)"
            style={{ fontSize: '0.78rem', width: 260 }}
          />

          <button
            className="tl-btn-ghost"
            onClick={() => { setDraft(createEmptyPreset(`${character.name} · Maestria #${presets.length + 1}`)); setDirty(true) }}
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
          💾 Salvar Preset de Maestria
        </button>
      </div>

      {/* ── Leitor de Print de Maestrias (Ctrl+V ou Upload múltiplo) ── */}
      <div
        className="tl-panel"
        style={{
          borderColor: ocrBusy ? '#f0cc55' : 'rgba(96,165,250,0.45)',
          background: 'rgba(96,165,250,0.06)',
          padding: '0.9rem 1.05rem',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 12,
          flexWrap: 'wrap',
        }}
      >
        <div style={{ flex: 1, minWidth: 260 }}>
          <div className="tl-eyebrow" style={{ color: '#93c5fd', marginBottom: 4 }}>
            📷 Leitor de Print — Maestria de Armas (Camada 1)
          </div>
          <div style={{ fontSize: '0.73rem', color: 'var(--text-soft)', lineHeight: 1.45 }}>
            <strong>Cole um print com Ctrl+V</strong> em qualquer lugar desta aba ou selecione os prints da tela de <strong>Maestria de Armas</strong>. Você pode mandar <strong>vários prints rolando a caixa "Efeitos Aplicados"</strong> — o leitor reconhece a arma (Adagas, Manoplas, etc.), mescla os efeitos sem duplicar e extrai os nós especiais automaticamente.
          </div>
          {ocrStatus && (
            <div className="font-mono" style={{ fontSize: '0.73rem', color: '#f0cc55', marginTop: 6, fontWeight: 700 }}>
              ⏳ {ocrStatus}
            </div>
          )}
        </div>

        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            multiple
            style={{ display: 'none' }}
            onChange={(e) => {
              const files = Array.from(e.target.files ?? [])
              e.target.value = ''
              void processImageBlobs(files.map((f) => ({ blob: f, label: f.name })))
            }}
          />
          <button
            className="tl-btn"
            disabled={ocrBusy}
            onClick={() => fileInputRef.current?.click()}
            style={{ fontSize: '0.78rem', padding: '0.45rem 1rem', background: 'linear-gradient(135deg, #3b82f6, #60a5fa)', color: '#0b1020', fontWeight: 800 }}
          >
            {ocrBusy ? '⏳ Lendo OCR...' : '📂 Selecionar Prints de Maestria'}
          </button>
          <button
            className="tl-btn-ghost"
            disabled={syncingOverlay}
            onClick={() => void handleSyncMasteriesFromOverlay()}
            style={{ fontSize: '0.75rem', borderColor: 'rgba(61,214,140,0.45)', color: '#3dd68c', fontWeight: 700 }}
          >
            {syncingOverlay ? 'Sincronizando...' : '📡 Sincronizar do Jogo (Overlay)'}
          </button>
          <button
            className="tl-btn-ghost"
            onClick={() => {
              setDraft((prev) => ({
                ...prev,
                weapons: [
                  ...prev.weapons,
                  { weaponName: prev.weapons.length === 0 ? 'Manoplas' : 'Adagas', appliedEffects: {}, specialNodes: [] },
                ],
              }))
              setDirty(true)
            }}
            style={{ fontSize: '0.75rem' }}
          >
            + Adicionar Arma Manual
          </button>
        </div>
      </div>

      {/* ── Resumo Consolidado da Camada 1 ── */}
      <div className="tl-panel" style={{ padding: '0.75rem 1rem', borderColor: 'rgba(61,214,140,0.35)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6, flexWrap: 'wrap', gap: 8 }}>
          <div className="tl-eyebrow" style={{ color: '#3dd68c' }}>
            ✨ Totais Somados da Camada 1 (Maestrias → Motor de Cálculo)
          </div>
          {draft.generalMasteryLevel && (
            <span className="font-mono" style={{ fontSize: '0.72rem', color: '#f0cc55', fontWeight: 700 }}>
              Maestria Geral: Nv. {draft.generalMasteryLevel.toLocaleString('pt-BR')}
            </span>
          )}
        </div>
        {nonZeroSummary.length === 0 ? (
          <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
            Cole ou selecione os prints de Maestria (Adagas / Manoplas) acima para preencher os bônus da Camada 1.
          </div>
        ) : (
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {nonZeroSummary.map((r) => (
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

      {/* ── Cartões de Cada Arma Lida (com Árvore Circular Oficial Interativa) ── */}
      {draft.weapons.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
          {draft.weapons.map((w, idx) => {
            const officialWeapon = resolveMasteryWeapon(w.weaponKey ?? w.weaponName)
            const treeCalc = officialWeapon && w.nodeLevels
              ? computeMasteryStatsFromTree(officialWeapon, w.nodeLevels)
              : null
            return (
            <div key={`${w.weaponName}_${idx}`} className="tl-panel" style={{ padding: '0.9rem 1.05rem', display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <select
                    className="tl-input"
                    value={officialWeapon?.key ?? ''}
                    onChange={(e) => {
                      const nextW = resolveMasteryWeapon(e.target.value)
                      if (!nextW) return
                      updateWeapon(idx, (cur) => ({
                        ...cur,
                        weaponKey: nextW.key,
                        weaponName: nextW.namePt,
                        nodeLevels: {},
                        appliedEffects: {},
                      }))
                    }}
                    style={{ fontSize: '0.84rem', fontWeight: 800, color: '#f0cc55', padding: '0.22rem 0.5rem' }}
                  >
                    {!officialWeapon && <option value="">{w.weaponName}</option>}
                    {MASTERY_WEAPONS_LIST.map((mw) => (
                      <option key={mw.key} value={mw.key}>{mw.namePt}</option>
                    ))}
                  </select>
                  <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Nv.</span>
                  <input
                    type="number"
                    className="tl-input font-mono"
                    value={w.masteryLevel ?? ''}
                    placeholder="220"
                    onChange={(e) => updateWeapon(idx, (cur) => ({ ...cur, masteryLevel: Number(e.target.value) || undefined }))}
                    style={{ width: 64, fontSize: '0.76rem', textAlign: 'center', padding: '0.2rem 0.3rem' }}
                  />
                  {treeCalc && (
                    <span style={{ fontSize: '0.68rem', color: '#3dd68c', fontWeight: 600 }}>
                      ✓ {treeCalc.alwaysActiveCount} sempre ativos
                      {treeCalc.weaponOnlyCount > 0 ? ` · ⚡ ${treeCalc.weaponOnlyCount} só c/ arma ativa` : ''}
                    </span>
                  )}
                </div>
                <button
                  className="tl-btn-ghost"
                  onClick={() => removeWeapon(idx)}
                  style={{ fontSize: '0.68rem', color: '#fca5a5', padding: '0.15rem 0.45rem' }}
                >
                  Remover
                </button>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: officialWeapon ? 'minmax(320px, 470px) 1fr' : '1fr', gap: 14, alignItems: 'start' }}>
                {officialWeapon && (
                  <MasteryTreeInteractive
                    weapon={officialWeapon}
                    nodeLevels={w.nodeLevels ?? {}}
                    onChangeLevel={(nodeNumber, nextLevel) => {
                      updateWeapon(idx, (cur) => {
                        const nextLevels = { ...(cur.nodeLevels ?? {}) }
                        if (nextLevel <= 0) delete nextLevels[nodeNumber]
                        else nextLevels[nodeNumber] = nextLevel
                        const calc = computeMasteryStatsFromTree(officialWeapon, nextLevels)
                        return {
                          ...cur,
                          weaponKey: officialWeapon.key,
                          nodeLevels: nextLevels,
                          appliedEffects: calc.appliedEffects,
                        }
                      })
                    }}
                    onClearAll={() => {
                      updateWeapon(idx, (cur) => ({ ...cur, nodeLevels: {}, appliedEffects: {} }))
                    }}
                  />
                )}

                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {/* Efeitos Aplicados */}
              <div>
                <div style={{ fontSize: '0.67rem', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: 4 }}>
                  Efeitos Aplicados ({Object.keys(w.appliedEffects).length})
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {Object.entries(w.appliedEffects).map(([label, val]) => (
                    <div key={label} style={{ display: 'grid', gridTemplateColumns: '1fr 78px 26px', gap: 6, alignItems: 'center' }}>
                      <span style={{ fontSize: '0.74rem', color: '#e2e4ec' }}>{label}</span>
                      <input
                        type="number"
                        step="0.1"
                        className="tl-input font-mono"
                        value={val}
                        onChange={(e) => {
                          const num = Number(e.target.value)
                          updateWeapon(idx, (cur) => ({
                            ...cur,
                            appliedEffects: { ...cur.appliedEffects, [label]: Number.isFinite(num) ? num : 0 },
                          }))
                        }}
                        style={{ fontSize: '0.75rem', textAlign: 'right', padding: '0.18rem 0.35rem', color: val < 0 ? '#f87171' : '#3dd68c', fontWeight: 700 }}
                      />
                      <button
                        className="tl-btn-ghost"
                        onClick={() => {
                          updateWeapon(idx, (cur) => {
                            const next = { ...cur.appliedEffects }
                            delete next[label]
                            return { ...cur, appliedEffects: next }
                          })
                        }}
                        style={{ padding: '0.1rem 0.3rem', fontSize: '0.7rem', color: '#94a3b8' }}
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>

                {/* Adicionar efeito manual */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 78px auto', gap: 6, marginTop: 6 }}>
                  <input
                    className="tl-input"
                    placeholder="Adicionar efeito (ex.: Dano Crítico)"
                    value={newEffectName[idx] ?? ''}
                    onChange={(e) => setNewEffectName((p) => ({ ...p, [idx]: e.target.value }))}
                    style={{ fontSize: '0.72rem', padding: '0.2rem 0.45rem' }}
                  />
                  <input
                    type="number"
                    step="0.1"
                    className="tl-input font-mono"
                    placeholder="Valor"
                    value={newEffectVal[idx] ?? ''}
                    onChange={(e) => setNewEffectVal((p) => ({ ...p, [idx]: e.target.value }))}
                    style={{ fontSize: '0.72rem', padding: '0.2rem 0.35rem', textAlign: 'right' }}
                  />
                  <button
                    className="tl-btn-ghost"
                    onClick={() => {
                      const k = (newEffectName[idx] ?? '').trim()
                      const v = Number(newEffectVal[idx])
                      if (!k || !Number.isFinite(v)) return
                      updateWeapon(idx, (cur) => ({ ...cur, appliedEffects: { ...cur.appliedEffects, [k]: v } }))
                      setNewEffectName((p) => ({ ...p, [idx]: '' }))
                      setNewEffectVal((p) => ({ ...p, [idx]: '' }))
                    }}
                    style={{ fontSize: '0.72rem', padding: '0.2rem 0.55rem' }}
                  >
                    +
                  </button>
                </div>
              </div>

              {/* Nós Especiais / Passivas */}
              <div>
                <div style={{ fontSize: '0.67rem', color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: 4 }}>
                  Nós Especiais / Passivas Ativas ({w.specialNodes.length})
                </div>
                <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginBottom: 6 }}>
                  {w.specialNodes.map((node) => (
                    <span
                      key={node}
                      style={{
                        fontSize: '0.7rem',
                        padding: '2px 8px',
                        borderRadius: 5,
                        background: 'rgba(212,175,55,0.12)',
                        border: '1px solid rgba(212,175,55,0.35)',
                        color: '#f0cc55',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 5,
                      }}
                    >
                      {node}
                      <button
                        onClick={() => updateWeapon(idx, (cur) => ({ ...cur, specialNodes: cur.specialNodes.filter((n) => n !== node) }))}
                        style={{ background: 'none', border: 'none', color: '#fca5a5', cursor: 'pointer', padding: 0, fontSize: '0.75rem' }}
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  <input
                    className="tl-input"
                    placeholder="Adicionar nó especial (ex.: Frenesi Sanguinário)"
                    value={newNodeName[idx] ?? ''}
                    onChange={(e) => setNewNodeName((p) => ({ ...p, [idx]: e.target.value }))}
                    style={{ flex: 1, fontSize: '0.72rem', padding: '0.2rem 0.45rem' }}
                  />
                  <button
                    className="tl-btn-ghost"
                    onClick={() => {
                      const n = (newNodeName[idx] ?? '').trim()
                      if (!n) return
                      updateWeapon(idx, (cur) => ({ ...cur, specialNodes: Array.from(new Set([...cur.specialNodes, n])) }))
                      setNewNodeName((p) => ({ ...p, [idx]: '' }))
                    }}
                    style={{ fontSize: '0.72rem', padding: '0.2rem 0.55rem' }}
                  >
                    +
                  </button>
                </div>
              </div>
                </div>
              </div>
            </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

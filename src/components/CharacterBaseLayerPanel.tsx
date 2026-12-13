import React, { useEffect, useState } from 'react'
import {
  LAYER_ORDER_META,
  createDefaultBaseLayer,
  extractBaseLayerFromSnapshot,
  hasCustomBaseLayer,
  normalizeBaseLayer,
} from '../engine/characterLayers'
import type { CharacterSnapshot } from '../engine/characterStats'
import type {
  CharacterBaseDefensive,
  CharacterBaseLayer,
  CharacterBaseOffensive,
  CharacterProfile,
} from '../engine/types'

interface Props {
  character: CharacterProfile
  onSave: (layer: CharacterBaseLayer) => Promise<void>
  onFlash: (msg: string) => void
}

const ATTR_FIELDS: Array<{ key: 'STR' | 'DEX' | 'WIS' | 'PER' | 'CON'; label: string }> = [
  { key: 'STR', label: 'Força (FOR)' },
  { key: 'DEX', label: 'Destreza (DES)' },
  { key: 'WIS', label: 'Sabedoria (SAB)' },
  { key: 'PER', label: 'Percepção (PER)' },
  { key: 'CON', label: 'Fortaleza (CON)' },
]

const OFFENSIVE_FIELDS: Array<{ key: keyof CharacterBaseOffensive; label: string; unit?: string }> = [
  { key: 'minWeaponDmg',       label: 'Dano Mín. Base' },
  { key: 'maxWeaponDmg',       label: 'Dano Máx. Base' },
  { key: 'critHitChance',      label: 'Chance de Crítico' },
  { key: 'bossCritChance',     label: 'Crítico vs Chefes' },
  { key: 'critDmgPct',         label: 'Ganho Dano Crítico', unit: '%' },
  { key: 'heavyAttackChance',  label: 'Chance Ataque Pesado' },
  { key: 'bossHeavyChance',    label: 'Pesado vs Chefes' },
  { key: 'heavyAttackDmgComp', label: 'Ganho Dano Pesado (além 100%)', unit: '%' },
  { key: 'skillDmgBoost',      label: 'Amplif. Dano Habilidade' },
  { key: 'bonusDmg',           label: 'Bônus de Dano' },
  { key: 'speciesDmgBoost',    label: 'Amplif. Dano Espécie' },
  { key: 'attackSpeedPct',     label: 'Vel. de Ataque', unit: '%' },
  { key: 'cdrPct',             label: 'Vel. de Recarga (CDR)', unit: '%' },
]

const DEFENSIVE_FIELDS: Array<{ key: keyof CharacterBaseDefensive; label: string }> = [
  { key: 'maxHealth',         label: 'Vida Máxima' },
  { key: 'damageReduction',   label: 'Redução de Dano' },
  { key: 'skillDamageResist', label: 'Resist. Dano Habilidade' },
  { key: 'meleeEvasion',      label: 'Esquiva Corpo a Corpo' },
  { key: 'rangedEvasion',     label: 'Esquiva à Distância' },
  { key: 'magicEvasion',      label: 'Esquiva Mágica' },
  { key: 'meleeEndurance',    label: 'Resist. Crít. Corpo a Corpo' },
  { key: 'rangedEndurance',   label: 'Resist. Crít. à Distância' },
  { key: 'magicEndurance',    label: 'Resist. Crít. Mágica' },
  { key: 'heavyEvasion',      label: 'Evasão Ataque Pesado' },
]

export function CharacterBaseLayerPanel({ character, onSave, onFlash }: Props): React.ReactElement {
  const [draft, setDraft] = useState<CharacterBaseLayer>(() => normalizeBaseLayer(character.baseLayer))
  const [dirty, setDirty] = useState(false)
  const [captureFamily, setCaptureFamily] = useState<'melee' | 'ranged' | 'magic'>('melee')
  const [capturing, setCapturing] = useState(false)

  useEffect(() => {
    setDraft(normalizeBaseLayer(character.baseLayer))
    setDirty(false)
  }, [character.id, character.baseLayer])

  const configured = hasCustomBaseLayer(character.baseLayer)

  function setAttr(k: 'STR' | 'DEX' | 'WIS' | 'PER' | 'CON', raw: string) {
    const val = Number(raw)
    setDraft((prev) => ({
      ...prev,
      attrs: { ...prev.attrs, [k]: Number.isFinite(val) ? val : 0 },
    }))
    setDirty(true)
  }

  function setOff(k: keyof CharacterBaseOffensive, raw: string) {
    const val = Number(raw)
    setDraft((prev) => ({
      ...prev,
      offensive: { ...prev.offensive, [k]: Number.isFinite(val) ? val : 0 },
    }))
    setDirty(true)
  }

  function setDef(k: keyof CharacterBaseDefensive, raw: string) {
    const val = Number(raw)
    setDraft((prev) => ({
      ...prev,
      defensive: { ...prev.defensive, [k]: Number.isFinite(val) ? val : 0 },
    }))
    setDirty(true)
  }

  async function handleCaptureFromOverlay() {
    setCapturing(true)
    try {
      const res = await window.overlayAPI?.characterStats?.()
      const charLower = character.name.trim().toLowerCase()
      const allSnaps: Array<{ snap: CharacterSnapshot; originLabel: string }> = []
      if (res?.live) allSnaps.push({ snap: res.live, originLabel: 'Ao vivo' })
      for (const s of res?.saved ?? []) allSnaps.push({ snap: s, originLabel: 'Salvo' })

      // Prioriza snapshot do próprio personagem (ao vivo primeiro, depois mais recente com mais status)
      const matching = allSnaps.filter((x) => x.snap.playerName?.trim().toLowerCase() === charLower)
      const pool = matching.length > 0 ? matching : allSnaps
      const chosen = pool[0] ?? null

      if (!chosen) {
        onFlash('Nenhuma ficha capturada pelo Overlay ainda. Ligue a captura em "Overlays de dano" e volte à seleção de personagem (ou teleporte) estando zerado.')
        return
      }
      const { snap, originLabel } = chosen
      const extracted = extractBaseLayerFromSnapshot(snap, captureFamily)
      const statCount = Object.keys(snap.values).length
      const eqCount = snap.equippedItemUids?.length ?? 0
      const obsMs = snap.observedAt > 1e12 ? snap.observedAt : snap.observedAt * 1000
      const timeStr = new Date(obsMs).toLocaleTimeString('pt-BR')
      setDraft(extracted)
      setDirty(true)
      if (statCount < 25) {
        onFlash(`⚠️ Snapshot ${originLabel} de ${snap.playerName} (${timeStr}) tem apenas ${statCount} status (delta parcial — atributos FOR/DES/SAB/PER/CON não foram reenviados pelo servidor). Para receber todos os 70+ status: deixe o Overlay LIGADO, volte à seleção de personagem estando zerado e entre novamente — ou digite os valores nos campos abaixo e clique em Salvar.`)
      } else if (eqCount > 0) {
        onFlash(`⚠️ Snapshot ${originLabel} de ${snap.playerName} (${timeStr}, ${statCount} status, ${eqCount} peças equipadas). Remova tudo e relogue para capturar a Camada 0 pura, ou ajuste manualmente e salve.`)
      } else {
        onFlash(`✅ Ficha ${originLabel} de ${snap.playerName} (${timeStr}, ${statCount} status) capturada! Confira os valores e clique em "Salvar Base do Personagem".`)
      }
    } catch {
      onFlash('Não foi possível ler a ficha do Overlay.')
    } finally {
      setCapturing(false)
    }
  }

  async function handleSave() {
    await onSave(draft)
    setDirty(false)
    onFlash(`✅ Base do Personagem (Camada 0) de ${character.name} salva!`)
  }

  function handleReset() {
    setDraft(createDefaultBaseLayer())
    setDirty(true)
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
      {/* ── Mapa Visual das Camadas do Personagem (do mais fixo ao mais variável) ── */}
      <div className="tl-panel" style={{ borderColor: 'rgba(96,165,250,0.35)', padding: '0.85rem 1rem' }}>
        <div className="tl-eyebrow" style={{ color: '#93c5fd', marginBottom: 6 }}>
          🧬 Pilha de Camadas do Personagem (do mais fixo ao mais variável)
        </div>
        <div style={{ fontSize: '0.73rem', color: 'var(--text-soft)', marginBottom: 10, lineHeight: 1.45 }}>
          Esta aba guarda a <strong>Camada 0 (Base Zerada)</strong> — tudo que pertence ao personagem <em>independente de build</em> (nível 60, Caminho Estelar, Coleções/Litografias, Amitoi, Títulos, Guardião e Passivas de Guilda). As demais camadas são somadas sequencialmente em cima dela.
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 6 }}>
          {LAYER_ORDER_META.map((layer) => {
            const isBase = layer.key === 'base'
            const isEquip = layer.key === 'equipment'
            return (
              <div
                key={layer.key}
                style={{
                  padding: '0.45rem 0.6rem',
                  borderRadius: 6,
                  background: isBase
                    ? 'rgba(61,214,140,0.12)'
                    : isEquip
                      ? 'rgba(212,175,55,0.08)'
                      : 'rgba(255,255,255,0.03)',
                  border: `1px solid ${
                    isBase
                      ? 'rgba(61,214,140,0.45)'
                      : isEquip
                        ? 'rgba(212,175,55,0.3)'
                        : 'rgba(255,255,255,0.08)'
                  }`,
                }}
              >
                <div style={{ fontSize: '0.68rem', fontWeight: 700, color: isBase ? '#3dd68c' : isEquip ? '#f0cc55' : '#e2e4ec' }}>
                  {layer.label}
                </div>
                <div style={{ fontSize: '0.6rem', color: 'var(--text-muted)', marginTop: 2, lineHeight: 1.3 }}>
                  {layer.description}
                </div>
              </div>
            )
          })}
        </div>
      </div>

      {/* ── Barra de Ações: Capturar Ficha Zerada / Resetar / Salvar ── */}
      <div className="tl-panel" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', padding: '0.75rem 1rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <select
            className="tl-input"
            value={captureFamily}
            onChange={(e) => setCaptureFamily(e.target.value as 'melee' | 'ranged' | 'magic')}
            style={{ fontSize: '0.75rem', padding: '0.28rem 0.5rem' }}
          >
            <option value="melee">⚔️ Família: Corpo a Corpo</option>
            <option value="ranged">🏹 Família: Distância</option>
            <option value="magic">✨ Família: Mágico</option>
          </select>
          <button
            className="tl-btn-ghost"
            onClick={() => void handleCaptureFromOverlay()}
            disabled={capturing}
            style={{ fontSize: '0.75rem', borderColor: 'rgba(96,165,250,0.45)', color: '#93c5fd' }}
          >
            {capturing ? 'Lendo Overlay...' : '📡 Capturar Ficha Zerada (Overlay)'}
          </button>
          <button className="tl-btn-ghost" onClick={handleReset} style={{ fontSize: '0.74rem' }}>
            ↺ Padrão (10 / 0)
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          {draft.capturedAt && (
            <span style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>
              Última captura: {new Date(draft.capturedAt).toLocaleString('pt-BR')}
            </span>
          )}
          <span
            style={{
              fontSize: '0.68rem',
              padding: '2px 8px',
              borderRadius: 5,
              fontWeight: 700,
              background: dirty
                ? 'rgba(245,158,11,0.16)'
                : configured
                  ? 'rgba(61,214,140,0.14)'
                  : 'rgba(255,255,255,0.06)',
              color: dirty ? '#fbbf24' : configured ? '#3dd68c' : 'var(--text-muted)',
            }}
          >
            {dirty ? '● Alterações não salvas' : configured ? '✅ Configurada' : 'Padrão (10 / 0)'}
          </span>
          <button
            className="tl-btn"
            onClick={() => void handleSave()}
            disabled={!dirty}
            style={{ fontSize: '0.77rem', padding: '0.38rem 0.95rem' }}
          >
            💾 Salvar Base do Personagem
          </button>
        </div>
      </div>

      {/* ── Bloco 1: 5 Atributos Base ── */}
      <div className="tl-panel" style={{ padding: '0.85rem 1rem' }}>
        <div className="tl-eyebrow" style={{ color: '#f0cc55', marginBottom: 8 }}>
          1. Atributos Base (Personagem zerado — padrão Nv. 60 = 10 em cada)
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, minmax(90px, 1fr))', gap: 8 }}>
          {ATTR_FIELDS.map((f) => (
            <div key={f.key}>
              <div style={{ fontSize: '0.66rem', color: 'var(--text-soft)', marginBottom: 3, fontWeight: 600 }}>
                {f.label}
              </div>
              <input
                type="number"
                className="tl-input font-mono"
                value={draft.attrs[f.key]}
                onChange={(e) => setAttr(f.key, e.target.value)}
                style={{ width: '100%', fontSize: '0.84rem', fontWeight: 700, textAlign: 'center', color: '#f0cc55' }}
              />
            </div>
          ))}
        </div>
      </div>

      {/* ── Bloco 2: Status Ofensivos Base ── */}
      <div className="tl-panel" style={{ padding: '0.85rem 1rem' }}>
        <div className="tl-eyebrow" style={{ color: '#fb923c', marginBottom: 8 }}>
          2. Status Ofensivos Base (sem equipamentos, maestrias, artefatos, runas ou skills)
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(175px, 1fr))', gap: 8 }}>
          {OFFENSIVE_FIELDS.map((f) => (
            <div key={f.key}>
              <div style={{ fontSize: '0.65rem', color: 'var(--text-muted)', marginBottom: 2 }}>
                {f.label}{f.unit ? ` (${f.unit})` : ''}
              </div>
              <input
                type="number"
                step="0.1"
                className="tl-input font-mono"
                value={draft.offensive[f.key]}
                onChange={(e) => setOff(f.key, e.target.value)}
                style={{ width: '100%', fontSize: '0.8rem', padding: '0.26rem 0.5rem' }}
              />
            </div>
          ))}
        </div>
      </div>

      {/* ── Bloco 3: Status Defensivos Base ── */}
      <div className="tl-panel" style={{ padding: '0.85rem 1rem' }}>
        <div className="tl-eyebrow" style={{ color: '#60a5fa', marginBottom: 8 }}>
          3. Status Defensivos Base
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(175px, 1fr))', gap: 8 }}>
          {DEFENSIVE_FIELDS.map((f) => (
            <div key={f.key}>
              <div style={{ fontSize: '0.65rem', color: 'var(--text-muted)', marginBottom: 2 }}>
                {f.label}
              </div>
              <input
                type="number"
                step="1"
                className="tl-input font-mono"
                value={draft.defensive[f.key]}
                onChange={(e) => setDef(f.key, e.target.value)}
                style={{ width: '100%', fontSize: '0.8rem', padding: '0.26rem 0.5rem' }}
              />
            </div>
          ))}
        </div>
      </div>

      {/* Notas livres */}
      <div className="tl-panel" style={{ padding: '0.75rem 1rem' }}>
        <div style={{ fontSize: '0.66rem', color: 'var(--text-muted)', marginBottom: 4 }}>
          Observações da Base (ex.: nível do Caminho Estelar, Guardião, Coleções ativas)
        </div>
        <input
          className="tl-input"
          placeholder="Ex.: Personagem zerado em 06/12/2026 sem equipamentos, maestrias, artefatos, runas e skills..."
          value={draft.notes ?? ''}
          onChange={(e) => { setDraft((prev) => ({ ...prev, notes: e.target.value })); setDirty(true) }}
          style={{ width: '100%', fontSize: '0.78rem' }}
        />
      </div>
    </div>
  )
}

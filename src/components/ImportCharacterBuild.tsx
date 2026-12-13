import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useBuilds } from '../store/useBuilds'
import { useOverlay } from '../hooks/useOverlay'
import {
  characterStatRows,
  detectSuggestedAttackType,
  importCharacterSnapshot,
  observedSpeciesOptions,
  type AttackFamily,
  type CharacterStatsResult,
  type SpeciesTarget,
} from '../engine/characterStats'
import { compareStatsForUpgrade } from '../engine/upgradeAnalysis'
import { calcResult } from '../engine/calculator'
import { mapUidsToEquippedSlots } from '../engine/equipmentCatalog'
import { fmt, fmtDec, fmtPct } from '../engine/fmt'
import { DEFAULT_STATS, type Build } from '../engine/types'

const ATTACK_LABELS: Record<'melee' | 'ranged' | 'magic', string> = {
  melee: 'Corpo a corpo',
  ranged: 'À distância',
  magic: 'Mágico',
}

function fmtSigned(delta: number, unit: '' | '%'): string {
  const sign = delta > 0 ? '+' : ''
  const num = Number.isInteger(delta) ? delta.toLocaleString('pt-BR') : fmtDec(delta, 1)
  return `${sign}${num}${unit}`
}

function fmtSignedPct(deltaPct: number): string {
  const sign = deltaPct > 0 ? '+' : ''
  return `${sign}${fmtPct(deltaPct)}`
}

export function ImportCharacterBuild({
  onImported,
  readRequest = 0,
}: {
  onImported: (build: Build) => void
  readRequest?: number
}): React.ReactElement {
  const { builds, activeBuildId, createEmpty, saveBuild, setActive } = useBuilds()
  const { state: overlayState, act: overlayAct } = useOverlay()
  const overlayBusy = ['live', 'starting', 'replay'].includes(overlayState.status)
  const [data, setData] = useState<CharacterStatsResult | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [selected, setSelected] = useState('')
  const [selectedCharacter, setSelectedCharacter] = useState('')
  const [target, setTarget] = useState('')
  const [compareRefId, setCompareRefId] = useState('')
  const [attack, setAttack] = useState<AttackFamily>('')
  const [speciesTarget, setSpeciesTarget] = useState<SpeciesTarget>('')
  const [preserveCriticalHeavy, setPreserveCriticalHeavy] = useState(false)
  const [rawFilter, setRawFilter] = useState('')
  const sectionRef = useRef<HTMLElement>(null)

  const buildList = useMemo(() => Object.values(builds), [builds])
  const snapshots = useMemo(
    () =>
      data
        ? [data.live, ...data.saved.filter((row) => row.id !== data.live?.id)].filter(
            (row): row is NonNullable<typeof row> => Boolean(row),
          )
        : [],
    [data],
  )
  const snapshot = snapshots.find((row) => row.id === selected) ?? snapshots[0]
  const rows = useMemo(() => (snapshot ? characterStatRows(snapshot) : []), [snapshot])
  const speciesOptions = useMemo(() => (snapshot ? observedSpeciesOptions(snapshot) : []), [snapshot])
  const suggestedAttack = useMemo(
    () => (snapshot ? detectSuggestedAttackType(snapshot) : null),
    [snapshot],
  )
  const targetBuild = target ? builds[target] : undefined

  // Mantém a referência de comparação sincronizada com a build ativa quando criar nova build
  useEffect(() => {
    if (!compareRefId && activeBuildId && builds[activeBuildId]) {
      setCompareRefId(activeBuildId)
    }
  }, [activeBuildId, builds, compareRefId])

  useEffect(() => {
    if (!targetBuild) {
      setPreserveCriticalHeavy(false)
      if (!attack && suggestedAttack) setAttack(suggestedAttack)
      return
    }
    if (targetBuild.calculatorAttackType) setAttack(targetBuild.calculatorAttackType)
    else if (!attack && suggestedAttack) setAttack(suggestedAttack)
    // Complementar uma build não deve zerar campos que podem faltar no pacote.
    setPreserveCriticalHeavy(true)
  }, [target, targetBuild, suggestedAttack])

  // Ao trocar de snapshot, pré-seleciona família sugerida (se vazia) e espécie geral (se observada)
  useEffect(() => {
    if (!snapshot) return
    if (!target && suggestedAttack) setAttack(suggestedAttack)
    const hasCurrentSpecies = speciesOptions.some((opt) => opt.key === speciesTarget)
    if (!hasCurrentSpecies) {
      const hasAll = speciesOptions.some((opt) => opt.key === 'all')
      setSpeciesTarget(hasAll ? 'all' : '')
    }
  }, [snapshot?.id])

  const availableCharacters = useMemo(() => {
    const list = data?.availableCharacters ?? []
    const seen = new Set(list.map((c) => c.name.normalize('NFKC').trim().toLocaleLowerCase('pt-BR')))
    const extra = overlayState.sources
      .filter((s) => Boolean(s.name?.trim()))
      .filter((s) => {
        const k = s.name!.normalize('NFKC').trim().toLocaleLowerCase('pt-BR')
        if (seen.has(k)) return false
        seen.add(k)
        return true
      })
      .map((s) => ({ name: s.name!, source: 'live' as const, sourceId: s.id }))
    return [...list, ...extra]
  }, [data?.availableCharacters, overlayState.sources])

  async function selectCharacter(name: string): Promise<void> {
    setSelectedCharacter(name)
    try {
      await window.overlayAPI.configure({ playerName: name })
    } catch {
      // ignora erro se fora do Electron
    }
    await read()
  }

  async function read(): Promise<void> {
    setBusy(true)
    setError('')
    try {
      const result = await window.overlayAPI.characterStats()
      setData(result)
      setSelected(result.live?.id ?? result.saved[0]?.id ?? '')
      if (result.error) setError(result.error)
      else if (!result.live && !result.saved.length) {
        setError(
          'Nenhuma ficha recebida. Inicie a leitura nos overlays e entre no personagem. Uma troca de equipamento também pode fornecer parte dos atributos.',
        )
      }
    } catch {
      setError('Não foi possível consultar a ficha. Abra pelo aplicativo desktop atualizado.')
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    if (!readRequest) return
    sectionRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' })
    void read()
  }, [readRequest])

  // Atualiza automaticamente a leitura quando o overlay entra no estado 'live'
  const prevOverlayStatus = useRef(overlayState.status)
  useEffect(() => {
    if (prevOverlayStatus.current !== 'live' && overlayState.status === 'live') {
      void read()
    }
    prevOverlayStatus.current = overlayState.status
  }, [overlayState.status])

  const effectiveAttack: AttackFamily = preserveCriticalHeavy ? '' : attack

  // Preview em memória da build resultante antes de salvar
  const previewBuild = useMemo<Build | null>(() => {
    if (!snapshot) return null
    const base: Build = targetBuild ?? {
      id: '__preview__',
      name: `${snapshot.playerName} · ficha ${new Date(snapshot.observedAt * 1000).toLocaleDateString('pt-BR')}`,
      weaponCombo: '',
      stats: { ...DEFAULT_STATS },
      notes: '',
      importedAt: new Date().toISOString(),
    }
    return importCharacterSnapshot(base, snapshot, effectiveAttack, { speciesTarget })
  }, [snapshot, targetBuild, effectiveAttack, speciesTarget])

  // Build de referência para diff (se complementar, usa a própria targetBuild; se criar nova, usa compareRefId)
  const referenceBuild = targetBuild ?? (compareRefId ? builds[compareRefId] : undefined)

  const diffComparison = useMemo(() => {
    if (!previewBuild || !referenceBuild) return null
    return compareStatsForUpgrade(referenceBuild.stats, previewBuild.stats, {
      equalizeContext: !targetBuild,
    })
  }, [previewBuild, referenceBuild, targetBuild])

  const previewResult = useMemo(
    () => (previewBuild ? calcResult(previewBuild.stats, 0) : null),
    [previewBuild],
  )

  const filteredRows = useMemo(() => {
    const q = rawFilter.trim().toLowerCase()
    if (!q) return rows
    return rows.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        r.english.toLowerCase().includes(q) ||
        r.id.includes(q),
    )
  }, [rows, rawFilter])

  async function save(): Promise<void> {
    if (!snapshot) return
    setBusy(true)
    setError('')
    try {
      const base = target
        ? builds[target]
        : createEmpty(
            `${snapshot.playerName} · ficha ${new Date(snapshot.observedAt * 1000).toLocaleDateString('pt-BR')}`,
          )
      if (!base) throw Error('Build de destino não encontrada.')
      const equippedSlots = snapshot.equippedItemUids?.length
        ? mapUidsToEquippedSlots(snapshot.equippedItemUids)
        : undefined
      const build = importCharacterSnapshot(base, snapshot, effectiveAttack, { speciesTarget, equippedSlots })
      await saveBuild(build)
      setActive(build.id)
      onImported(build)
    } catch (err) {
      setError(String(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section
      ref={sectionRef}
      className="tl-panel"
      style={{ marginBottom: '1.25rem' }}
      aria-label="Importar atributos do jogo"
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ flex: 1, minWidth: 230 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <div className="tl-eyebrow">Importar do jogo · ficha por pacotes</div>
            <span
              className="tl-tag"
              style={{
                fontSize: 10,
                background: overlayState.status === 'live' ? 'rgba(61,214,140,0.14)' : 'rgba(240,150,90,0.14)',
                border: `1px solid ${overlayState.status === 'live' ? 'rgba(61,214,140,0.4)' : 'rgba(240,150,90,0.4)'}`,
                color: overlayState.status === 'live' ? '#3dd68c' : '#f0965a',
              }}
            >
              ● {overlayState.status === 'live' ? 'Overlay ativo' : overlayState.status === 'starting' ? 'Iniciando overlay…' : 'Overlay parado'}
            </span>
          </div>
          <p style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            Lê os atributos recebidos nos pacotes do personagem (incluindo Boss e Espécies quando presentes). Valores podem incluir buffs ativos.
          </p>
          <p role="note" style={{ fontSize: 12, color: 'var(--accent)', margin: '4px 0 0' }}>
            Para criar uma build atualizada, inicie o overlay e troque equipamento ou relogue com o personagem; a leitura receberá uma nova ficha automaticamente.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            className={overlayBusy ? 'tl-btn-ghost' : 'tl-btn'}
            onClick={() => overlayAct(() => (overlayBusy ? window.overlayAPI.stop() : window.overlayAPI.start()))}
            style={!overlayBusy ? { background: 'rgba(61,214,140,0.18)', borderColor: 'rgba(61,214,140,0.55)', color: '#3dd68c' } : undefined}
          >
            {overlayBusy ? '■ Parar overlay' : '▶ Iniciar overlay'}
          </button>
          <button className="tl-btn" disabled={busy} onClick={() => void read()}>
            {busy ? 'Lendo…' : 'Ler ficha do jogo'}
          </button>
        </div>
      </div>

      {!overlayBusy && (
        <div
          role="status"
          style={{
            marginTop: 10,
            padding: '0.5rem 0.75rem',
            borderRadius: 6,
            fontSize: 12,
            background: 'rgba(240, 150, 90, 0.1)',
            border: '1px solid rgba(240, 150, 90, 0.35)',
            color: 'var(--text-soft)',
          }}
        >
          <strong>Leitura do overlay parada:</strong> enquanto estiver parada, apenas capturas salvas antigas aparecem abaixo. Clique em{' '}
          <strong style={{ color: '#3dd68c' }}>▶ Iniciar overlay</strong> para capturar a ficha atual do jogo.
        </div>
      )}

      {/* Guia rápido de como forçar o envio do pacote de ficha + equipamentos */}
      <details
        style={{
          marginTop: 10,
          padding: '0.48rem 0.75rem',
          borderRadius: 6,
          fontSize: 12,
          background: 'rgba(212, 175, 55, 0.06)',
          border: '1px solid rgba(212, 175, 55, 0.25)',
          color: 'var(--text-soft)',
        }}
      >
        <summary style={{ cursor: 'pointer', fontWeight: 600, color: '#f0cc55', userSelect: 'none' }}>
          💡 Como forçar a leitura exata da ficha e das 14 peças equipadas
        </summary>
        <ol style={{ margin: '0.45rem 0 0.15rem 1.15rem', padding: 0, lineHeight: 1.55, display: 'flex', flexDirection: 'column', gap: 3 }}>
          <li>
            <strong>Atualizar atributos na hora:</strong> fique na build e postura exata que deseja importar (atenção a posturas/buffs como <em>Eclipse de Sangue</em>, que alteram Dano Base e Defesa) e <strong>desequipe + reequipe 1 peça rápida</strong> (ex.: um anel) para forçar o servidor a enviar um novo pacote.
          </li>
          <li>
            <strong>Capturar todas as peças equipadas:</strong> com o overlay ativo, <strong>troque de preset de build e volte</strong> (ou troque de mapa/relogue) para o servidor enviar os IDs de equipamento.
          </li>
          <li>
            <strong>Conferir horário:</strong> clique em <strong>Ler ficha do jogo</strong> e confirme se o horário no campo <em>Leitura</em> atualizou para o momento atual antes de salvar.
          </li>
        </ol>
      </details>

      {(overlayState.status === 'starting' || overlayState.status === 'error') && overlayState.message && (
        <div
          role="status"
          style={{
            marginTop: 10,
            padding: '0.5rem 0.75rem',
            borderRadius: 6,
            fontSize: 12,
            background:
              overlayState.status === 'error'
                ? 'rgba(242, 95, 92, 0.12)'
                : 'rgba(212, 175, 55, 0.1)',
            border: `1px solid ${
              overlayState.status === 'error'
                ? 'rgba(242, 95, 92, 0.4)'
                : 'rgba(212, 175, 55, 0.38)'
            }`,
            color: 'var(--text-soft)',
          }}
        >
          <strong style={{ color: overlayState.status === 'error' ? '#f25f5c' : '#f0cc55' }}>
            {overlayState.status === 'error' ? 'Erro na captura:' : 'Diagnóstico da captura:'}
          </strong>{' '}
          {overlayState.message}
          {overlayState.message.toLowerCase().includes('fora do túnel') && (
            <div style={{ marginTop: 4, color: 'var(--text-muted)' }}>
              Ative a rota do Throne and Liberty no ExitLag e reinicie o jogo para o túnel local conectar.
            </div>
          )}
        </div>
      )}

      {error && (
        <p role="alert" style={{ fontSize: 12, color: '#f25f5c', marginTop: 8 }}>
          {error}
        </p>
      )}

      {data && !data.live && Boolean(data.pending?.length) && (
        <div
          role="status"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            flexWrap: 'wrap',
            fontSize: 12,
            color: 'var(--text-muted)',
            marginTop: 10,
            padding: '0.6rem 0.8rem',
            borderRadius: 6,
            background: 'rgba(212, 175, 55, 0.06)',
            border: '1px solid var(--border-gold)',
          }}
        >
          <span style={{ flex: 1, minWidth: 260 }}>
            A coleta recebeu atributos nesta sessão:{' '}
            {data.pending!
              .map(
                (row) =>
                  `${row.fields} status em ${row.connectionId} (${new Date(row.observedAt * 1000).toLocaleTimeString('pt-BR')})`,
              )
              .join('; ')}
            . Falta vincular esses dados ao perfil nominal do personagem para importar com segurança.
          </span>
          {availableCharacters.length > 0 && (
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--text-soft)', flexShrink: 0 }}>
              <span style={{ fontWeight: 600 }}>Vincular personagem:</span>
              <select
                className="tl-input"
                aria-label="Vincular personagem à leitura pendente"
                value={selectedCharacter || overlayState.config.playerName || ''}
                onChange={(event) => void selectCharacter(event.target.value)}
                style={{ minWidth: 200 }}
              >
                <option value="">Escolha o personagem…</option>
                {availableCharacters.map((char) => (
                  <option key={`pending:${char.source}:${char.name}`} value={char.name}>
                    {char.name} ({char.source === 'live' ? 'ao vivo' : 'salvo'})
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      )}

      {data && !data.live && snapshot && (
        <p role="status" style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 8 }}>
          A ficha atual ainda não foi identificada. A leitura selecionada é uma captura salva de{' '}
          {new Date(snapshot.observedAt * 1000).toLocaleString('pt-BR')}.
        </p>
      )}

      {availableCharacters.length > 0 && !(data && !data.live && Boolean(data.pending?.length)) && (
        <div style={{ marginTop: 10, display: 'flex', alignItems: 'end', gap: 10, flexWrap: 'wrap' }}>
          <label style={{ minWidth: 230, fontSize: 12, color: 'var(--text-soft)' }}>
            Personagem disponível
            <select
              className="tl-input"
              aria-label="Personagem disponível"
              value={selectedCharacter || overlayState.config.playerName || ''}
              onChange={(event) => void selectCharacter(event.target.value)}
              style={{ marginTop: 4 }}
            >
              <option value="">Todos os personagens</option>
              {availableCharacters.map((char) => (
                <option key={`${char.source}:${char.name}`} value={char.name}>
                  {char.name} ({char.source === 'live' ? 'ao vivo' : 'salvo'})
                </option>
              ))}
            </select>
          </label>
          <span style={{ fontSize: 11, color: 'var(--text-muted)', paddingBottom: 6 }}>
            Escolher seu personagem vincula automaticamente a leitura atual da sessão.
          </span>
        </div>
      )}

      {snapshot && (
        <div style={{ borderTop: '1px solid var(--border)', paddingTop: 12, marginTop: 12 }}>
          {/* Linha 1: Leitura + Destino */}
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <label style={{ flex: 1, minWidth: 220, fontSize: 12, color: 'var(--text-soft)' }}>
              Leitura
              <select
                className="tl-input"
                aria-label="Leitura da ficha"
                value={snapshot.id}
                onChange={(event) => setSelected(event.target.value)}
                style={{ marginTop: 4 }}
              >
                {snapshots.map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.id === data?.live?.id ? 'Atual' : 'Captura salva'} · {row.playerName} ·{' '}
                    {new Date(row.observedAt * 1000).toLocaleString('pt-BR')}
                  </option>
                ))}
              </select>
            </label>

            <label style={{ minWidth: 220, fontSize: 12, color: 'var(--text-soft)' }}>
              Destino
              <select
                className="tl-input"
                aria-label="Destino da ficha"
                value={target}
                onChange={(event) => setTarget(event.target.value)}
                style={{ marginTop: 4 }}
              >
                <option value="">Criar nova build</option>
                {buildList.map((build) => (
                  <option key={build.id} value={build.id}>
                    {build.name}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {/* Linha 2: Família ofensiva + Espécie alvo + Manter crítico/pesado */}
          <div style={{ display: 'flex', alignItems: 'end', gap: 12, flexWrap: 'wrap', marginTop: 10 }}>
            <label style={{ minWidth: 220, fontSize: 12, color: 'var(--text-soft)' }}>
              Família ofensiva da calculadora
              <select
                className="tl-input"
                aria-label="Família ofensiva da calculadora"
                value={attack}
                disabled={Boolean(target && preserveCriticalHeavy)}
                onChange={(event) => setAttack(event.target.value as AttackFamily)}
                style={{ marginTop: 4 }}
              >
                <option value="" disabled>
                  Escolha a família
                </option>
                {(['melee', 'ranged', 'magic'] as const).map((fam) => (
                  <option key={fam} value={fam}>
                    {ATTACK_LABELS[fam]}
                    {suggestedAttack === fam ? ' (sugerido pela ficha)' : ''}
                  </option>
                ))}
              </select>
            </label>

            {speciesOptions.length > 0 && (
              <label style={{ minWidth: 230, fontSize: 12, color: 'var(--text-soft)' }}>
                Ampliação por espécie (Species Boost)
                <select
                  className="tl-input"
                  aria-label="Ampliação por espécie"
                  value={speciesTarget}
                  onChange={(event) => setSpeciesTarget(event.target.value as SpeciesTarget)}
                  style={{ marginTop: 4 }}
                >
                  <option value="">Manter valor atual da build</option>
                  {speciesOptions.map((opt) => (
                    <option key={opt.key} value={opt.key}>
                      {opt.label} ({opt.display})
                    </option>
                  ))}
                </select>
              </label>
            )}

            {targetBuild && (
              <label
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 5,
                  maxWidth: 330,
                  fontSize: 12,
                  color: 'var(--text-soft)',
                }}
              >
                <span>
                  <input
                    type="checkbox"
                    checked={preserveCriticalHeavy}
                    onChange={(event) => setPreserveCriticalHeavy(event.target.checked)}
                  />{' '}
                  Manter crítico, pesado e boss atuais
                </span>
                <small style={{ color: 'var(--text-muted)' }}>
                  Não substitui os campos de crítico, pesado e boss já salvos nesta build.
                </small>
              </label>
            )}
          </div>

          <p style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 10 }}>
            {rows.length} status observados · {rows.filter((row) => row.mapped).length} com rótulos do catálogo.
            Campos ausentes não serão zerados.{' '}
            {targetBuild && preserveCriticalHeavy
              ? 'Crítico, pesado e boss existentes serão mantidos.'
              : 'A família escolhida preenche crítico, pesado e bônus contra chefe (quando presentes no pacote).'}
          </p>

          {/* ── Preview de Impacto & Diff antes de salvar ─────────────────── */}
          {previewBuild && (
            <div
              style={{
                marginTop: 12,
                padding: '0.85rem 1rem',
                borderRadius: 8,
                border: '1px solid var(--border-gold)',
                background: 'rgba(212, 175, 55, 0.04)',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 8,
                  marginBottom: 10,
                }}
              >
                <div className="tl-eyebrow">
                  {targetBuild
                    ? `Preview do impacto em "${targetBuild.name}"`
                    : 'Preview de impacto antes de salvar'}
                </div>

                {!targetBuild && buildList.length > 0 && (
                  <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: 'var(--text-soft)' }}>
                    Comparar contra:
                    <select
                      className="tl-input"
                      aria-label="Comparar ficha contra build existente"
                      value={compareRefId}
                      onChange={(e) => setCompareRefId(e.target.value)}
                      style={{ fontSize: 11, padding: '2px 8px', minWidth: 160 }}
                    >
                      <option value="">Sem comparação</option>
                      {buildList.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>

              {diffComparison && referenceBuild ? (
                <>
                  {/* KPIs Antes → Depois */}
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))',
                      gap: '0.6rem',
                      marginBottom: diffComparison.statDiffs.length > 0 ? 10 : 0,
                    }}
                  >
                    {[
                      {
                        label: 'DPS Real (c/ CDR & AS)',
                        before: diffComparison.baseResult.trueDps,
                        after: diffComparison.candidateResult.trueDps,
                        pct: diffComparison.trueDpsDeltaPct,
                      },
                      {
                        label: 'Dano por Cast',
                        before: diffComparison.baseResult.avgDamage,
                        after: diffComparison.candidateResult.avgDamage,
                        pct: diffComparison.avgDamageDeltaPct,
                      },
                      {
                        label: 'Dano em 60s',
                        before: diffComparison.baseResult.totalDmg60s,
                        after: diffComparison.candidateResult.totalDmg60s,
                        pct: diffComparison.dmg60sDeltaPct,
                      },
                    ].map((kpi) => {
                      const cls =
                        kpi.pct > 0.1 ? 'tl-gain-pos' : kpi.pct < -0.1 ? 'tl-gain-neg' : 'tl-gain-neu'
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
                          <div style={{ fontSize: 10, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                            {kpi.label}
                          </div>
                          <div
                            className="font-mono"
                            style={{ fontSize: '0.92rem', fontWeight: 700, color: '#e2e4ec', marginTop: 2 }}
                          >
                            {fmt(kpi.after)}
                          </div>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11, marginTop: 2 }}>
                            <span style={{ color: 'var(--text-muted)' }}>antes {fmt(kpi.before)}</span>
                            <span className={cls} style={{ fontWeight: 700 }}>
                              {fmtSignedPct(kpi.pct)}
                            </span>
                          </div>
                        </div>
                      )
                    })}
                  </div>

                  {/* Tabela de alterações de stats da calculadora */}
                  {diffComparison.statDiffs.length > 0 ? (
                    <div style={{ maxHeight: 210, overflowY: 'auto' }}>
                      <table style={{ width: '100%', fontSize: 12, borderCollapse: 'collapse' }}>
                        <thead>
                          <tr style={{ color: 'var(--text-muted)', borderBottom: '1px solid var(--border)' }}>
                            <th style={{ textAlign: 'left', padding: '4px 0' }}>Atributo alterado</th>
                            <th style={{ textAlign: 'right', padding: '4px 6px' }}>Atual</th>
                            <th style={{ textAlign: 'right', padding: '4px 6px' }}>Ficha</th>
                            <th style={{ textAlign: 'right', padding: '4px 6px' }}>Diferença</th>
                            <th style={{ textAlign: 'right', padding: '4px 0' }}>Impacto isolado</th>
                          </tr>
                        </thead>
                        <tbody>
                          {diffComparison.statDiffs.map((row) => {
                            const positive = row.delta > 0
                            const color = positive ? '#3dd68c' : '#f25f5c'
                            return (
                              <tr key={row.key} style={{ borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
                                <td style={{ padding: '4px 0', color: 'var(--text)' }}>{row.label}</td>
                                <td className="font-mono" style={{ textAlign: 'right', padding: '4px 6px', color: 'var(--text-muted)' }}>
                                  {fmtDec(row.before, Number.isInteger(row.before) ? 0 : 1)}
                                  {row.unit}
                                </td>
                                <td className="font-mono" style={{ textAlign: 'right', padding: '4px 6px', color: '#e2e4ec', fontWeight: 600 }}>
                                  {fmtDec(row.after, Number.isInteger(row.after) ? 0 : 1)}
                                  {row.unit}
                                </td>
                                <td className="font-mono" style={{ textAlign: 'right', padding: '4px 6px', color, fontWeight: 600 }}>
                                  {fmtSigned(row.delta, row.unit)}
                                </td>
                                <td className="font-mono" style={{ textAlign: 'right', padding: '4px 0', color: row.isolatedTrueDpsPct >= 0 ? '#3dd68c' : '#f25f5c' }}>
                                  {fmtSignedPct(row.isolatedTrueDpsPct)}
                                </td>
                              </tr>
                            )
                          })}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                      Nenhuma alteração nos atributos ofensivos da calculadora em relação a "{referenceBuild.name}".
                    </div>
                  )}
                </>
              ) : (
                previewResult && (
                  <div style={{ display: 'flex', gap: '1.25rem', flexWrap: 'wrap', fontSize: 12 }}>
                    <span>
                      <strong style={{ color: '#f0cc55' }}>DPS Real:</strong>{' '}
                      <span className="font-mono">{fmt(previewResult.trueDps)}</span>
                    </span>
                    <span>
                      <strong style={{ color: 'var(--text-soft)' }}>Dano/Cast:</strong>{' '}
                      <span className="font-mono">{fmt(previewResult.avgDamage)}</span>
                    </span>
                    <span>
                      <strong style={{ color: 'var(--text-soft)' }}>Arma:</strong>{' '}
                      <span className="font-mono">
                        {previewBuild.stats.minWeaponDmg} ~ {previewBuild.stats.maxWeaponDmg}
                      </span>
                    </span>
                    <span>
                      <strong style={{ color: 'var(--text-soft)' }}>Crit:</strong>{' '}
                      <span className="font-mono">
                        {previewBuild.stats.critHitChance}
                        {previewBuild.stats.bossCritChance > 0 ? ` (+${previewBuild.stats.bossCritChance} boss)` : ''}
                      </span>
                    </span>
                    <span>
                      <strong style={{ color: 'var(--text-soft)' }}>Heavy:</strong>{' '}
                      <span className="font-mono">
                        {previewBuild.stats.heavyAttackChance}
                        {previewBuild.stats.bossHeavyChance > 0 ? ` (+${previewBuild.stats.bossHeavyChance} boss)` : ''}
                      </span>
                    </span>
                  </div>
                )
              )}
            </div>
          )}

          {/* Lista completa dos pacotes recebidos com busca */}
          <details style={{ marginTop: 10 }}>
            <summary style={{ cursor: 'pointer', fontSize: 12, color: 'var(--text-soft)' }}>
              Conferir valores recebidos ({rows.length})
            </summary>
            <div style={{ marginTop: 8 }}>
              <input
                type="text"
                className="tl-input"
                placeholder="Filtrar status por nome ou ID..."
                value={rawFilter}
                onChange={(e) => setRawFilter(e.target.value)}
                style={{ width: '100%', maxWidth: 320, marginBottom: 8, fontSize: 12 }}
              />
              <div style={{ maxHeight: 280, overflow: 'auto' }}>
                <table style={{ width: '100%', fontSize: 12 }}>
                  <thead>
                    <tr>
                      <th style={{ textAlign: 'left' }}>Status</th>
                      <th>Valor</th>
                      <th>ID</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredRows.map((row) => (
                      <tr key={row.id}>
                        <td>{row.name}</td>
                        <td style={{ textAlign: 'center' }}>{row.display}</td>
                        <td style={{ textAlign: 'center' }}>{row.id}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </details>

          <button
            className="tl-btn"
            disabled={busy || (!target && !attack)}
            onClick={() => void save()}
            style={{ marginTop: 12 }}
          >
            {target ? 'Complementar build com a ficha' : 'Criar build com a ficha'}
          </button>
        </div>
      )}
    </section>
  )
}

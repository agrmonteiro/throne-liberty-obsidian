import React, { useEffect, useMemo, useState } from 'react'
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell } from 'recharts'
import { useBuilds } from '../store/useBuilds'
import { useCharacters } from '../store/useCharacters'
import { useOverlay } from '../hooks/useOverlay'
import { critChanceFromStat, heavyChanceFromStat } from '../engine/calculator'
import { calcBuildDpsV3 } from '../engine/rotationProfile'
import { hasCustomBaseLayer } from '../engine/characterLayers'
import { syncAccountFromLogin } from '../engine/accountSync'
import { useT } from '../i18n/useT'
import { NpcapSetupAssistant } from '../components/NpcapSetupAssistant'
import { BuildCoachPanel } from '../components/BuildCoachPanel'
import { TOOLTIP_CONTENT, TOOLTIP_LABEL, TOOLTIP_ITEM } from '../styles/chartStyles'
import { fmt, fmtP } from '../engine/fmt'

const COLORS = ['#d4af37', '#7c5cfc', '#00d4ff', '#3dd68c', '#f25f5c', '#f0965a']

type Page =
  | 'dashboard'
  | 'character'
  | 'bisoptimizer'
  | 'calculator'
  | 'comparator'
  | 'sensitivity'
  | 'builds'
  | 'logreader'
  | 'rotation'
  | 'macro'
  | 'combatlab'
  | 'overlays'
  | 'entities'
  | 'settings'
  | 'pullranking'

interface Props {
  onNavigate?: (page: Page) => void
}

const HEROIC_SYM_TO_KEY: Record<string, string> = {
  kSTR: 'attrSTR',
  kDEX: 'attrDEX',
  kINT: 'attrWIS',
  kPER: 'attrPER',
  kCON: 'attrCON',
  kAttackSpeedModifier: 'attackSpeedPct',
  kSkillCooldownModifier: 'cdrPct',
  kSkillPowerAmplification: 'skillDmgBoost',
  kDamageReductionPenetration: 'bonusDmg',
  kCriticalDamageDealtModifier: 'critDmgPct',
  kDoubleDamageDealtModifier: 'heavyAttackDmgComp',
  kAllCriticalAttack: 'critHitChance',
  kMeleeCriticalAttack: 'critHitChance',
  kRangeCriticalAttack: 'critHitChance',
  kMagicCriticalAttack: 'critHitChance',
  kBossAllCriticalAttack: 'bossCritChance',
  kAllDoubleAttack: 'heavyAttackChance',
  kMeleeDoubleAttack: 'heavyAttackChance',
  kRangeDoubleAttack: 'heavyAttackChance',
  kMagicDoubleAttack: 'heavyAttackChance',
  kBossAllDoubleAttack: 'bossHeavyChance',
  kHpMax: 'maxHealth',
  kDamageReduction: 'damageReduction',
  kSkillPowerResistance: 'skillDamageResist',
}

const TOOLS: Array<{ icon: string; name: string; what: string; when: string; page: Page }> = [
  { icon: '👤', name: 'Personagem & Arsenal', what: 'Centraliza sua conta: Base zerada, Maestrias, Artefatos, Runas e todas as peças com Traits e Rolls Heroicos.', when: 'Sempre que logar e sincronizar novos itens ou presets', page: 'character' },
  { icon: '🎯', name: 'Otimizador BiS', what: 'Calcula o Top 3 combinações ótimas sobre o seu Arsenal ou todos os itens do jogo, respeitando metas e Núcleos.', when: 'Para descobrir upgrades reais e planejar sua build', page: 'bisoptimizer' },
  { icon: '⚖',  name: 'Comparador', what: 'Compara até 6 builds lado a lado na mesma régua de DPS Real (c/ CDR e Vel. Ataque) e simula trocas.', when: 'Antes de trocar peças ou gastar recursos', page: 'comparator' },
  { icon: '📁', name: 'Builds', what: 'Salve, edite ou importe sua ficha real do jogo diretamente do Overlay.', when: 'Para manter sua ficha real atualizada como régua', page: 'builds' },
  { icon: '⚔',  name: 'Calculadora PvE', what: 'Simula dano médio, crítico, ataque pesado e ciclo de skill com transparência total da fórmula.', when: 'Para testar o impacto de cada stat individual', page: 'calculator' },
  { icon: '🏆', name: 'Ranking de Pulls', what: 'Histórico dos seus melhores encontros e pulls capturados ao vivo pelo Overlay.', when: 'Para validar o ganho da build em combate real', page: 'pullranking' },
]

export function Dashboard({ onNavigate }: Props): React.ReactElement {
  const { builds, activeBuildId, setActive } = useBuilds()
  const {
    characters,
    activeCharacterId,
    loadFromDisk: loadChars,
  } = useCharacters()
  const { state: overlayState, act: overlayAct } = useOverlay()
  const overlayBusy = ['live', 'starting', 'replay'].includes(overlayState.status)
  const t = useT()

  useEffect(() => {
    void loadChars(builds)
  }, [])

  const charList = useMemo(() => Object.values(characters), [characters])
  const activeChar = activeCharacterId ? characters[activeCharacterId] ?? charList[0] ?? null : charList[0] ?? null
  const totalOwned = activeChar ? Object.keys(activeChar.ownedEquipment).length : 0
  const baseOk = hasCustomBaseLayer(activeChar?.baseLayer)
  const masteryCount = activeChar?.masteryPresets?.length ?? 0
  const artifactCount = activeChar?.artifactPresets?.length ?? 0
  const runeCount = activeChar?.runePresets?.length ?? 0

  const buildList = useMemo(() => Object.values(builds), [builds])
  const isEmpty = buildList.length === 0

  const [showTools, setShowTools] = useState(isEmpty)
  const [syncing, setSyncing] = useState(false)
  const [syncMsg, setSyncMsg] = useState<string | null>(null)

  const dpsData = useMemo(
    () =>
      buildList
        .map((b) => ({ name: b.name.slice(0, 22), dps: calcBuildDpsV3(b), id: b.id }))
        .sort((a, b) => b.dps - a.dps),
    [buildList],
  )

  const best = dpsData[0]
  const active = activeBuildId ? builds[activeBuildId] : null
  const activeDps = active ? calcBuildDpsV3(active) : 0
  const activeCrit = active ? critChanceFromStat(active.stats.critHitChance + (active.stats.bossCritChance || 0), active.stats.targetEndurance) * 100 : 0
  const activeHeavy = active ? heavyChanceFromStat(active.stats.heavyAttackChance + (active.stats.bossHeavyChance || 0)) * 100 : 0

  const go = (page: Page) => onNavigate?.(page)

  async function handleQuickSyncAccount() {
    setSyncing(true)
    setSyncMsg(null)
    try {
      const summary = await syncAccountFromLogin()
      if (!summary) {
        setSyncMsg('Nenhum dado de login capturado. Com o Overlay ligado (Passo 1), volte à seleção de personagem e entre no jogo de novo (relogar).')
        return
      }
      const prefix = summary.createdNew
        ? `✨ Novo personagem "${summary.characterName}" criado e sincronizado!`
        : `✅ Conta de "${summary.characterName}" sincronizada!`
      setSyncMsg(
        `${prefix} Perfis: ${summary.combatProfilesCount} · Conjuntos Equip/Artefatos: ${summary.equipSetsCount} · Arsenal: ${summary.arsenalTotal} (${summary.enrichedItems} c/ Traits/Heroicos) · Maestrias: ${summary.masteryCount} · Runas: ${summary.runeCount}.`,
      )
    } finally {
      setSyncing(false)
    }
  }

  return (
    <div style={{ padding: '0 1.75rem 2rem', overflowY: 'auto', height: '100%' }}>
      {/* Hero */}
      <div className="tl-hero">
        <h1>{t('dashboard.title')}</h1>
        <p>Fluxo em 1 clique: ligue o Overlay, logue no personagem e sincronize toda a conta (Arsenal, Rolls Heroicos, Traits, Maestrias e Runas).</p>
      </div>

      {/* ── Faixa de Comando Rápido (Sempre visível: 3 passos reais) ──────── */}
      <div className="tl-panel" style={{ borderColor: 'var(--border-gold)', marginBottom: '1rem', padding: '0.95rem 1.1rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 10 }}>
          <div>
            <div style={{ fontFamily: 'Noto Serif, serif', color: '#f0cc55', fontSize: '1rem', fontWeight: 700 }}>
              ⚡ Comando Rápido · {activeChar ? activeChar.name : 'Personagem'}
            </div>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-soft)', marginTop: 2 }}>
              Abra o app → ligue o Overlay → entre no personagem → clique em <strong>Sincronizar Conta</strong>.
            </div>
          </div>

          {/* Camadas do Personagem (0..3 + Arsenal) */}
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            {([
              { label: '0·Base', ok: baseOk, detail: baseOk ? '✓' : 'Pendente' },
              { label: '1·Maestrias', ok: masteryCount > 0, detail: masteryCount > 0 ? `${masteryCount}` : '0' },
              { label: '2·Artefatos', ok: artifactCount > 0, detail: artifactCount > 0 ? `${artifactCount}` : '0' },
              { label: '3·Runas', ok: runeCount > 0, detail: runeCount > 0 ? `${runeCount}` : '0' },
              { label: 'Arsenal', ok: totalOwned > 0, detail: `${totalOwned}` },
            ] as const).map((pill) => (
              <button
                key={pill.label}
                onClick={() => go('character')}
                className="font-mono"
                title="Abrir tela de Personagem & Camadas"
                style={{
                  fontSize: '0.68rem',
                  fontWeight: 700,
                  padding: '3px 8px',
                  borderRadius: 6,
                  cursor: 'pointer',
                  background: pill.ok ? 'rgba(61,214,140,0.12)' : 'rgba(255,255,255,0.04)',
                  border: `1px solid ${pill.ok ? 'rgba(61,214,140,0.4)' : 'rgba(255,255,255,0.1)'}`,
                  color: pill.ok ? '#3dd68c' : 'var(--text-muted)',
                }}
              >
                {pill.label}: {pill.detail}
              </button>
            ))}
          </div>
        </div>

        <NpcapSetupAssistant hideWhenReady />

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '0.75rem' }}>
          {/* Passo 1: Overlay */}
          {(() => {
            const st = overlayState.status
            const isConnecting = st === 'starting' && /conectando|abrindo/i.test(overlayState.message || '')
            const badgeText =
              st === 'live'
                ? 'Conectado ao TL'
                : st === 'starting'
                  ? (isConnecting ? 'Iniciando…' : 'Aguardando jogo')
                  : st === 'error'
                    ? 'Erro'
                    : 'Parado'
            const badgeColor =
              st === 'live'
                ? '#3dd68c'
                : st === 'starting'
                  ? '#60a5fa'
                  : st === 'error'
                    ? '#f87171'
                    : '#f0965a'
            const badgeBg =
              st === 'live'
                ? 'rgba(61,214,140,0.14)'
                : st === 'starting'
                  ? 'rgba(96,165,250,0.14)'
                  : st === 'error'
                    ? 'rgba(248,113,113,0.14)'
                    : 'rgba(240,150,90,0.14)'
            const badgeBorder =
              st === 'live'
                ? 'rgba(61,214,140,0.4)'
                : st === 'starting'
                  ? 'rgba(96,165,250,0.4)'
                  : st === 'error'
                    ? 'rgba(248,113,113,0.4)'
                    : 'rgba(240,150,90,0.4)'
            return (
              <div style={{ padding: '0.75rem 0.9rem', borderRadius: 8, background: 'rgba(255,255,255,0.025)', border: '1px solid rgba(255,255,255,0.08)', display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                  <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#e2e4ec' }}>1. Captura do Overlay</span>
                  <span
                    className="tl-tag"
                    style={{
                      fontSize: '0.65rem',
                      background: badgeBg,
                      border: `1px solid ${badgeBorder}`,
                      color: badgeColor,
                    }}
                  >
                    ● {badgeText}
                  </span>
                </div>
                <div style={{ fontSize: '0.72rem', color: st === 'error' ? '#fca5a5' : st === 'starting' ? '#93c5fd' : 'var(--text-muted)', lineHeight: 1.4 }}>
                  {(st === 'starting' || st === 'live' || st === 'error') && overlayState.message
                    ? overlayState.message
                    : 'Mantenha o Overlay ligado ao entrar no personagem para ler inventário, traits, maestrias e runas.'}
                </div>
                <div style={{ display: 'flex', gap: 6, marginTop: 'auto' }}>
                  <button
                    className={overlayBusy ? 'tl-btn-ghost' : 'tl-btn'}
                    onClick={() => overlayAct(() => (overlayBusy ? window.overlayAPI.stop() : window.overlayAPI.start()))}
                    style={!overlayBusy ? { flex: 1, background: 'rgba(61,214,140,0.18)', borderColor: 'rgba(61,214,140,0.55)', color: '#3dd68c', fontSize: '0.75rem', padding: '0.35rem 0.7rem' } : { flex: 1, fontSize: '0.75rem', padding: '0.35rem 0.7rem' }}
                  >
                    {overlayBusy ? '■ Parar Overlay' : '▶ Ligar Overlay'}
                  </button>
                  <button className="tl-btn-ghost" onClick={() => go('overlays')} style={{ fontSize: '0.72rem', padding: '0.35rem 0.6rem' }}>
                    Abrir →
                  </button>
                </div>
              </div>
            )
          })()}

          {/* Passo 2: Sincronizar Conta (1 Clique) */}
          <div style={{ padding: '0.75rem 0.9rem', borderRadius: 8, background: 'rgba(61,214,140,0.05)', border: '1px solid rgba(61,214,140,0.3)', display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
              <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#3dd68c' }}>2. Sincronizar Conta (1 Clique)</span>
              <span className="font-mono" style={{ fontSize: '0.66rem', color: '#86efac' }}>
                {totalOwned} peças
              </span>
            </div>
            <div style={{ fontSize: '0.72rem', color: 'var(--text-soft)', lineHeight: 1.4 }}>
              Importa do último login: <strong>Arsenal + Rolls Heroicos + Traits + Maestrias + Runas & Sinergias</strong>.
            </div>
            <div style={{ display: 'flex', gap: 6, marginTop: 'auto' }}>
              <button
                className="tl-btn"
                disabled={syncing}
                onClick={() => void handleQuickSyncAccount()}
                style={{ flex: 1, background: 'linear-gradient(135deg, #22c55e, #3dd68c)', color: '#08130d', fontWeight: 800, fontSize: '0.76rem', padding: '0.38rem 0.75rem' }}
              >
                {syncing ? '⏳ Sincronizando...' : '🚀 Sincronizar Conta (Login)'}
              </button>
              <button className="tl-btn-ghost" onClick={() => go('character')} style={{ fontSize: '0.72rem', padding: '0.35rem 0.6rem' }}>
                👤 Abrir
              </button>
            </div>
          </div>

          {/* Passo 3: Otimizar & Comparar */}
          <div style={{ padding: '0.75rem 0.9rem', borderRadius: 8, background: 'rgba(212,175,55,0.05)', border: '1px solid rgba(212,175,55,0.3)', display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#f0cc55' }}>3. Otimizar & Comparar</div>
            <div style={{ fontSize: '0.72rem', color: 'var(--text-soft)', lineHeight: 1.4 }}>
              Rode o <strong>Otimizador BiS</strong> sobre o seu Arsenal ou compare builds na mesma régua no <strong>Comparador</strong>.
            </div>
            <div style={{ display: 'flex', gap: 6, marginTop: 'auto' }}>
              <button
                className="tl-btn"
                onClick={() => go('bisoptimizer')}
                style={{ flex: 1, background: 'linear-gradient(135deg, #d4af37, #f0cc55)', color: '#11131a', fontWeight: 800, fontSize: '0.75rem', padding: '0.38rem 0.7rem' }}
              >
                🎯 Otimizador BiS
              </button>
              <button className="tl-btn-ghost" onClick={() => go('comparator')} style={{ fontSize: '0.74rem', padding: '0.35rem 0.65rem' }}>
                ⚖ Comparador
              </button>
            </div>
          </div>
        </div>

        {syncMsg && (
          <div style={{ marginTop: 10, padding: '0.45rem 0.75rem', borderRadius: 6, fontSize: '0.75rem', background: 'rgba(61,214,140,0.1)', border: '1px solid rgba(61,214,140,0.35)', color: '#86efac' }}>
            {syncMsg}
          </div>
        )}
      </div>

      {/* Coach de Build (Semáforo + Top 3 Vitórias Rápidas + Onboarding guiado) */}
      <div style={{ marginBottom: '1.15rem' }}>
        <BuildCoachPanel activeBuild={active} activeChar={activeChar} onNavigate={go} />
      </div>

      {/* KPIs + Gráfico + Build Ativa */}
      {!isEmpty && (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))', gap: '0.75rem', marginBottom: '1.15rem' }}>
            {[
              { label: t('dashboard.kpi.savedBuilds'), value: buildList.length.toString(), color: '#7c5cfc' },
              { label: 'Melhor DPS Real', value: best ? fmt(best.dps) : '—', color: '#f0cc55' },
              { label: t('dashboard.kpi.critActive'), value: fmtP(activeCrit), color: '#d4af37' },
              { label: t('dashboard.kpi.heavyActive'), value: fmtP(activeHeavy), color: '#c084fc' },
              { label: 'DPS Real (Ativa)', value: activeDps > 0 ? fmt(activeDps) : '—', color: '#3dd68c' },
            ].map((k) => (
              <div key={k.label} className="tl-stat-card">
                <div className="tl-eyebrow" style={{ marginBottom: 6 }}>{k.label}</div>
                <div className="font-mono" style={{ fontSize: '1.25rem', fontWeight: 700, color: k.color }}>{k.value}</div>
              </div>
            ))}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 280px', gap: '1rem' }}>
            <div className="tl-panel">
              <div className="tl-eyebrow" style={{ marginBottom: 8 }}>DPS Real por Build (c/ CDR & Vel. Ataque)</div>
              <ResponsiveContainer width="100%" height={Math.max(160, dpsData.length * 42)}>
                <BarChart data={dpsData} layout="vertical" margin={{ left: 8, right: 84 }}>
                  <XAxis type="number" tick={{ fontSize: 10, fontFamily: 'JetBrains Mono, monospace', fill: '#7a8099' }} />
                  <YAxis type="category" dataKey="name" tick={{ fontSize: 11, fill: '#e2e4ec' }} width={140} />
                  <Tooltip
                    formatter={(v: number) => [fmt(v), 'DPS Real (/s)']}
                    contentStyle={TOOLTIP_CONTENT}
                    labelStyle={TOOLTIP_LABEL}
                    itemStyle={TOOLTIP_ITEM}
                  />
                  <Bar dataKey="dps" radius={[0, 4, 4, 0]} label={{ position: 'right', fontSize: 10, fontFamily: 'JetBrains Mono, monospace', fill: '#a8b5d4', formatter: (v: number) => fmt(v) }}>
                    {dpsData.map((entry, i) => (
                      <Cell key={entry.id} fill={i === 0 ? '#d4af37' : COLORS[i % COLORS.length]} opacity={0.85} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>

            <div className="tl-panel" style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
              <div className="tl-eyebrow">{t('dashboard.activeBuild')}</div>
              {active ? (
                <>
                  <div style={{ fontFamily: 'Noto Serif, serif', color: '#f0cc55', fontSize: '0.98rem', fontWeight: 700, lineHeight: 1.25 }}>
                    {active.name}
                  </div>
                  {active.weaponCombo && (
                    <span className="tl-tag tl-tag-violet" style={{ alignSelf: 'flex-start' }}>{active.weaponCombo}</span>
                  )}
                  <hr className="tl-divider" />
                  {[
                    { label: 'DPS Real (/s)',  value: fmt(activeDps),        color: '#f0cc55' },
                    { label: 'Crit Efetivo',   value: fmtP(activeCrit),      color: '#d4af37' },
                    { label: 'Heavy Efetivo',  value: fmtP(activeHeavy),     color: '#c084fc' },
                    { label: 'Skill Boost',    value: active.stats.skillDmgBoost.toString(), color: '#00d4ff' },
                    { label: 'Crit Damage %',  value: `+${active.stats.critDmgPct}%`,        color: '#d4af37' },
                    { label: 'Max Weapon',     value: active.stats.maxWeaponDmg.toString(),  color: '#a8b5d4' },
                  ].map((row) => (
                    <div key={row.label} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.26rem 0', borderBottom: '1px solid var(--border)' }}>
                      <span style={{ fontSize: '0.74rem', color: 'var(--text-soft)' }}>{row.label}</span>
                      <span className="font-mono" style={{ fontSize: '0.8rem', fontWeight: 600, color: row.color }}>{row.value}</span>
                    </div>
                  ))}
                </>
              ) : (
                <div style={{ color: 'var(--text-soft)', fontSize: '0.8rem', textAlign: 'center', paddingTop: '1rem' }}>
                  {t('dashboard.noBuild')}
                </div>
              )}

              {buildList.length > 0 && (
                <>
                  <hr className="tl-divider" />
                  <div className="tl-eyebrow" style={{ marginBottom: 2 }}>{t('dashboard.switchBuild')}</div>
                  <select
                    className="tl-input"
                    value={activeBuildId ?? ''}
                    onChange={(e) => setActive(e.target.value || null)}
                    style={{ fontFamily: 'Inter, sans-serif', fontSize: '0.78rem' }}
                  >
                    <option value="">{t('common.selectBuild')}...</option>
                    {buildList.map((b) => (
                      <option key={b.id} value={b.id}>{b.name}</option>
                    ))}
                  </select>
                </>
              )}
            </div>
          </div>
        </>
      )}

      {/* Guia de ferramentas (recolhível quando já há builds) */}
      <div style={{ marginTop: '1.25rem' }}>
        <button
          onClick={() => setShowTools((v) => !v)}
          style={{
            background: 'none', border: 'none', cursor: 'pointer', padding: 0,
            color: 'var(--text-soft)', fontSize: '0.8rem', fontWeight: 600,
            display: 'flex', alignItems: 'center', gap: '0.4rem',
          }}
        >
          <span style={{ fontSize: '0.68rem' }}>{showTools ? '▼' : '▶'}</span>
          {showTools ? 'Ocultar mapa de ferramentas' : 'Ver mapa de ferramentas do Command Lab'}
        </button>

        {showTools && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: '0.75rem', marginTop: '0.75rem' }}>
            {TOOLS.map((tool) => (
              <button
                key={tool.name}
                onClick={() => go(tool.page)}
                className="tl-panel"
                style={{
                  textAlign: 'left', cursor: 'pointer', display: 'flex', flexDirection: 'column', gap: '0.4rem',
                  border: '1px solid var(--border)', transition: 'border-color 0.15s, transform 0.15s',
                }}
                onMouseEnter={(e) => { e.currentTarget.style.borderColor = 'var(--gold)'; e.currentTarget.style.transform = 'translateY(-2px)' }}
                onMouseLeave={(e) => { e.currentTarget.style.borderColor = 'var(--border)'; e.currentTarget.style.transform = 'none' }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <span style={{ fontSize: '1.05rem' }}>{tool.icon}</span>
                  <span style={{ fontFamily: 'Noto Serif, serif', color: '#f0cc55', fontSize: '0.9rem', fontWeight: 700 }}>
                    {tool.name}
                  </span>
                </div>
                <div style={{ fontSize: '0.74rem', color: 'var(--text-soft)', lineHeight: 1.45 }}>{tool.what}</div>
                <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: 'auto' }}>
                  <strong style={{ color: 'var(--text-soft)' }}>Quando usar:</strong> {tool.when}
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

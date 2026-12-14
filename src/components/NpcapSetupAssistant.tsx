import React, { useCallback, useEffect, useState } from 'react'
import { useLangText } from '../i18n/useT'

interface Props {
  /** Quando true, não renderiza nada se o ambiente estiver 100% pronto. */
  hideWhenReady?: boolean
}

export function NpcapSetupAssistant({ hideWhenReady = false }: Props): React.ReactElement | null {
  const { tr } = useLangText()
  const [env, setEnv] = useState<EnvironmentCheckResult | null>(null)
  const [checking, setChecking] = useState(false)
  const [dismissed, setDismissed] = useState(false)

  const runCheck = useCallback(async () => {
    if (!window.dataAPI?.checkEnvironment) return
    setChecking(true)
    try {
      const res = await window.dataAPI.checkEnvironment()
      setEnv(res)
    } catch {
      // ignora erro transitório de IPC
    } finally {
      setChecking(false)
    }
  }, [])

  useEffect(() => {
    void runCheck()
  }, [runCheck])

  // Enquanto não estiver 100% pronto, re-verifica automaticamente a cada 3s
  // para que o cartão fique verde sozinho assim que o usuário concluir o Npcap.
  useEffect(() => {
    if (!env || env.ready || dismissed) return
    const timer = setInterval(() => {
      void runCheck()
    }, 3000)
    return () => clearInterval(timer)
  }, [env, dismissed, runCheck])

  if (!env || dismissed) return null

  if (env.ready) {
    if (hideWhenReady) return null
    return (
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.75rem',
          padding: '0.55rem 0.9rem',
          borderRadius: 10,
          marginBottom: '0.85rem',
          background: 'rgba(61,214,140,0.08)',
          border: '1px solid rgba(61,214,140,0.32)',
          fontSize: '0.8rem',
          color: '#a7f3d0',
        }}
      >
        <span>
          <strong>{tr('✓ Ambiente pronto', '✓ Environment ready')}</strong> — {tr('Motor embutido + Npcap com Loopback ativos (funciona com e sem ExitLag).', 'Embedded engine + Npcap Loopback active (works with and without ExitLag).')}
        </span>
        {env.npcapVersion && (
          <span className="font-mono" style={{ fontSize: '0.7rem', opacity: 0.8 }}>
            {env.npcapVersion.replace(/^Npcap version\s*/i, 'Npcap ').split(',')[0]}
          </span>
        )}
      </div>
    )
  }

  const missingNpcap = !env.npcapInstalled
  const missingLoopback = env.npcapInstalled && !env.npcapLoopbackOk

  return (
    <div
      style={{
        padding: '1rem 1.15rem',
        borderRadius: 12,
        marginBottom: '1rem',
        background: 'linear-gradient(135deg, rgba(212,175,55,0.12), rgba(240,150,90,0.08))',
        border: '1px solid rgba(212,175,55,0.45)',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.75rem', flexWrap: 'wrap' }}>
        <div>
          <div style={{ fontSize: '0.7rem', textTransform: 'uppercase', letterSpacing: '0.12em', color: 'var(--gold-l)', fontWeight: 700 }}>
            {tr('PREPARAÇÃO RÁPIDA · 30 SEGUNDOS', 'QUICK SETUP · 30 SECONDS')}
          </div>
          <h3 style={{ margin: '0.2rem 0 0.3rem', fontSize: '1rem', color: 'var(--text-primary)' }}>
            {missingNpcap
              ? tr('Falta só instalar o driver de captura (Npcap)', 'Only one step left: install the capture driver (Npcap)')
              : tr('Npcap instalado — faltou marcar o Loopback (para ExitLag)', 'Npcap installed — Loopback option is missing (for ExitLag)')}
          </h3>
          <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-secondary)', maxWidth: 660 }}>
            {missingNpcap
              ? tr('O motor do Command Lab já vem embutido (você não precisa instalar Python). Para o Overlay ao vivo e a Sincronização da Conta funcionarem, instale o Npcap gratuito abaixo.', 'The Command Lab engine is already embedded (no Python install needed). To enable Live Overlay and 1-Click Account Sync, install the free Npcap driver below.')
              : tr('Em conexão direta (sem ExitLag) a captura já funciona! Se você usa ExitLag, NoPing ou GearUP, rode o instalador do Npcap mais uma vez marcando a caixinha destacada abaixo.', 'On direct connections (no ExitLag), capture already works! If you use ExitLag, NoPing, or GearUP, run the Npcap installer once more and check the highlighted box below.')}
          </p>
        </div>

        <button
          onClick={() => setDismissed(true)}
          title={tr('Ocultar aviso nesta sessão', 'Dismiss notice for this session')}
          style={{
            background: 'transparent',
            border: '1px solid rgba(255,255,255,0.12)',
            borderRadius: 6,
            color: 'var(--text-muted)',
            cursor: 'pointer',
            padding: '2px 8px',
            fontSize: '0.75rem',
          }}
        >
          {tr('Depois', 'Later')}
        </button>
      </div>

      {/* Pills de status em tempo real */}
      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginTop: '0.75rem' }}>
        <StatusPill ok={env.pythonEmbeddedOk} label={tr('Motor embutido', 'Embedded engine')} detail={env.pythonEmbeddedOk ? tr('Pronto', 'Ready') : tr('Ausente', 'Missing')} />
        <StatusPill ok={env.npcapInstalled} label={tr('Driver Npcap', 'Npcap Driver')} detail={env.npcapInstalled ? tr('Instalado', 'Installed') : tr('Não encontrado', 'Not found')} />
        <StatusPill ok={env.npcapLoopbackOk} label="Loopback (ExitLag)" detail={env.npcapLoopbackOk ? tr('Ativo', 'Active') : tr('Não marcado', 'Unchecked')} />
      </div>

      {/* Guia visual + ações */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '0.85rem', marginTop: '0.85rem', alignItems: 'center' }}>
        {/* Mockup visual da única caixinha obrigatória do instalador do Npcap */}
        <div
          style={{
            background: '#12151e',
            border: '1px solid rgba(255,255,255,0.12)',
            borderRadius: 8,
            padding: '0.65rem 0.8rem',
            fontSize: '0.74rem',
            color: '#9ca3af',
          }}
        >
          <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)', marginBottom: 6, fontWeight: 700 }}>
            {tr('NA TELA DO INSTALADOR DO NPCAP, MARQUE ESTA CAIXINHA:', 'IN THE NPCAP INSTALLER, CHECK THIS BOX:')}
          </div>
          <div style={{ opacity: 0.55, marginBottom: 4 }}>☐ Restrict Npcap driver's access to Administrators only</div>
          <div
            style={{
              padding: '5px 8px',
              borderRadius: 6,
              background: 'rgba(61,214,140,0.16)',
              border: '1.5px solid #3dd68c',
              color: '#ecfdf5',
              fontWeight: 700,
              display: 'flex',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <span style={{ color: '#3dd68c', fontSize: '0.9rem' }}>☑</span>
            <span>Support loopback traffic ("Npcap Loopback Adapter")</span>
          </div>
          <div style={{ opacity: 0.55, marginTop: 4 }}>☐ Install Npcap in WinPcap API-compatible Mode</div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
          <button
            onClick={() => void window.dataAPI?.openNpcapDownload()}
            style={{
              padding: '0.65rem 1rem',
              borderRadius: 8,
              border: '1px solid rgba(212,175,55,0.7)',
              background: 'linear-gradient(135deg, #d4af37, #b58d24)',
              color: '#0f1117',
              fontWeight: 800,
              fontSize: '0.86rem',
              cursor: 'pointer',
            }}
          >
            ⬇ {missingNpcap ? tr('Baixar Driver Npcap (Grátis)', 'Download Npcap Driver (Free)') : tr('Abrir Download do Npcap', 'Open Npcap Download')}
          </button>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
            <span style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
              {checking ? tr('Verificando ambiente…', 'Checking environment…') : tr('Detectamos automaticamente assim que você terminar.', 'We auto-detect as soon as you finish.')}
            </span>
            <button
              onClick={() => void runCheck()}
              disabled={checking}
              style={{
                padding: '0.32rem 0.65rem',
                borderRadius: 6,
                border: '1px solid rgba(255,255,255,0.16)',
                background: 'rgba(255,255,255,0.05)',
                color: 'var(--text-primary)',
                fontSize: '0.74rem',
                cursor: checking ? 'wait' : 'pointer',
              }}
            >
              {tr('Verificar agora', 'Check now')}
            </button>
          </div>
        </div>
      </div>

      {missingLoopback && (
        <div style={{ marginTop: '0.65rem', fontSize: '0.75rem', color: '#a7f3d0' }}>
          💡 {tr('Dica: se você', 'Tip: if you')} <strong>{tr('não usa ExitLag', 'do not use ExitLag')}</strong>, {tr('já pode clicar em', 'you can click')} <em>{tr('Depois', 'Later')}</em> {tr('e iniciar o Overlay normalmente!', 'and start the Overlay right away!')}
        </div>
      )}
    </div>
  )
}

function StatusPill({ ok, label, detail }: { ok: boolean; label: string; detail: string }): React.ReactElement {
  return (
    <span
      className="font-mono"
      style={{
        fontSize: '0.7rem',
        fontWeight: 700,
        padding: '3px 9px',
        borderRadius: 6,
        background: ok ? 'rgba(61,214,140,0.14)' : 'rgba(240,150,90,0.14)',
        border: `1px solid ${ok ? 'rgba(61,214,140,0.45)' : 'rgba(240,150,90,0.45)'}`,
        color: ok ? '#3dd68c' : '#fbbf24',
      }}
    >
      {ok ? '✓' : '!'} {label}: {detail}
    </span>
  )
}

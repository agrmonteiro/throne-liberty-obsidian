import React, { useCallback, useEffect, useState } from 'react'

const CLIENT_ICONS: Record<McpClientId, string> = {
  'claude-desktop': '🟠',
  antigravity: '✨',
  cursor: '⚡',
  windsurf: '🌊',
  vscode: '🔷',
  'claude-code': '💻',
  ollama: '🦙',
}

const SAMPLE_PROMPTS = [
  'Quero montar uma build de balestra e arco focada em bonus damage usando o Tier2 Command Lab. Me ajuda a achar os itens ideais, montar os status e ver como ficaria o resultado.',
  'Analise minha build do Tier2 Command Lab e me diga em linguagem simples o que posso trocar grátis usando o que já está no meu baú.',
  'Use o Otimizador BiS global do Tier2 Command Lab para me dizer quais 3 peças devo farmar primeiro e onde dropar cada uma.',
  'Compare meu último boss capturado no Overlay com meu potencial teórico e me dê 3 dicas práticas.',
]

export function McpConnectionsPanel(): React.ReactElement {
  const [status, setStatus] = useState<McpOverviewStatus | null>(null)
  const [loading, setLoading] = useState(false)
  const [busyId, setBusyId] = useState<McpClientId | null>(null)
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null)
  const [testResult, setTestResult] = useState<McpTestResult | null>(null)
  const [testing, setTesting] = useState(false)
  const [copiedKey, setCopiedKey] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    if (!window.dataAPI?.mcpStatus) return
    setLoading(true)
    try {
      const res = await window.dataAPI.mcpStatus()
      setStatus(res)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  async function handleToggle(client: McpClientStatus) {
    setBusyId(client.id)
    setFeedback(null)
    try {
      const res = client.connected
        ? await window.dataAPI.mcpDisconnect(client.id)
        : await window.dataAPI.mcpConnect(client.id)
      if (res.ok) {
        setFeedback({
          ok: true,
          text: client.connected
            ? `${client.name} desconectado.`
            : client.id === 'ollama'
              ? `Ponte MCP para Ollama ativada em ${status?.httpBridgeUrl ?? 'http://127.0.0.1:3847/mcp'}.`
              : `${client.name} vinculado com sucesso! Reinicie o ${client.name} se ele já estiver aberto.`,
        })
      } else {
        setFeedback({ ok: false, text: res.error ?? 'Falha ao atualizar vínculo.' })
      }
      await refresh()
    } finally {
      setBusyId(null)
    }
  }

  async function handleTest() {
    setTesting(true)
    setTestResult(null)
    try {
      const res = await window.dataAPI.mcpTest()
      setTestResult(res)
    } finally {
      setTesting(false)
    }
  }

  function copyText(key: string, text: string) {
    navigator.clipboard?.writeText(text).then(() => {
      setCopiedKey(key)
      setTimeout(() => setCopiedKey(prev => (prev === key ? null : prev)), 2000)
    }).catch(() => { /* ignore */ })
  }

  const activeCount = status?.clients.filter(c => c.connected).length ?? 0

  return (
    <section className="tl-panel" style={{ gridColumn: '1 / -1' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', flexWrap: 'wrap', marginBottom: '0.5rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
          <h2 style={{ fontSize: 'var(--fs-lg)', margin: 0 }}>🤖 Assistentes de IA (MCP Server)</h2>
          <span
            style={{
              fontSize: 'var(--fs-xs)',
              fontWeight: 700,
              padding: '2px 10px',
              borderRadius: 99,
              background: activeCount > 0 ? 'rgba(34,197,94,0.12)' : 'rgba(212,175,55,0.12)',
              color: activeCount > 0 ? '#4ade80' : 'var(--gold-l)',
              border: `1px solid ${activeCount > 0 ? 'rgba(34,197,94,0.35)' : 'rgba(212,175,55,0.35)'}`,
            }}
          >
            {activeCount > 0 ? `${activeCount} vínculo${activeCount > 1 ? 's' : ''} ativo${activeCount > 1 ? 's' : ''}` : 'Pronto para conectar'}
          </span>
        </div>

        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          <button onClick={handleTest} disabled={testing} className="tl-btn-ghost" style={{ fontSize: 'var(--fs-xs)' }}>
            {testing ? 'Testando MCP…' : '🧪 Testar Motor MCP'}
          </button>
          <button onClick={() => void refresh()} disabled={loading} className="tl-btn-ghost" style={{ fontSize: 'var(--fs-xs)' }}>
            {loading ? 'Verificando…' : '↻ Atualizar'}
          </button>
        </div>
      </div>

      <p style={{ fontSize: 'var(--fs-sm)', color: 'var(--text-soft)', marginBottom: '1rem' }}>
        Conecte sua IA favorita com 1 clique para que ela leia seu personagem, seu baú e rode a calculadora oficial (Engine v2 + Otimizador BiS + 1.401 itens) sem chutar números.
      </p>

      {testResult && (
        <div
          style={{
            marginBottom: '0.9rem',
            padding: '0.6rem 0.9rem',
            borderRadius: 8,
            fontSize: 'var(--fs-xs)',
            background: testResult.ok ? 'rgba(34,197,94,0.1)' : 'rgba(239,68,68,0.1)',
            border: `1px solid ${testResult.ok ? 'rgba(34,197,94,0.35)' : 'rgba(239,68,68,0.35)'}`,
            color: testResult.ok ? '#86efac' : '#fca5a5',
          }}
        >
          {testResult.ok
            ? `✓ Motor MCP operacional: ${testResult.toolsCount} ferramentas disponíveis respondendo em ${testResult.elapsedMs} ms.`
            : `✗ Erro no teste MCP: ${testResult.error}`}
        </div>
      )}

      {feedback && (
        <div
          style={{
            marginBottom: '0.9rem',
            padding: '0.6rem 0.9rem',
            borderRadius: 8,
            fontSize: 'var(--fs-xs)',
            background: feedback.ok ? 'rgba(34,197,94,0.1)' : 'rgba(239,68,68,0.1)',
            border: `1px solid ${feedback.ok ? 'rgba(34,197,94,0.35)' : 'rgba(239,68,68,0.35)'}`,
            color: feedback.ok ? '#86efac' : '#fca5a5',
          }}
        >
          {feedback.text}
        </div>
      )}

      {/* Grid de clientes de IA */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))', gap: '0.75rem' }}>
        {(status?.clients ?? []).map(client => {
          const isBusy = busyId === client.id
          const badgeColor = client.connected ? '#4ade80' : client.installed ? '#94a3b8' : '#64748b'
          const badgeBg = client.connected ? 'rgba(34,197,94,0.14)' : 'rgba(255,255,255,0.05)'
          const badgeBorder = client.connected ? 'rgba(34,197,94,0.4)' : 'rgba(255,255,255,0.12)'
          const badgeLabel = client.connected
            ? '● Vínculo Ativo'
            : client.installed
              ? '○ Não vinculado'
              : '○ Não detectado'

          return (
            <div
              key={client.id}
              style={{
                background: 'var(--bg-card)',
                borderRadius: 10,
                padding: '0.85rem 1rem',
                border: `1px solid ${client.connected ? 'rgba(34,197,94,0.35)' : 'var(--border)'}`,
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: '0.65rem',
              }}
            >
              <div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
                  <div style={{ fontWeight: 700, fontSize: 'var(--fs-base)', color: 'var(--text-primary)' }}>
                    {CLIENT_ICONS[client.id]} {client.name}
                  </div>
                  <span
                    style={{
                      fontSize: '0.7rem',
                      fontWeight: 700,
                      padding: '2px 8px',
                      borderRadius: 99,
                      background: badgeBg,
                      color: badgeColor,
                      border: `1px solid ${badgeBorder}`,
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {badgeLabel}
                  </span>
                </div>
                <div style={{ fontSize: 'var(--fs-xs)', color: 'var(--text-muted)', marginTop: 4 }}>
                  {client.description}
                </div>

                {client.extraInfo && (
                  <div style={{ fontSize: '0.72rem', color: client.ollamaModels?.length ? '#86efac' : 'var(--text-soft)', marginTop: 6 }}>
                    {client.extraInfo}
                  </div>
                )}

                {client.ollamaModels && client.ollamaModels.length > 0 && (
                  <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 6 }}>
                    {client.ollamaModels.slice(0, 4).map(m => (
                      <span
                        key={m}
                        className="font-mono"
                        style={{
                          fontSize: '0.66rem',
                          padding: '1px 6px',
                          borderRadius: 4,
                          background: 'rgba(124,92,252,0.14)',
                          border: '1px solid rgba(124,92,252,0.3)',
                          color: '#c4b5fd',
                        }}
                      >
                        {m}
                      </span>
                    ))}
                    {client.ollamaModels.length > 4 && (
                      <span style={{ fontSize: '0.66rem', color: 'var(--text-muted)' }}>
                        +{client.ollamaModels.length - 4}
                      </span>
                    )}
                  </div>
                )}

                {client.id === 'ollama' && client.connected && client.httpUrl && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 8 }}>
                    <code style={{ fontSize: '0.7rem', padding: '2px 6px', borderRadius: 4, background: 'rgba(0,0,0,0.3)', color: '#93c5fd', flex: 1 }}>
                      {client.httpUrl}
                    </code>
                    <button
                      onClick={() => copyText('ollama-url', client.httpUrl!)}
                      className="tl-btn-ghost"
                      style={{ fontSize: '0.68rem', padding: '2px 7px' }}
                    >
                      {copiedKey === 'ollama-url' ? '✓' : 'Copiar'}
                    </button>
                  </div>
                )}
              </div>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', paddingTop: 4 }}>
                <span
                  title={client.configPath}
                  style={{ fontSize: '0.66rem', color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 165 }}
                >
                  {client.id === 'ollama' ? 'Streamable HTTP MCP' : client.configPath.split('\\').slice(-2).join('\\')}
                </span>

                <button
                  onClick={() => void handleToggle(client)}
                  disabled={isBusy || !status?.bundleReady}
                  style={{
                    padding: '0.4rem 0.85rem',
                    borderRadius: 6,
                    fontSize: 'var(--fs-xs)',
                    fontWeight: 700,
                    cursor: isBusy ? 'wait' : 'pointer',
                    border: client.connected ? '1px solid rgba(239,68,68,0.4)' : '1px solid rgba(212,175,55,0.65)',
                    background: client.connected ? 'rgba(239,68,68,0.1)' : 'rgba(212,175,55,0.16)',
                    color: client.connected ? '#fca5a5' : 'var(--gold-l)',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {isBusy
                    ? 'Aguarde…'
                    : client.connected
                      ? (client.id === 'ollama' ? 'Desligar Ponte' : 'Desconectar')
                      : (client.id === 'ollama' ? 'Ativar Ponte MCP' : 'Conectar')}
                </button>
              </div>
            </div>
          )
        })}
      </div>

      {/* Exemplos de perguntas prontas + JSON manual */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '0.75rem', marginTop: '1rem' }}>
        <details style={{ background: 'var(--bg-card)', borderRadius: 8, padding: '0.7rem 0.9rem', border: '1px solid var(--border)' }}>
          <summary style={{ cursor: 'pointer', fontSize: 'var(--fs-xs)', fontWeight: 700, color: 'var(--gold-l)' }}>
            💡 Perguntas prontas para testar na sua IA
          </summary>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', marginTop: '0.65rem' }}>
            {SAMPLE_PROMPTS.map((prompt, idx) => (
              <div key={idx} style={{ display: 'flex', gap: 6, alignItems: 'flex-start', fontSize: '0.76rem', color: 'var(--text-soft)' }}>
                <span style={{ flex: 1 }}>"{prompt}"</span>
                <button
                  onClick={() => copyText(`p-${idx}`, prompt)}
                  className="tl-btn-ghost"
                  style={{ fontSize: '0.68rem', padding: '2px 7px', flexShrink: 0 }}
                >
                  {copiedKey === `p-${idx}` ? '✓ Copiado' : 'Copiar'}
                </button>
              </div>
            ))}
          </div>
        </details>

        <details style={{ background: 'var(--bg-card)', borderRadius: 8, padding: '0.7rem 0.9rem', border: '1px solid var(--border)' }}>
          <summary style={{ cursor: 'pointer', fontSize: 'var(--fs-xs)', fontWeight: 700, color: 'var(--text-soft)' }}>
            📋 Configuração JSON manual (para outras ferramentas MCP)
          </summary>
          <div style={{ marginTop: '0.6rem' }}>
            <pre
              style={{
                margin: 0,
                padding: '0.65rem',
                borderRadius: 6,
                background: 'rgba(0,0,0,0.35)',
                fontSize: '0.68rem',
                overflowX: 'auto',
                color: '#cbd5e1',
              }}
            >
              {status?.snippetJson ?? ''}
            </pre>
            <button
              onClick={() => status?.snippetJson && copyText('snippet', status.snippetJson)}
              className="tl-btn-ghost"
              style={{ marginTop: 6, fontSize: '0.72rem' }}
            >
              {copiedKey === 'snippet' ? '✓ JSON copiado!' : 'Copiar JSON'}
            </button>
          </div>
        </details>
      </div>
    </section>
  )
}

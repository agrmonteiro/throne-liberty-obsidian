import React, { useState } from 'react'
import { useCharacters } from '../store/useCharacters'
import { useLangText } from '../i18n/useT'

export type FeedbackCategory = 'bug' | 'feature' | 'build' | 'other'

interface Props {
  open: boolean
  activePage: string
  onClose: () => void
}

const CATEGORIES: Array<{ id: FeedbackCategory; icon: string; labelPt: string; labelEn: string; placeholderPt: string; placeholderEn: string }> = [
  { id: 'feature', icon: '💡', labelPt: 'Sugerir Ideia',  labelEn: 'Suggest Idea',   placeholderPt: 'Qual recurso ou melhoria deixaria o Command Lab ainda melhor?', placeholderEn: 'What feature or improvement would make Command Lab even better?' },
  { id: 'bug',     icon: '🐛', labelPt: 'Reportar Bug',   labelEn: 'Report Bug',     placeholderPt: 'O que aconteceu? Em qual tela ou ação o erro apareceu?', placeholderEn: 'What happened? Which screen or action triggered the issue?' },
  { id: 'build',   icon: '⚖️', labelPt: 'Build / Engine', labelEn: 'Build / Engine', placeholderPt: 'Algum item, núcleo, set ou cálculo de DPS parece fora do jogo real?', placeholderEn: 'Does any item, skill core, set, or DPS math differ from in-game?' },
  { id: 'other',   icon: '💬', labelPt: 'Outro',          labelEn: 'Other',          placeholderPt: 'Escreva sua dúvida, crítica ou comentário...', placeholderEn: 'Share your question, feedback, or comment...' },
]

export function FeedbackModal({ open, activePage, onClose }: Props): React.ReactElement | null {
  const { isEn, tr } = useLangText()
  const activeChar = useCharacters(s => s.activeCharacterId ? s.characters[s.activeCharacterId] : null)
  const [category, setCategory] = useState<FeedbackCategory>('feature')
  const [playerName, setPlayerName] = useState<string>(() => activeChar?.name ?? '')
  const [message, setMessage] = useState('')
  const [includeLogs, setIncludeLogs] = useState(true)
  const [sending, setSending] = useState(false)
  const [status, setStatus] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)

  if (!open) return null

  const currentCat = CATEGORIES.find(c => c.id === category) ?? CATEGORIES[0]

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (sending) return
    if (message.trim().length < 4) {
      setStatus({ kind: 'err', text: tr('Escreva pelo menos 4 caracteres antes de enviar.', 'Please write at least 4 characters before sending.') })
      return
    }
    setSending(true)
    setStatus(null)
    try {
      const res = await window.dataAPI?.sendFeedback({
        category,
        message: message.trim(),
        playerName: (playerName || activeChar?.name || '').trim() || undefined,
        activePage,
        includeLogs: category === 'bug' && includeLogs,
      })
      if (res?.ok) {
        setStatus({ kind: 'ok', text: tr('Feedback enviado para o Discord da Tier II! Obrigado por ajudar a evoluir o app.', 'Feedback sent to Discord! Thank you for helping improve the app.') })
        setMessage('')
        setTimeout(() => {
          setStatus(null)
          onClose()
        }, 1600)
      } else {
        setStatus({ kind: 'err', text: res?.error || tr('Não foi possível enviar agora. Tente pelo GitHub Issues abaixo.', 'Could not send right now. Try GitHub Issues below.') })
      }
    } catch (err: any) {
      setStatus({ kind: 'err', text: err?.message ?? tr('Erro inesperado ao enviar.', 'Unexpected error while sending.') })
    } finally {
      setSending(false)
    }
  }

  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed', inset: 0, zIndex: 9999,
        background: 'rgba(8, 10, 16, 0.78)',
        backdropFilter: 'blur(4px)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        padding: '1rem',
      }}
    >
      <div
        onClick={e => e.stopPropagation()}
        style={{
          width: '100%', maxWidth: 480,
          background: '#141722',
          border: '1px solid rgba(212, 175, 55, 0.4)',
          borderRadius: 12,
          boxShadow: '0 20px 60px rgba(0,0,0,0.65)',
          padding: '1.25rem 1.35rem',
          color: 'var(--text, #eef0f7)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.85rem' }}>
          <div>
            <div style={{ fontSize: '0.7rem', textTransform: 'uppercase', letterSpacing: '0.12em', color: '#D4AF37', fontWeight: 700 }}>
              Tier2 Command Lab
            </div>
            <h3 style={{ margin: '2px 0 0', fontSize: '1.08rem', fontWeight: 700, color: '#fff' }}>
              {tr('💬 Enviar Feedback ou Ideia', '💬 Send Feedback or Idea')}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={tr('Fechar', 'Close')}
            style={{
              background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.12)',
              color: '#cbd5e1', borderRadius: 6, width: 28, height: 28, cursor: 'pointer', fontSize: '0.9rem',
            }}
          >
            ✕
          </button>
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          {/* Categorias */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
            {CATEGORIES.map(c => {
              const active = c.id === category
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setCategory(c.id)}
                  style={{
                    padding: '0.45rem 0.65rem',
                    borderRadius: 7,
                    cursor: 'pointer',
                    fontSize: '0.78rem',
                    fontWeight: 700,
                    textAlign: 'left',
                    display: 'flex', alignItems: 'center', gap: 6,
                    border: active ? '1px solid #D4AF37' : '1px solid rgba(255,255,255,0.12)',
                    background: active ? 'rgba(212, 175, 55, 0.16)' : 'rgba(255,255,255,0.03)',
                    color: active ? '#f6e08a' : '#cbd5e1',
                  }}
                >
                  <span>{c.icon}</span>
                  <span>{isEn ? c.labelEn : c.labelPt}</span>
                </button>
              )
            })}
          </div>

          {/* Nome no jogo */}
          <div>
            <label style={{ display: 'block', fontSize: '0.72rem', color: 'var(--text-muted, #94a3b8)', marginBottom: 4 }}>
              {tr('Seu nick no jogo (opcional)', 'Your in-game name (optional)')}
            </label>
            <input
              type="text"
              value={playerName}
              onChange={e => setPlayerName(e.target.value)}
              placeholder={activeChar?.name || tr('Ex.: AgrMonteiro', 'e.g. AgrMonteiro')}
              maxLength={40}
              style={{
                width: '100%', boxSizing: 'border-box',
                padding: '0.45rem 0.65rem', borderRadius: 7,
                background: '#0F1117', border: '1px solid rgba(255,255,255,0.14)',
                color: '#fff', fontSize: '0.82rem',
              }}
            />
          </div>

          {/* Mensagem */}
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
              <label style={{ fontSize: '0.72rem', color: 'var(--text-muted, #94a3b8)' }}>
                {tr('Mensagem', 'Message')}
              </label>
              <span style={{ fontSize: '0.68rem', color: 'var(--text-muted, #94a3b8)' }}>
                {message.length}/1000
              </span>
            </div>
            <textarea
              value={message}
              onChange={e => setMessage(e.target.value)}
              placeholder={isEn ? currentCat.placeholderEn : currentCat.placeholderPt}
              rows={4}
              maxLength={1000}
              required
              style={{
                width: '100%', boxSizing: 'border-box', resize: 'vertical',
                padding: '0.55rem 0.7rem', borderRadius: 7,
                background: '#0F1117', border: '1px solid rgba(255,255,255,0.14)',
                color: '#fff', fontSize: '0.83rem', lineHeight: 1.45,
                fontFamily: 'inherit',
              }}
            />
          </div>

          {category === 'bug' && (
            <label style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: '0.75rem', color: '#cbd5e1', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={includeLogs}
                onChange={e => setIncludeLogs(e.target.checked)}
              />
              {tr('Anexar log técnico recente para ajudar na correção', 'Attach recent technical log to help troubleshoot')}
            </label>
          )}

          {status && (
            <div
              style={{
                padding: '0.5rem 0.7rem', borderRadius: 7, fontSize: '0.78rem', fontWeight: 600,
                background: status.kind === 'ok' ? 'rgba(61, 214, 140, 0.14)' : 'rgba(229, 62, 62, 0.14)',
                border: `1px solid ${status.kind === 'ok' ? 'rgba(61, 214, 140, 0.4)' : 'rgba(229, 62, 62, 0.4)'}`,
                color: status.kind === 'ok' ? '#6ee7b7' : '#fca5a5',
              }}
            >
              {status.text}
            </div>
          )}

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 4, gap: 8 }}>
            <button
              type="button"
              onClick={() => window.dataAPI?.openFeedbackGithub()}
              style={{
                background: 'none', border: 'none', padding: 0, cursor: 'pointer',
                fontSize: '0.72rem', color: '#94a3b8', textDecoration: 'underline',
              }}
            >
              {tr('Abrir no GitHub Issues ↗', 'Open on GitHub Issues ↗')}
            </button>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                onClick={onClose}
                style={{
                  padding: '0.45rem 0.85rem', borderRadius: 7, cursor: 'pointer',
                  fontSize: '0.8rem', fontWeight: 600,
                  background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.14)', color: '#cbd5e1',
                }}
              >
                {tr('Cancelar', 'Cancel')}
              </button>
              <button
                type="submit"
                disabled={sending || message.trim().length < 4}
                style={{
                  padding: '0.45rem 1rem', borderRadius: 7,
                  cursor: sending || message.trim().length < 4 ? 'not-allowed' : 'pointer',
                  fontSize: '0.8rem', fontWeight: 700,
                  background: 'linear-gradient(135deg, #D4AF37, #b89124)',
                  border: '1px solid #f0d060',
                  color: '#0F1117',
                  opacity: sending || message.trim().length < 4 ? 0.55 : 1,
                }}
              >
                {sending ? tr('⏳ Enviando…', '⏳ Sending…') : tr('🚀 Enviar para o Discord', '🚀 Send to Discord')}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  )
}

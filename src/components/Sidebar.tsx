import React, { useState, useEffect } from 'react'
import { useT, useLangText } from '../i18n/useT'
import { useOverlay } from '../hooks/useOverlay'
import { useSettings } from '../store/useSettings'
import { FeedbackModal } from './FeedbackModal'
import { version } from '../../package.json'
import '../styles/sidebar.css'

type Page = 'dashboard' | 'character' | 'bisoptimizer' | 'calculator' | 'comparator' | 'sensitivity' | 'builds' | 'logreader' | 'rotation' | 'macro' | 'combatlab' | 'overlays' | 'entities' | 'settings' | 'pullranking'

type NavGroup = 'overview' | 'builds' | 'combat' | 'training' | 'preferences'
interface NavItem {
  id:    Page
  icon:  string
  group: NavGroup
}

const WIP_PAGES: Set<Page> = new Set(['rotation', 'macro'])

const NAV: NavItem[] = [
  { id: 'dashboard',    icon: '⚡', group: 'overview'     },
  { id: 'character',    icon: '👤', group: 'builds'       },
  { id: 'bisoptimizer', icon: '🎯', group: 'builds'       },
  { id: 'builds',       icon: '📁', group: 'builds'       },
  { id: 'comparator',   icon: '⚖',  group: 'builds'       },
  { id: 'calculator',   icon: '⚔',  group: 'builds'       },
  { id: 'sensitivity',  icon: '📡', group: 'builds'       },
  { id: 'overlays',     icon: '◫',  group: 'combat'       },
  { id: 'entities',     icon: '🧬', group: 'combat'       },
  { id: 'logreader',    icon: '📄', group: 'combat'       },
  { id: 'pullranking',  icon: '🏆', group: 'combat'       },
  { id: 'combatlab',    icon: '🧪', group: 'training'     },
  { id: 'rotation',     icon: '🔄', group: 'training'     },
  { id: 'macro',        icon: '⌨',  group: 'training'     },
  { id: 'settings',     icon: '⚙',  group: 'preferences'  },
]

const NAV_KEYS: Record<Page, string> = {
  dashboard:    'sidebar.nav.dashboard',
  character:    'sidebar.nav.character',
  builds:       'sidebar.nav.builds',
  bisoptimizer: 'sidebar.nav.bisoptimizer',
  calculator:   'sidebar.nav.calculator',
  comparator:   'sidebar.nav.comparator',
  sensitivity:  'sidebar.nav.sensitivity',
  rotation:     'sidebar.nav.rotation',
  combatlab:    'sidebar.nav.combatlab',
  overlays:     'sidebar.nav.overlays',
  entities:     'sidebar.nav.entities',
  macro:        'sidebar.nav.macro',
  logreader:    'sidebar.nav.logreader',
  settings:     'sidebar.nav.settings',
  pullranking:  'nav.pullranking',
}

const GROUP_KEYS: Array<{ key: NavGroup; tKey: string }> = [
  { key: 'builds', tKey: 'sidebar.groups.builds' },
  { key: 'combat', tKey: 'sidebar.groups.combat' },
  { key: 'training', tKey: 'sidebar.groups.training' },
]
const COLLAPSED_KEY = 'commandlab.sidebar.collapsed-groups.v1'

interface Props {
  active:   Page
  onChange: (page: Page) => void
}

type CheckState = 'idle' | 'checking' | 'upToDate' | 'available'

const CASUAL_NAV: Array<{ id: Page; icon: string; labelPt: string; labelEn: string }> = [
  { id: 'dashboard',    icon: '⚡', labelPt: 'Início (Meu Guia)', labelEn: 'Home (My Guide)' },
  { id: 'character',    icon: '👤', labelPt: 'Meu Personagem',    labelEn: 'My Character' },
  { id: 'bisoptimizer', icon: '🎯', labelPt: 'Melhorar Build',    labelEn: 'BiS Optimizer' },
  { id: 'rotation',     icon: '🔄', labelPt: 'Skills & Rotação',  labelEn: 'Skills & Rotation' },
  { id: 'overlays',     icon: '◫',  labelPt: 'Overlay & Combate', labelEn: 'Overlay & Combat' },
]

export function Sidebar({ active, onChange }: Props): React.ReactElement {
  const t = useT()
  const { isEn, tr } = useLangText()
  const { state: overlayState } = useOverlay()
  const { uiMode, setUiMode } = useSettings()
  const overlayLive = overlayState.status === 'live'
  const [checkState, setCheckState] = useState<CheckState>('idle')
  const [feedbackOpen, setFeedbackOpen] = useState(false)
  const [collapsed, setCollapsed] = useState<NavGroup[]>(() => {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(COLLAPSED_KEY) ?? '[]')
      return Array.isArray(saved) ? GROUP_KEYS.filter(group => saved.includes(group.key)).map(group => group.key) : []
    } catch { return [] }
  })
  useEffect(() => {
    const group = NAV.find(item => item.id === active)?.group
    if (group) setCollapsed(current => current.includes(group) ? current.filter(key => key !== group) : current)
  }, [active])
  useEffect(() => {
    try { localStorage.setItem(COLLAPSED_KEY, JSON.stringify(collapsed)) } catch { /* navegação funciona sem persistência local */ }
  }, [collapsed])

  useEffect(() => {
    if (!window.updateAPI) return
    const api = window.updateAPI
    const unsubscribeNotAvailable = api.onNotAvailable(() => {
      setCheckState('upToDate')
      setTimeout(() => setCheckState('idle'), 4000)
    })
    const unsubscribeAvailable = api.onAvailable(() => { setCheckState('available') })
    const unsubscribeError = api.onError(() => { setCheckState('idle') })
    return () => {
      unsubscribeNotAvailable()
      unsubscribeAvailable()
      unsubscribeError()
    }
  }, [])

  function handleCheckUpdate() {
    if (checkState === 'checking') return
    setCheckState('checking')
    setTimeout(() => {
      setCheckState(prev => prev === 'checking' ? 'idle' : prev)
    }, 35_000)
    window.updateAPI?.checkNow()
  }

  function navItem(item: NavItem): React.ReactElement {
    return <button key={item.id} className="app-nav-item" aria-current={active === item.id ? 'page' : undefined}
      onClick={() => onChange(item.id)}>
      <span className="app-nav-icon" aria-hidden="true">{item.icon}</span>
      <span className="app-nav-label">{t(NAV_KEYS[item.id])}</span>
      {item.id === 'overlays' && overlayLive && (
        <span
          title="Captura ao vivo ativa"
          style={{ width: 7, height: 7, borderRadius: '50%', background: '#3dd68c', boxShadow: '0 0 6px #3dd68c', marginLeft: 'auto', flexShrink: 0 }}
        />
      )}
      {WIP_PAGES.has(item.id) && <span className="app-nav-dev">dev</span>}
    </button>
  }

  return (
    <aside style={{
      width: 200, minWidth: 200,
      background: 'var(--bg-panel)',
      borderRight: '1px solid var(--sb-border, rgba(124,92,252,0.2))',
      display: 'flex', flexDirection: 'column',
      height: '100%', userSelect: 'none',
    }}>
      {/* Logo */}
      <div style={{ padding: '1.25rem 1rem 0.75rem' }}>
        <div style={{ fontSize: 'var(--fs-xs)', textTransform: 'uppercase', letterSpacing: '0.15em', color: 'var(--text-muted)', marginBottom: 4 }}>
          {t('sidebar.eyebrow')}
        </div>
        <div style={{ fontFamily: 'Noto Serif, serif', fontSize: 'var(--fs-lg)', color: 'var(--gold-l)', fontWeight: 700, lineHeight: 1.2 }}>
          {t('sidebar.title')}
        </div>
        <div style={{ fontSize: 'var(--fs-xs)', color: 'var(--text-muted)', marginTop: 3 }}>
          {t('sidebar.tagline')}
        </div>
      </div>

      <div style={{ borderTop: '1px solid var(--sb-border, rgba(124,92,252,0.18))', margin: '0.5rem 0' }} />

      {/* Banner de atualização no topo apenas quando há nova versão disponível */}
      {checkState === 'available' && (
        <div style={{ padding: '0 0.6rem 0.5rem' }}>
          <button
            onClick={handleCheckUpdate}
            style={{
              width: '100%', padding: '0.4rem 0.7rem',
              display: 'flex', alignItems: 'center', gap: '0.45rem',
              borderRadius: 6, cursor: 'pointer', fontSize: 'var(--fs-sm)', fontWeight: 700,
              border: '1px solid rgba(124,92,252,0.5)', background: 'rgba(124,92,252,0.14)', color: '#c4b5fd',
            }}
          >
            <span>⬆</span>
            {t('sidebar.available')}
          </button>
        </div>
      )}

      {/* Nav */}
      <nav className="app-sidebar-nav" aria-label={t('sidebar.navigation')}>
        {uiMode === 'casual' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, padding: '0.25rem 0' }}>
            {CASUAL_NAV.map(item => (
              <button
                key={item.id}
                className="app-nav-item"
                aria-current={active === item.id ? 'page' : undefined}
                onClick={() => onChange(item.id)}
              >
                <span className="app-nav-icon" aria-hidden="true">{item.icon}</span>
                <span className="app-nav-label">{isEn ? item.labelEn : item.labelPt}</span>
                {item.id === 'overlays' && overlayLive && (
                  <span
                    title={tr('Captura ao vivo ativa', 'Live capture active')}
                    style={{ width: 7, height: 7, borderRadius: '50%', background: '#3dd68c', boxShadow: '0 0 6px #3dd68c', marginLeft: 'auto', flexShrink: 0 }}
                  />
                )}
              </button>
            ))}
          </div>
        ) : (
          <>
            <div className="app-nav-home">{navItem(NAV[0])}</div>
            {GROUP_KEYS.map(group => {
              const items = NAV.filter(item => item.group === group.key)
              const closed = collapsed.includes(group.key)
              return <section className="app-nav-group" key={group.key} aria-label={t(group.tKey)}>
                <button className="app-nav-group-heading" data-active={items.some(item => item.id === active)}
                  aria-expanded={!closed} aria-controls={`nav-group-${group.key}`}
                  title={t(closed ? 'sidebar.expandGroup' : 'sidebar.collapseGroup')}
                  onClick={() => setCollapsed(current => closed ? current.filter(key => key !== group.key) : [...current, group.key])}>
                  <span>{t(group.tKey)}</span>
                  <svg viewBox="0 0 10 10" aria-hidden="true"><path d="m3 1 4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.4" /></svg>
                </button>
                <div id={`nav-group-${group.key}`} hidden={closed}>{items.map(navItem)}</div>
              </section>
            })}
          </>
        )}
      </nav>

      {/* Footer */}
      <div className="app-sidebar-footer">
        <div style={{ padding: '0 0.55rem 0.4rem' }}>
          <button
            onClick={() => setFeedbackOpen(true)}
            title={tr('Reportar bug, sugerir ideia ou ajuste de build direto para o Discord da Tier II', 'Report a bug, suggest an idea or build tweak straight to Discord')}
            style={{
              width: '100%',
              padding: '0.46rem 0.65rem',
              borderRadius: 7,
              cursor: 'pointer',
              fontSize: '0.75rem',
              fontWeight: 700,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              background: 'linear-gradient(135deg, rgba(212,175,55,0.22), rgba(212,175,55,0.08))',
              border: '1px solid rgba(212,175,55,0.55)',
              color: '#f6e08a',
              boxShadow: '0 0 12px rgba(212,175,55,0.12)',
            }}
          >
            <span>{tr('💬 Feedback / Ideias', '💬 Feedback / Ideas')}</span>
            <span style={{ fontSize: '0.68rem', opacity: 0.9 }}>↗</span>
          </button>
        </div>
        <div style={{ padding: '0 0.55rem 0.45rem' }}>
          <button
            onClick={() => {
              const next = uiMode === 'casual' ? 'advanced' : 'casual'
              setUiMode(next)
              if (next === 'casual' && !['dashboard', 'character', 'bisoptimizer', 'overlays', 'settings'].includes(active)) {
                onChange('dashboard')
              }
            }}
            title={uiMode === 'casual'
              ? tr('Liberar todas as ferramentas avançadas de theorycraft', 'Unlock all advanced theorycrafting tools')
              : tr('Voltar para o menu simplificado (5 abas)', 'Return to simplified menu (5 tabs)')}
            style={{
              width: '100%',
              padding: '0.42rem 0.65rem',
              borderRadius: 7,
              cursor: 'pointer',
              fontSize: '0.73rem',
              fontWeight: 700,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              border: uiMode === 'advanced' ? '1px solid rgba(124,92,252,0.45)' : '1px solid rgba(212,175,55,0.35)',
              background: uiMode === 'advanced' ? 'rgba(124,92,252,0.12)' : 'rgba(212,175,55,0.08)',
              color: uiMode === 'advanced' ? '#c4b5fd' : 'var(--gold-l)',
            }}
          >
            <span>{uiMode === 'casual' ? tr('🎯 Modo Jogador', '🎯 Player Mode') : tr('🧪 Modo Avançado', '🧪 Advanced Mode')}</span>
            <span style={{ fontSize: '0.65rem', opacity: 0.8 }}>{uiMode === 'casual' ? tr('Avançado ↗', 'Advanced ↗') : tr('Simples ↩', 'Simple ↩')}</span>
          </button>
        </div>
        {navItem(NAV.find(item => item.id === 'settings')!)}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0.45rem 0.7rem', gap: 6 }}>
          <span style={{ fontSize: 'var(--fs-xs)', color: 'var(--text-muted)' }}>
            v{version}
          </span>
          <button
            onClick={handleCheckUpdate}
            disabled={checkState === 'checking'}
            title={t('sidebar.checkUpdate')}
            style={{
              background: 'none', border: 'none', padding: 0, cursor: checkState === 'checking' ? 'default' : 'pointer',
              fontSize: '0.67rem', fontWeight: 600,
              color: checkState === 'upToDate' ? '#3dd68c' : checkState === 'available' ? '#c4b5fd' : 'var(--text-muted)',
            }}
          >
            {checkState === 'checking'
              ? tr('⏳ Checando…', '⏳ Checking…')
              : checkState === 'upToDate'
                ? tr('✓ Atualizado', '✓ Up to date')
                : tr('↑ Atualizações', '↑ Updates')}
          </button>
        </div>
      </div>
      <FeedbackModal open={feedbackOpen} activePage={active} onClose={() => setFeedbackOpen(false)} />
    </aside>
  )
}

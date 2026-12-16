import React, { useState, useEffect } from 'react'
import { Sidebar } from './components/Sidebar'
import { Dashboard }    from './pages/Dashboard'
import { Character }    from './pages/Character'
import { BisOptimizer, type BisOpenIntent } from './pages/BisOptimizer'
import { Calculator }   from './pages/Calculator'
import { Comparator }   from './pages/Comparator'
import { Sensitivity }  from './pages/Sensitivity'
import { Builds }       from './pages/Builds'
import { LogReader }    from './pages/LogReader'
import { Rotation }     from './pages/Rotation'
import { Macro }        from './pages/Macro'
import { CombatLab }    from './pages/CombatLab'
import { Overlays } from './pages/Overlays'
import { Entities } from './pages/Entities'
import { Settings }     from './pages/Settings'
import { PullRanking }  from './pages/PullRanking'
import { useBuilds }         from './store/useBuilds'
import { useSettings, THEME_CLASS } from './store/useSettings'
import { UpdateNotifier }    from './components/UpdateNotifier'
import { MigrationNotifier } from './components/MigrationNotifier'
import { useAutoScale }      from './hooks/useAutoScale'
import { useT, useLangText }   from './i18n/useT'
import { applyHotDataBundle, type HotDataBundle } from './engine/hotData'

type Page = 'dashboard' | 'character' | 'bisoptimizer' | 'calculator' | 'comparator' | 'sensitivity' | 'builds' | 'logreader' | 'rotation' | 'macro' | 'combatlab' | 'overlays' | 'entities' | 'settings' | 'pullranking'

export default function App(): React.ReactElement {
  const [page, setPage]                     = useState<Page>('dashboard')
  const [buildImportRequest, setBuildImportRequest] = useState(0)
  const [comparatorIntent, setComparatorIntent] = useState<{ mode: 'compare' | 'simulator'; baseBuildId?: string; nonce: number } | null>(null)
  const [bisIntent, setBisIntent] = useState<BisOpenIntent | null>(null)
  const [splitLogReader, setSplitLogReader] = useState(false)
  const [scraperMissing, setScraperMissing] = useState(false)
  const [hotDataToast, setHotDataToast] = useState<string | null>(null)
  const { loadFromDisk }                    = useBuilds()
  const { tr }                              = useLangText()

  useEffect(() => {
    if (page !== 'logreader') setSplitLogReader(false)
  }, [page])

  useEffect(() => { loadFromDisk() }, [])
  useEffect(() => {
    let alive = true
    void (async () => {
      try {
        const cached = await window.dataAPI?.getHotData?.()
        if (cached && alive) applyHotDataBundle(cached as unknown as HotDataBundle)
        const res = await window.dataAPI?.syncHotData?.()
        if (res?.updated && res.bundle && alive) {
          applyHotDataBundle(res.bundle as unknown as HotDataBundle)
          setHotDataToast(
            tr(
              `✓ Dados do jogo atualizados (${res.version})`,
              `✓ Game data updated (${res.version})`,
            ),
          )
          setTimeout(() => { if (alive) setHotDataToast(null) }, 4500)
        }
      } catch { /* offline-safe */ }
    })()
    return () => { alive = false }
  }, [])
  useEffect(() => window.overlayAPI?.onBuildImport?.(() => {
    setPage('builds'); setBuildImportRequest(value => value + 1)
  }), [])
  useEffect(() => { if (page !== 'builds') setBuildImportRequest(0) }, [page])

  useEffect(() => {
    function onFocus(e: FocusEvent) {
      const el = e.target as HTMLInputElement
      if (el.tagName === 'INPUT' && el.type !== 'checkbox' && el.type !== 'radio' && el.type !== 'number') {
        setTimeout(() => el.select(), 0)
      }
    }
    function onKeyDown(e: KeyboardEvent) {
      const el = e.target as HTMLInputElement
      if (el.tagName !== 'INPUT') return
      if (e.key === ',') {
        e.preventDefault()
        document.execCommand('insertText', false, '.')
      }
    }
    document.addEventListener('focus', onFocus, true)
    document.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('focus', onFocus, true)
      document.removeEventListener('keydown', onKeyDown, true)
    }
  }, [])

  useEffect(() => {
    window.dataAPI.scraperDetect().then((result: any) => {
      if (!result?.scraperFound || !result?.pythonOk) setScraperMissing(true)
    }).catch(() => {})
  }, [])

  const PageComponent = {
    dashboard:    Dashboard,
    character:    Character,
    bisoptimizer: BisOptimizer,
    calculator:   Calculator,
    comparator:   Comparator,
    sensitivity:  Sensitivity,
    builds:       Builds,
    logreader:    LogReader,
    rotation:     Rotation,
    macro:        Macro,
    combatlab:   CombatLab,
    overlays:    Overlays,
    entities:    Entities,
    settings:     Settings,
    pullranking:  PullRanking,
  }[page]

  const t        = useT()
  const settings = useSettings()
  const theme    = settings?.theme || 'dark'

  useAutoScale()

  // Aplica classe de tema no body — suporta todos os 10 temas
  useEffect(() => {
    document.body.className = THEME_CLASS[theme] ?? ''
  }, [theme])

  return (
    <div style={{ display: 'flex', height: '100vh', overflow: 'hidden', background: 'var(--bg)', color: 'var(--text)' }}>
      <div style={{
        position: 'fixed', top: 0, left: 0, right: 0, height: 32, zIndex: 9999,
        // @ts-ignore
        WebkitAppRegion: 'drag',
      }} />

      <Sidebar active={page} onChange={setPage} />
      <main style={{ flex: 1, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
        <UpdateNotifier />
        <MigrationNotifier />
        {scraperMissing && page !== 'settings' && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', padding: '0.6rem 1.25rem', background: 'rgba(212,175,55,0.1)', borderBottom: '1px solid rgba(212,175,55,0.25)', flexShrink: 0, position: 'relative', zIndex: 10000, WebkitAppRegion: 'no-drag' } as React.CSSProperties}>
            <span style={{ fontSize: 'var(--fs-sm)', color: 'var(--gold-l)' }}>
              {t('settings.scraper.bannerMessage')}
            </span>
            <button onClick={() => { setPage('settings'); setScraperMissing(false) }}
              style={{ padding: '0.3rem 0.9rem', borderRadius: 5, border: '1px solid var(--gold)', background: 'rgba(212,175,55,0.15)', color: 'var(--gold)', cursor: 'pointer', fontSize: 'var(--fs-xs)', fontWeight: 700, whiteSpace: 'nowrap' }}>
              {t('settings.scraper.bannerConfigure')}
            </button>
            <button onClick={() => setScraperMissing(false)}
              style={{ marginLeft: 'auto', background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: '1rem' }}>×</button>
          </div>
        )}
        <div style={{ flex: 1, overflow: 'hidden', display: 'flex', flexDirection: page === 'logreader' && splitLogReader ? 'row' : 'column' }}>
          {page === 'logreader' ? (
            <>
              <div style={{ flex: 1, overflow: 'hidden', minWidth: 0 }}>
                <LogReader onToggleSplit={() => setSplitLogReader(v => !v)} isSplitView={splitLogReader} />
              </div>
              {splitLogReader && (
                <div style={{ flex: 1, overflow: 'hidden', minWidth: 0, borderLeft: '1px solid rgba(255,255,255,0.08)' }}>
                  <LogReader />
                </div>
              )}
            </>
          ) : page === 'dashboard' ? (
            <Dashboard onNavigate={setPage} />
          ) : page === 'character' ? (
            <Character
              onOpenBuilds={() => setPage('builds')}
              onOpenBisOptimizer={(intent) => {
                if (intent) setBisIntent({ ...intent, nonce: Date.now() })
                setPage('bisoptimizer')
              }}
              onOpenComparator={(mode, baseBuildId) => {
                setComparatorIntent({ mode, baseBuildId, nonce: Date.now() })
                setPage('comparator')
              }}
            />
          ) : page === 'bisoptimizer' ? (
            <BisOptimizer
              onOpenCharacter={() => setPage('character')}
              onOpenBuilds={() => setPage('builds')}
              initialIntent={bisIntent}
            />
          ) : page === 'builds' ? (
            <Builds
              importRequest={buildImportRequest}
              onOpenComparator={(mode, baseBuildId) => {
                setComparatorIntent({ mode, baseBuildId, nonce: Date.now() })
                setPage('comparator')
              }}
            />
          ) : page === 'comparator' ? (
            <Comparator
              initialMode={comparatorIntent?.mode}
              initialBaseBuildId={comparatorIntent?.baseBuildId}
              intentNonce={comparatorIntent?.nonce}
            />
          ) : page === 'entities' ? (
            <Entities onOpenBuildImport={() => { setPage('builds'); setBuildImportRequest(v => v + 1) }} />
          ) : (
            <PageComponent />
          )}
        </div>
      </main>
      {hotDataToast && (
        <div
          style={{
            position: 'fixed',
            bottom: 16,
            right: 18,
            zIndex: 9998,
            padding: '0.45rem 0.85rem',
            borderRadius: 8,
            background: 'rgba(15, 23, 20, 0.95)',
            border: '1px solid rgba(61, 214, 140, 0.55)',
            color: '#86efac',
            fontSize: '0.76rem',
            fontWeight: 700,
            boxShadow: '0 8px 24px rgba(0,0,0,0.45)',
          }}
        >
          {hotDataToast}
        </div>
      )}
    </div>
  )
}

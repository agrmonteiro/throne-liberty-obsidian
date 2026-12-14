import React, { useState } from 'react'
import { MeterPanel, number } from '../components/MeterPanels'
import { useOverlay } from '../hooks/useOverlay'
import { NpcapSetupAssistant } from '../components/NpcapSetupAssistant'
import { overlaySourceWarning } from '../engine/overlayMeter'
import { OverlayHistoryView } from '../components/OverlayHistoryView'
import { OverlaySourcesView } from '../components/OverlaySourcesView'
import { OverlayMetricView, metricPages } from '../components/OverlayMetricView'
import { OverlayTimer } from '../components/OverlayTimer'
import { OverlayCombatSettings } from '../components/OverlayCombatSettings'
import { MeterExportButton } from '../components/MeterExportButton'
import { OverlayDeathView } from '../components/OverlayDeathView'
import { OverlayBuffView } from '../components/OverlayBuffView'
import { OverlayLayoutMap } from '../components/OverlayLayoutMap'
import { useOverlayGraphPage, type OverlayGraphPage } from '../hooks/useOverlayGraphPage'
import { useLangText } from '../i18n/useT'
import '../styles/overlay.css'

const tabs = [
  { id: 'live', labelPt: 'Ao vivo', labelEn: 'Live' },
  { id: 'sources', labelPt: 'Origens', labelEn: 'Sources' },
  { id: 'history', labelPt: 'Histórico', labelEn: 'History' },
  { id: 'buffs', labelPt: 'Buffs', labelEn: 'Buffs' },
  { id: 'deaths', labelPt: 'Causa mortis', labelEn: 'Deaths' },
  { id: 'settings', labelPt: 'Ajustes', labelEn: 'Settings' },
] as const

const overlayFonts = [
  { value: 'Inter', label: 'Inter · balanced' },
  { value: 'Arial', label: 'Arial · clean' },
  { value: 'Consolas', label: 'Consolas · monospace' },
] as const

export function Overlays(): React.ReactElement {
  const { isEn, tr } = useLangText()
  const { state, act } = useOverlay()
  const [tab, setTab] = useState<string>('live')
  const [speed, setSpeed] = useState(1)
  const showTab = (id: string): void => {
    setTab(id)
    requestAnimationFrame(() => document.querySelector('.overlay-dashboard')?.scrollTo({ top: 0 }))
  }
  const { config } = state
  const busy = ['live', 'starting', 'replay'].includes(state.status)
  const sourceWarning = overlaySourceWarning(state)
  const configure = (patch: Parameters<Window['overlayAPI']['configure']>[0]): void => act(() => window.overlayAPI.configure(patch))
  const { selectPage } = useOverlayGraphPage(config.metricPage, configure)
  return <div className="overlay-editor overlay-dashboard">
    <header className="overlay-editor-heading">
      <div><span className="overlay-eyebrow">THRONE AND LIBERTY · LIVE OVERLAY</span><h1>{tr('Medidor de dano', 'DPS Meter & Overlay')}</h1></div>
      <button className="overlay-primary" onClick={() => act(() => busy ? window.overlayAPI.stop() : window.overlayAPI.start())}>
        {busy ? tr('Parar leitura', 'Stop capture') : tr('Iniciar leitura', 'Start capture')}</button>
    </header>
    <NpcapSetupAssistant />
    <div className={`overlay-connection ${state.status === 'error' ? 'error' : ''}`} role="status">
      <span className={`meter-dot ${state.status === 'live' && !sourceWarning ? 'on' : ''}`} />
      <span>{sourceWarning ?? state.message}</span>
      {state.mode === 'replay' && <strong>{tr('REPRODUÇÃO', 'REPLAY')}</strong>}
      <span className="overlay-source-chip">{config.sourceId === null ? tr('Origem não selecionada', 'No source selected') : `${state.sources.find(source => source.id === config.sourceId)?.name ?? tr('Origem', 'Source')} · ${config.sourceId}`}</span>
    </div>
    <nav className="overlay-tabs" role="tablist" aria-label={tr('Seções do medidor', 'Meter sections')} onKeyDown={event => {
      const index = tabs.findIndex(item => item.id === tab)
      const next = event.key === 'ArrowRight' ? (index + 1) % tabs.length : event.key === 'ArrowLeft' ? (index + tabs.length - 1) % tabs.length
        : event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : -1
      if (next >= 0) { event.preventDefault(); showTab(tabs[next].id); document.getElementById(`meter-tab-${tabs[next].id}`)?.focus() }
    }}>
      {tabs.map(item => <button key={item.id} role="tab" id={`meter-tab-${item.id}`} aria-selected={tab === item.id}
        aria-controls={`meter-view-${item.id}`} tabIndex={tab === item.id ? 0 : -1} onClick={() => showTab(item.id)}>{isEn ? item.labelEn : item.labelPt}</button>)}
    </nav>
    <section className="overlay-tab-panel" id="meter-view-live" role="tabpanel" aria-labelledby="meter-tab-live" hidden={tab !== 'live'}>
      <div className="overlay-section-heading"><h2>{tr('Sessão atual', 'Current session')}</h2><div className="overlay-heading-actions">
        <button disabled={!['live', 'replay'].includes(state.status) || Boolean(state.timer)} aria-pressed={Boolean(state.session.paused)}
          onClick={() => act(() => window.overlayAPI.pause(!state.session.paused))}>{state.session.paused ? tr('Retomar medição', 'Resume') : tr('Pausar medição', 'Pause')}</button>
        <button onClick={() => showTab('settings')}>{tr('Alterar origem', 'Change source')}</button>
        <button onClick={() => act(() => window.overlayAPI.reset())}>{tr('Resetar medição', 'Reset')}</button>
      </div></div>
      <OverlayTimer state={state} act={act} />
      <div className="overlay-live-summary"><MeterPanel panel="total" state={state} preview onReset={() => act(() => window.overlayAPI.reset())} /></div>
      <div className="overlay-live-analysis-controls"><label className="overlay-metric-select">{tr('Página do medidor', 'Meter page')}<select aria-label={tr('Página do medidor', 'Meter page')} value={config.metricPage ?? 'damage'}
        onChange={event => selectPage(event.target.value as OverlayGraphPage)}>
        {metricPages.map(page => <option key={page.id} value={page.id}>{page.label}</option>)}
      </select></label><MeterExportButton session={state.session} page={config.metricPage ?? 'damage'} /></div>
      <div className="overlay-live-skills">{!config.metricPage || config.metricPage === 'damage'
        ? <MeterPanel panel="skills" state={state} preview onReset={() => act(() => window.overlayAPI.reset())} />
        : <OverlayMetricView state={state} page={config.metricPage} />}</div>
      <p className="overlay-note">{tr('O DPS considera toda a luta e congela ao sair de combate. Se o sinal não chegar, ele congela após 15 s sem atividade; o próximo dano inicia outra sessão.', 'DPS covers the full encounter and freezes when leaving combat. After 15s of inactivity it freezes; the next hit starts a new session.')}</p>
    </section>
    <section className="overlay-tab-panel" id="meter-view-sources" role="tabpanel" aria-labelledby="meter-tab-sources" hidden={tab !== 'sources'}>
      <OverlaySourcesView state={state}
        onSelectSegment={groupSegmentId => configure({ groupSegmentId })}
        onSelectEncounter={groupEncounterId => configure({ groupEncounterId })} />
    </section>
    <section className="overlay-tab-panel" id="meter-view-history" role="tabpanel" aria-labelledby="meter-tab-history" hidden={tab !== 'history'}>
      <OverlayHistoryView state={state} />
    </section>
    <section className="overlay-tab-panel" id="meter-view-buffs" role="tabpanel" aria-labelledby="meter-tab-buffs" hidden={tab !== 'buffs'}>
      <OverlayBuffView state={state} active={tab === 'buffs'} />
    </section>
    <section className="overlay-tab-panel" id="meter-view-deaths" role="tabpanel" aria-labelledby="meter-tab-deaths" hidden={tab !== 'deaths'}>
      <OverlayDeathView state={state} active={tab === 'deaths'} />
    </section>
    <section className="overlay-tab-panel" id="meter-view-settings" role="tabpanel" aria-labelledby="meter-tab-settings" hidden={tab !== 'settings'}>
      <div className="overlay-settings-grid overlay-inspector">
        <section><h2>{tr('Reconhecimento do personagem', 'Character detection')}</h2>
          <div className="overlay-identification" data-phase={state.identification?.phase ?? 'idle'}>
            <div className="overlay-identification-heading"><div><strong>{state.identification?.phase === 'confirmed' ? tr('Personagem vinculado', 'Character linked') : tr('Reconhecimento automático', 'Auto-detection')}</strong>
              <span>{Math.round(state.identification?.progress ?? 0)}% {tr('concluído', 'complete')}</span></div>
              <button className="overlay-primary" onClick={() => act(() => window.overlayAPI.identify())}>{tr('Forçar reconhecimento', 'Force detection')}</button></div>
            <div className="overlay-identification-progress" role="progressbar" aria-label={tr('Progresso do reconhecimento', 'Detection progress')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={state.identification?.progress ?? 0}>
              <span style={{ width: `${state.identification?.progress ?? 0}%` }} /></div>
            <ol>{state.identification?.steps.map(step => <li key={step.id} data-state={step.state}><i aria-hidden="true" />
              <div><strong>{step.label}</strong><span>{step.detail}</span></div></li>)}</ol>
          </div>
          <p>{tr('Você não precisa digitar nome ou código. Abra a ficha de atributos uma vez após entrar no personagem; se ela não chegar, o app tenta entidade local e sequência solo de dano.', 'No manual setup required. Open your Character Stats window once after logging in; otherwise the app auto-detects from local entity and combat packets.')}</p>
          <h2 className="overlay-subheading">{tr('Atalhos', 'Hotkeys')}</h2>
          <dl><dt>{tr('Voltar ao atual', 'Back to live')}</dt><dd>Ctrl + Shift + F8</dd><dt>{tr('Travar / editar', 'Lock / unlock')}</dt><dd>Ctrl + Shift + F9</dd><dt>{tr('Mostrar / ocultar', 'Show / hide')}</dt><dd>Ctrl + Shift + F10</dd><dt>{tr('Painel de ajustes', 'Settings panel')}</dt><dd>Ctrl + Shift + F11</dd></dl>
        </section>
        <section><h2>{tr('Overlays sobre o jogo', 'In-Game Overlays')}</h2>
          <OverlayCombatSettings config={config} configure={configure} />
          <label className="overlay-switch"><input type="checkbox" checked={config.skillsVisible} onChange={event => configure({ skillsVisible: event.target.checked })} />{tr('Mostrar painel de combate no jogo', 'Show in-game combat overlay')}</label>
          <label className="overlay-switch"><input type="checkbox" checked={config.singleWindow !== false} onChange={event => configure({ singleWindow: event.target.checked })} />{tr('Janela única de combate', 'Single combat window')}</label>
          <p>{tr('O resumo, ranking do grupo e detalhe por habilidade/alvo ficam na mesma janela. Ajustes continuam nesta tela do app.', 'Summary, party ranking, and skill/target breakdown stay in one window. Settings remain in this app screen.')}</p>
          <label className="overlay-switch"><input type="checkbox" checked={config.locked} onChange={event => configure({ locked: event.target.checked })} />{tr('Travar e passar cliques ao jogo', 'Lock & click-through to game')}</label>
          <label className="overlay-switch"><input type="checkbox" checked={Boolean(config.groupByName)} onChange={event => configure({ groupByName: event.target.checked })} />Agrupar habilidades de mesmo nome</label>
          <p>Consolida no gráfico as variações e IDs que têm o mesmo nome de habilidade.</p>
          <label>Fonte do texto <select aria-label="Fonte do texto do overlay" value={config.fontFamily ?? 'Inter'}
            onChange={event => configure({ fontFamily: event.target.value as NonNullable<typeof config.fontFamily> })}>
            {overlayFonts.map(font => <option key={font.value} value={font.value}>{font.label}</option>)}
          </select></label>
          <label>Opacidade <span>{Math.round(config.opacity * 100)}%</span><input aria-label="Opacidade" type="range" min="25" max="100" value={config.opacity * 100} onChange={event => configure({ opacity: Number(event.target.value) / 100 })} /></label>
          <label>Escala <span>{Math.round(config.scale * 100)}%</span><input aria-label="Escala" type="range" min="75" max="150" value={config.scale * 100} onChange={event => configure({ scale: Number(event.target.value) / 100 })} /></label>
          <label>Margem horizontal do gráfico <span>{config.chartPadding ?? 12} px</span><input aria-label="Margem horizontal do gráfico" type="range" min="0" max="32" step="1" value={config.chartPadding ?? 12} onChange={event => configure({ chartPadding: Number(event.target.value) })} /></label>
          <label>Margem vertical do gráfico <span>{config.chartPaddingVertical ?? 10} px</span><input aria-label="Margem vertical do gráfico" type="range" min="0" max="32" step="1" value={config.chartPaddingVertical ?? 10} onChange={event => configure({ chartPaddingVertical: Number(event.target.value) })} /></label>
          <p>Ajuste as distâncias laterais e acima/abaixo do conteúdo em cada linha do gráfico.</p>
          <OverlayLayoutMap config={config} attached={Boolean(state.game?.attached)} gameBounds={state.game?.bounds} configure={configure} />
          <p>O mapa usa a área útil da janela do TL. A âncora é o marcador ⌖ no canto do painel; os controles numéricos continuam disponíveis no painel rápido.</p>
        </section>
      </div>
      <div className="overlay-help-sections">
        <details className="overlay-requirements"><summary>Requisitos e compatibilidade</summary>
          <ul><li>Motor de captura já embutido no app (não precisa instalar Python).</li><li><a href="https://npcap.com/#download" target="_blank" rel="noreferrer">Npcap com Loopback disponível</a>. Versão testada: 1.89.</li>
            <li>Funciona automaticamente tanto em <strong>conexão direta (sem ExitLag)</strong> quanto com <strong>ExitLag / NoPing / GearUP</strong>.</li></ul>
          <p>Apenas o driver Npcap precisa ser instalado separadamente. Python, Node.js, Git, Razer e log de combate não são necessários.</p>
          <p>Use janela ou janela sem bordas para conferir os painéis. Tela cheia exclusiva não foi validada.</p>
        </details>
        <details><summary>Revisar uma captura</summary>
          <div className="overlay-replay-controls"><label>Velocidade<select aria-label="Velocidade da reprodução" value={speed} onChange={event => setSpeed(Number(event.target.value))}>
            {[1, 5, 20, 100].map(value => <option key={value} value={value}>{value}×</option>)}
          </select></label><button onClick={() => act(() => window.overlayAPI.replay(speed))}>Reproduzir captura</button></div>
          <p>Reprodução identificada; iniciar outra leitura reinicia o acumulado atual.</p>
        </details>
        <details><summary>Logs de habilidades sem nome <span>{number(state.unknownSkillLog?.ids ?? 0)} IDs</span></summary>
          <p>{number(state.unknownSkillLog?.events ?? 0)} eventos gravados nesta execução para mapeamento.</p>
          {state.unknownSkillLog?.directory && <p className="overlay-log-path">{state.unknownSkillLog.directory}</p>}
          {state.unknownSkillLog?.error && <p role="alert">{state.unknownSkillLog.error}</p>}
        </details>
        <details><summary>Diagnóstico de Vanguarda <span>experimental</span></summary>
          <label className="overlay-switch"><input type="checkbox" checked={Boolean(config.rosterDiagnostics)} onChange={event => configure({ rosterDiagnostics: event.target.checked })} />Capturar candidatos de roster na próxima leitura</label>
          <p>Opt-in e limitado: salva apenas opcode, IDs de entidade e nomes curtos candidatos; não salva PCAP nem corpo dos pacotes. Ative antes de iniciar a leitura e desligue após a coleta.</p>
          {state.rosterDiagnostic?.file && <p>{number(state.rosterDiagnostic.events)} candidatos em <span className="overlay-log-path">{state.rosterDiagnostic.file}</span></p>}
          {state.rosterDiagnostic?.error && <p role="alert">{state.rosterDiagnostic.error}</p>}
        </details>
      </div>
    </section>
  </div>
}

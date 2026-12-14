import React, { useMemo } from 'react'
import type { Build, CharacterProfile } from '../engine/types'
import { useSettings, type PlayerGoal } from '../store/useSettings'
import { buildCoachReport, PLAYER_GOAL_META, type TrafficLight } from '../engine/buildCoach'
import { useLangText } from '../i18n/useT'

type TargetPage = 'bisoptimizer' | 'character' | 'comparator' | 'settings' | 'overlays'

interface Props {
  activeBuild: Build | null
  activeChar: CharacterProfile | null
  onNavigate: (page: TargetPage) => void
}

const LIGHT_COLORS: Record<TrafficLight, { dot: string; bg: string; border: string; text: string }> = {
  green:  { dot: '#3dd68c', bg: 'rgba(61,214,140,0.1)',  border: 'rgba(61,214,140,0.35)', text: '#a7f3d0' },
  yellow: { dot: '#fbbf24', bg: 'rgba(251,191,36,0.1)',  border: 'rgba(251,191,36,0.35)', text: '#fde68a' },
  red:    { dot: '#f87171', bg: 'rgba(248,113,113,0.1)', border: 'rgba(248,113,113,0.35)', text: '#fecaca' },
}

const GOALS: PlayerGoal[] = ['pve-boss', 'pve-dungeon', 'pvp-small', 'pvp-gvg']

export function BuildCoachPanel({ activeBuild, activeChar, onNavigate }: Props): React.ReactElement {
  const { playerGoal, setPlayerGoal } = useSettings()
  const { lang, isEn, tr } = useLangText()

  const report = useMemo(
    () => buildCoachReport(activeBuild, activeChar, playerGoal, lang),
    [activeBuild, activeChar, playerGoal, lang],
  )

  return (
    <section
      style={{
        marginTop: '1rem',
        padding: '1.1rem 1.25rem',
        borderRadius: 12,
        background: 'var(--bg-panel)',
        border: '1px solid rgba(212,175,55,0.28)',
      }}
    >
      {/* Cabeçalho + Seletor de Objetivo em 1 clique */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap', marginBottom: '0.9rem' }}>
        <div>
          <div style={{ fontSize: '0.7rem', textTransform: 'uppercase', letterSpacing: '0.12em', color: 'var(--gold-l)', fontWeight: 700 }}>
            {tr('GUIA RÁPIDO DA SUA BUILD', 'QUICK BUILD COACH')}
          </div>
          <h2 style={{ margin: '0.15rem 0 0', fontSize: '1.05rem', color: 'var(--text-primary)' }}>
            {activeBuild
              ? tr(`Diagnóstico: ${activeBuild.name}`, `Diagnosis: ${activeBuild.name}`)
              : tr('Bem-vindo! Escolha seu objetivo e sincronize seu personagem', 'Welcome! Pick your goal and sync your character')}
          </h2>
        </div>

        <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
          {GOALS.map(g => {
            const meta = PLAYER_GOAL_META[g]
            const active = playerGoal === g
            return (
              <button
                key={g}
                onClick={() => setPlayerGoal(g)}
                title={isEn ? meta.shortDescEn : meta.shortDesc}
                style={{
                  padding: '0.32rem 0.65rem',
                  borderRadius: 8,
                  fontSize: '0.74rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                  border: active ? '1px solid var(--gold)' : '1px solid rgba(255,255,255,0.12)',
                  background: active ? 'rgba(212,175,55,0.16)' : 'rgba(255,255,255,0.04)',
                  color: active ? 'var(--gold-l)' : 'var(--text-soft)',
                }}
              >
                {meta.icon} {isEn ? meta.labelEn : meta.label}
              </button>
            )
          })}
        </div>
      </div>

      {!report ? (
        /* Onboarding visual em 3 passos quando ainda não há build sincronizada */
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.75rem' }}>
          <div style={{ padding: '0.85rem', borderRadius: 10, background: 'var(--bg-card)', border: '1px solid var(--border)' }}>
            <div style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--gold-l)' }}>{tr('PASSO 1 · OBJETIVO', 'STEP 1 · GOAL')}</div>
            <div style={{ fontWeight: 700, marginTop: 4 }}>{PLAYER_GOAL_META[playerGoal].icon} {isEn ? PLAYER_GOAL_META[playerGoal].labelEn : PLAYER_GOAL_META[playerGoal].label}</div>
            <p style={{ margin: '4px 0 0', fontSize: '0.78rem', color: 'var(--text-muted)' }}>
              {isEn ? PLAYER_GOAL_META[playerGoal].shortDescEn : PLAYER_GOAL_META[playerGoal].shortDesc}
            </p>
          </div>
          <div style={{ padding: '0.85rem', borderRadius: 10, background: 'var(--bg-card)', border: '1px solid var(--border)' }}>
            <div style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--gold-l)' }}>{tr('PASSO 2 · SINCRONIZAR', 'STEP 2 · SYNC')}</div>
            <div style={{ fontWeight: 700, marginTop: 4 }}>{tr('Ligue o Overlay e relogue', 'Start Overlay & relog')}</div>
            <p style={{ margin: '4px 0 0', fontSize: '0.78rem', color: 'var(--text-muted)' }}>
              {tr('Com o Overlay ligado acima, volte para a tela de seleção de personagem no jogo e entre de novo.', 'With the Overlay running above, go back to character select in-game and log back in.')}
            </p>
          </div>
          <div style={{ padding: '0.85rem', borderRadius: 10, background: 'var(--bg-card)', border: '1px solid var(--border)' }}>
            <div style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--gold-l)' }}>{tr('PASSO 3 · ORIENTAÇÃO', 'STEP 3 · QUICK WINS')}</div>
            <div style={{ fontWeight: 700, marginTop: 4 }}>{tr('Receba suas Vitórias Rápidas', 'Get your Quick Wins')}</div>
            <p style={{ margin: '4px 0 0', fontSize: '0.78rem', color: 'var(--text-muted)' }}>
              {tr('Mostraremos automaticamente o que trocar grátis do seu baú e qual peça farmar primeiro.', 'We automatically highlight free upgrades sitting in your storage and what to farm next.')}
            </p>
          </div>
        </div>
      ) : (
        <>
          {/* Semáforo de 4 indicadores com tooltip educativo */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '0.65rem', marginBottom: '0.95rem' }}>
            {report.indicators.map(ind => {
              const palette = LIGHT_COLORS[ind.status]
              return (
                <div
                  key={ind.key}
                  title={ind.tooltip}
                  style={{
                    padding: '0.7rem 0.85rem',
                    borderRadius: 10,
                    background: palette.bg,
                    border: `1px solid ${palette.border}`,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                    <span style={{ fontSize: '0.74rem', fontWeight: 700, color: 'var(--text-soft)' }}>
                      {ind.label}
                    </span>
                    <span style={{ width: 9, height: 9, borderRadius: '50%', background: palette.dot, boxShadow: `0 0 6px ${palette.dot}` }} />
                  </div>
                  <div className="font-mono" style={{ fontSize: '1.15rem', fontWeight: 800, color: palette.text, marginTop: 4 }}>
                    {ind.valueText}
                  </div>
                  <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)', marginTop: 4, lineHeight: 1.35 }}>
                    {ind.advice}
                  </div>
                </div>
              )
            })}
          </div>

          {/* Top 3 Vitórias Rápidas */}
          <div style={{ fontSize: '0.72rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.1em', color: 'var(--text-muted)', marginBottom: '0.5rem' }}>
            {tr('🏆 O QUE FAZER AGORA (VITÓRIAS RÁPIDAS)', '🏆 WHAT TO DO NEXT (QUICK WINS)')}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))', gap: '0.7rem' }}>
            {report.quickWins.map(win => (
              <div
                key={win.id}
                style={{
                  padding: '0.85rem 0.95rem',
                  borderRadius: 10,
                  background: 'var(--bg-card)',
                  border: win.kind === 'free-swap' ? '1px solid rgba(61,214,140,0.45)' : '1px solid var(--border)',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: '0.6rem',
                }}
              >
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                    <span style={{ fontSize: '0.66rem', fontWeight: 800, color: win.kind === 'free-swap' ? '#3dd68c' : 'var(--gold-l)', letterSpacing: '0.06em' }}>
                      {win.badge}
                    </span>
                    {win.impactLabel && (
                      <span
                        className="font-mono"
                        style={{
                          fontSize: '0.7rem',
                          fontWeight: 800,
                          padding: '1px 7px',
                          borderRadius: 99,
                          background: 'rgba(61,214,140,0.14)',
                          color: '#3dd68c',
                        }}
                      >
                        {win.impactLabel}
                      </span>
                    )}
                  </div>
                  <div style={{ fontWeight: 700, fontSize: '0.88rem', color: 'var(--text-primary)', marginTop: 5 }}>
                    {win.title}
                  </div>
                  <p style={{ margin: '4px 0 0', fontSize: '0.76rem', color: 'var(--text-muted)', lineHeight: 1.4 }}>
                    {win.detail}
                  </p>
                </div>

                <button
                  onClick={() => onNavigate(win.targetPage)}
                  style={{
                    alignSelf: 'flex-start',
                    padding: '0.35rem 0.75rem',
                    borderRadius: 6,
                    fontSize: '0.75rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    border: '1px solid rgba(212,175,55,0.5)',
                    background: 'rgba(212,175,55,0.12)',
                    color: 'var(--gold-l)',
                  }}
                >
                  {win.actionLabel} →
                </button>
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  )
}

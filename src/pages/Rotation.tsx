import React, { useEffect, useMemo, useState } from 'react'
import { useBuilds } from '../store/useBuilds'
import { useOverlay } from '../hooks/useOverlay'
import { useLangText } from '../i18n/useT'
import {
  WEAPON_CATEGORY_LABELS_PT,
  getWeaponCategoryLabel,
} from '../engine/equipmentCatalog'
import { SKILL_CORES_CATALOG } from '../engine/skillCoresCatalog'
import { SKILL_CORE_EFFECTS } from '../engine/skillCoreEffects'
import {
  extractOverlayPullFingerprint,
  extractPullFingerprintsFromEncounters,
  isPullCompatibleWithWeapons,
  type OverlayPullFingerprint,
} from '../engine/rotationProfile'
import {
  ARCHITECT_META_PRESETS,
  ARCHITECT_SKILL_BY_ID,
  analyzeRotationBar,
  buildRecommendedBar,
  getActiveSkillsForPair,
  getPassiveSkillsForPair,
  toSimulatedSkillDefs,
  type ArchitectSkill,
  type CustomSavedRotation,
  type SkillRole,
} from '../engine/rotationArchitect'
import { COMMUNITY_BUILDS, type CommunitySharedBuild } from '../engine/hotData'
import type { BuildSkillCores } from '../engine/types'

const CUSTOM_ROTATIONS_FILE = 'custom-rotations.json'

const ROLE_META: Record<SkillRole, { labelPt: string; labelEn: string; color: string; bg: string }> = {
  buff:      { labelPt: 'Buff',      labelEn: 'Buff',      color: '#60a5fa', bg: 'rgba(96,165,250,0.14)' },
  debuff:    { labelPt: 'Debuff',    labelEn: 'Debuff',    color: '#f59e0b', bg: 'rgba(245,158,11,0.14)' },
  burst:     { labelPt: 'Burst',     labelEn: 'Burst',     color: '#f87171', bg: 'rgba(248,113,113,0.14)' },
  reset:     { labelPt: 'Reset CD',  labelEn: 'CD Reset',  color: '#c084fc', bg: 'rgba(192,132,252,0.16)' },
  filler:    { labelPt: 'Filler',    labelEn: 'Filler',    color: '#94a3b8', bg: 'rgba(148,163,184,0.14)' },
  sustain:   { labelPt: 'Sustain',   labelEn: 'Sustain',   color: '#34d399', bg: 'rgba(52,211,153,0.14)' },
  passive:   { labelPt: 'Passiva',   labelEn: 'Passive',   color: '#a78bfa', bg: 'rgba(167,139,250,0.14)' },
  defensive: { labelPt: 'Defensiva', labelEn: 'Defensive', color: '#38bdf8', bg: 'rgba(56,189,248,0.14)' },
}

const TAG_LABELS: Record<string, { pt: string; en: string; color: string }> = {
  bleed:       { pt: 'Sangramento', en: 'Bleed',       color: '#f87171' },
  poison:      { pt: 'Veneno',      en: 'Poison',      color: '#4ade80' },
  curse:       { pt: 'Maldição',    en: 'Curse',       color: '#c084fc' },
  burn:        { pt: 'Queimadura',  en: 'Burn',        color: '#fb923c' },
  thunder:     { pt: 'Trovão',      en: 'Thunder',     color: '#38bdf8' },
  gale:        { pt: 'Ventania',    en: 'Gale',        color: '#2dd4bf' },
  mark:        { pt: 'Marca',       en: 'Mark',        color: '#fbbf24' },
  offhand:     { pt: 'Off-Hand',    en: 'Off-Hand',    color: '#e879f9' },
  reset_cd:    { pt: 'Reset CD',    en: 'CD Reset',    color: '#a78bfa' },
  detonate:    { pt: 'Detona',      en: 'Detonate',    color: '#fb7185' },
  dot:         { pt: 'DoT',         en: 'DoT',         color: '#facc15' },
  buff:        { pt: 'Buff',        en: 'Buff',        color: '#60a5fa' },
  debuff:      { pt: 'Debuff',      en: 'Debuff',      color: '#f59e0b' },
  heal_shield: { pt: 'Cura/Escudo', en: 'Heal/Shield', color: '#34d399' },
  mana:        { pt: 'Mana',        en: 'Mana',        color: '#818cf8' },
  aoe:         { pt: 'AoE',         en: 'AoE',         color: '#94a3b8' },
  burst:       { pt: 'Burst',       en: 'Burst',       color: '#fca5a5' },
}

const ALL_WEAPONS = Object.keys(WEAPON_CATEGORY_LABELS_PT)

const SKILL_ICON_ASSETS = import.meta.glob<string>('../assets/skills/*.{webp,png}', {
  eager: true,
  query: '?url',
  import: 'default',
})

function skillIconSrc(iconFile?: string): string | null {
  if (!iconFile) return null
  return SKILL_ICON_ASSETS[`../assets/skills/${iconFile}`] ?? null
}

type SectionTab = 'bar' | 'synergy' | 'timeline'

export function Rotation(): React.ReactElement {
  const { isEn, tr } = useLangText()
  const { builds, activeBuildId } = useBuilds()
  const { state: overlayState } = useOverlay()

  const activeBuild = activeBuildId ? builds[activeBuildId] : Object.values(builds)[0]

  const defaultMeta = ARCHITECT_META_PRESETS[0]
  const [selectedPresetId, setSelectedPresetId] = useState<string>(defaultMeta.id)
  const [weaponMain, setWeaponMain] = useState<string>(defaultMeta.weaponMain)
  const [weaponOff, setWeaponOff] = useState<string>(defaultMeta.weaponOff)
  const [mode, setMode] = useState<'pve' | 'pvp'>(defaultMeta.mode)
  const [skillCores, setSkillCores] = useState<BuildSkillCores>({ ...defaultMeta.skillCores })
  const [cdrPct, setCdrPct] = useState<number>(() => Math.round(activeBuild?.stats?.cdrPct ?? 35))
  const [attackSpeedPct, setAttackSpeedPct] = useState<number>(() => Math.round(activeBuild?.stats?.attackSpeedPct ?? 25))
  const [activeTab, setActiveTab] = useState<SectionTab>('bar')

  const initialBar = useMemo(
    () => buildRecommendedBar(defaultMeta.weaponMain, defaultMeta.weaponOff, defaultMeta.mode, defaultMeta.skillCores),
    [],
  )
  const [activeSkillIds, setActiveSkillIds] = useState<string[]>(initialBar.activeSkillIds)
  const [passiveSkillIds, setPassiveSkillIds] = useState<string[]>(initialBar.passiveSkillIds)
  const [selectedSpecIds, setSelectedSpecIds] = useState<string[]>(initialBar.selectedSpecIds)
  const [focusedSkillId, setFocusedSkillId] = useState<string | null>(initialBar.activeSkillIds[0] ?? null)
  const [showPickerTab, setShowPickerTab] = useState<'active' | 'passive' | null>(null)

  const [savedPulls, setSavedPulls] = useState<OverlayPullFingerprint[]>([])
  const [selectedPullId, setSelectedPullId] = useState<string>('')
  const [savedRotations, setSavedRotations] = useState<CustomSavedRotation[]>([])
  const [statusMsg, setStatusMsg] = useState<string | null>(null)
  const [isGenerating, setIsGenerating] = useState<boolean>(false)
  const [justGenerated, setJustGenerated] = useState<boolean>(false)

  const [shareOpen, setShareOpen] = useState<boolean>(false)
  const [shareTitle, setShareTitle] = useState<string>('')
  const [shareAuthor, setShareAuthor] = useState<string>('')
  const [shareGuild, setShareGuild] = useState<string>('')
  const [shareSummary, setShareSummary] = useState<string>('')
  const [shareSending, setShareSending] = useState<boolean>(false)

  function flash(msg: string) {
    setStatusMsg(msg)
    setTimeout(() => setStatusMsg((cur) => (cur === msg ? null : cur)), 5000)
  }

  useEffect(() => {
    void (async () => {
      try {
        const rawPulls = await window.dataAPI?.read?.('overlay-encounters.json')
        const fps = extractPullFingerprintsFromEncounters(rawPulls)
        setSavedPulls(fps)
        if (fps.length > 0) setSelectedPullId(fps[0].id)
      } catch { /* sem pulls salvos */ }
      try {
        const rawRots = await window.dataAPI?.read?.(CUSTOM_ROTATIONS_FILE)
        if (Array.isArray(rawRots)) setSavedRotations(rawRots as CustomSavedRotation[])
      } catch { /* sem rotações salvas */ }
    })()
  }, [])

  const availablePulls = useMemo(() => {
    const live = extractOverlayPullFingerprint(overlayState.session, 'live_session')
    return live ? [live, ...savedPulls] : savedPulls
  }, [overlayState.session, savedPulls])

  const selectedPull = useMemo(
    () => availablePulls.find((p) => p.id === selectedPullId) ?? null,
    [availablePulls, selectedPullId],
  )
  const pullCompat = useMemo(
    () => isPullCompatibleWithWeapons(selectedPull, weaponMain, weaponOff),
    [selectedPull, weaponMain, weaponOff],
  )

  const poolActive = useMemo(() => getActiveSkillsForPair(weaponMain, weaponOff), [weaponMain, weaponOff])
  const poolPassive = useMemo(() => getPassiveSkillsForPair(weaponMain, weaponOff), [weaponMain, weaponOff])

  const coresBySlot = useMemo(() => {
    const pair = new Set([weaponMain, weaponOff].filter(Boolean))
    const matchesWeapon = (c: (typeof SKILL_CORES_CATALOG)[number]) => {
      const reqW = c.weaponCategory || SKILL_CORE_EFFECTS[c.id]?.requiredWeapon
      if (!reqW) return false
      return pair.has(reqW)
    }
    const weaponCores = SKILL_CORES_CATALOG.filter((c) => c.slot === 'weapon' && matchesWeapon(c))
    const gearCores = SKILL_CORES_CATALOG.filter((c) => c.slot !== 'weapon' && matchesWeapon(c))
    return { weapon: weaponCores, armor: gearCores, accessory: gearCores }
  }, [weaponMain, weaponOff])

  const activeMetaPreset = useMemo(
    () => ARCHITECT_META_PRESETS.find((p) => p.id === selectedPresetId) ?? null,
    [selectedPresetId],
  )
  const activeCommunityBuild = useMemo(
    () => COMMUNITY_BUILDS.find((b) => `comm:${b.id}` === selectedPresetId) ?? null,
    [selectedPresetId],
  )

  const analysis = useMemo(
    () =>
      analyzeRotationBar({
        activeSkillIds,
        passiveSkillIds,
        selectedSpecIds,
        skillCores,
        cdrPct,
        attackSpeedPct,
        weaponMain,
        weaponOff,
        overlayPull: pullCompat.compatible ? selectedPull : null,
      }),
    [activeSkillIds, passiveSkillIds, selectedSpecIds, skillCores, cdrPct, attackSpeedPct, weaponMain, weaponOff, pullCompat.compatible, selectedPull],
  )

  const activeSkills = useMemo(
    () => activeSkillIds.map((id) => ARCHITECT_SKILL_BY_ID.get(id)).filter((s): s is ArchitectSkill => Boolean(s)),
    [activeSkillIds],
  )
  const passiveSkills = useMemo(
    () => passiveSkillIds.map((id) => ARCHITECT_SKILL_BY_ID.get(id)).filter((s): s is ArchitectSkill => Boolean(s)),
    [passiveSkillIds],
  )
  const focusedSkill = focusedSkillId ? ARCHITECT_SKILL_BY_ID.get(focusedSkillId) ?? activeSkills[0] ?? null : activeSkills[0] ?? null
  const missingCoreAlerts = useMemo(() => analysis.coreAlerts.filter((a) => a.missing), [analysis.coreAlerts])

  function regenerateBar(wMain: string, wOff: string, nextMode: 'pve' | 'pvp', nextCores: BuildSkillCores, showFeedback = false) {
    const apply = () => {
      const rec = buildRecommendedBar(wMain, wOff, nextMode, nextCores, cdrPct, attackSpeedPct)
      setActiveSkillIds(rec.activeSkillIds)
      setPassiveSkillIds(rec.passiveSkillIds)
      setSelectedSpecIds(rec.selectedSpecIds)
      setFocusedSkillId(rec.activeSkillIds[0] ?? null)
      if (showFeedback) {
        setIsGenerating(false)
        setJustGenerated(true)
        setTimeout(() => setJustGenerated(false), 1400)
        const combo = `${getWeaponCategoryLabel(wMain, isEn)} + ${getWeaponCategoryLabel(wOff, isEn)}`
        flash(
          isEn
            ? `Bar updated for ${combo} (${rec.activeSkillIds.length}/12 actives · ${rec.passiveSkillIds.length} passives · CDR ${cdrPct}% / Atk Spd ${attackSpeedPct}%).`
            : `Barra atualizada para ${combo} (${rec.activeSkillIds.length}/12 ativas · ${rec.passiveSkillIds.length} passivas · CDR ${cdrPct}% / Vel. Atq ${attackSpeedPct}%).`,
        )
      }
    }
    if (showFeedback) {
      setIsGenerating(true)
      setJustGenerated(false)
      setTimeout(apply, 360)
    } else {
      apply()
    }
  }

  function applyCommunityBuild(cb: CommunitySharedBuild) {
    setSelectedPresetId(`comm:${cb.id}`)
    setWeaponMain(cb.weaponMain)
    setWeaponOff(cb.weaponOff)
    setMode(cb.mode)
    setSkillCores({ ...cb.skillCores })
    const validActives = cb.activeSkillIds.filter((id) => ARCHITECT_SKILL_BY_ID.has(id))
    const validPassives = cb.passiveSkillIds.filter((id) => ARCHITECT_SKILL_BY_ID.has(id))
    if (validActives.length > 0) {
      setActiveSkillIds(validActives)
      setPassiveSkillIds(validPassives)
      setSelectedSpecIds(cb.selectedSpecIds ?? [])
      setFocusedSkillId(validActives[0])
    } else {
      regenerateBar(cb.weaponMain, cb.weaponOff, cb.mode, cb.skillCores)
    }
  }

  function buildCommunityPayload(): CommunitySharedBuild {
    const comboName = `${getWeaponCategoryLabel(weaponMain, false)} + ${getWeaponCategoryLabel(weaponOff, false)}`
    const slug = `${weaponMain}_${weaponOff}_${Date.now()}`.toLowerCase()
    return {
      id: `comm_${slug}`,
      title: shareTitle.trim() || `${comboName} (${mode.toUpperCase()})`,
      author: shareAuthor.trim() || 'Anônimo',
      guild: shareGuild.trim() || undefined,
      weaponMain,
      weaponOff,
      mode,
      patch: '4.20.0',
      summary: shareSummary.trim() || `Barra ${comboName} (${mode.toUpperCase()}) · ${activeSkillIds.length} ativas · ${analysis.totalSpecPoints}/100 pts.`,
      skillCores,
      activeSkillIds,
      passiveSkillIds,
      selectedSpecIds,
      createdAt: new Date().toISOString(),
    }
  }

  async function handleSubmitCommunity(e: React.FormEvent) {
    e.preventDefault()
    if (shareSending) return
    setShareSending(true)
    try {
      const payload = buildCommunityPayload()
      const msg = [
        `🌐 [SUBMISSÃO COMUNIDADE] ${payload.title}`,
        `Autor: ${payload.author}${payload.guild ? ` (${payload.guild})` : ''} | ${payload.weaponMain} + ${payload.weaponOff} (${payload.mode.toUpperCase()})`,
        `Resumo: ${payload.summary}`,
        '```json',
        JSON.stringify(payload),
        '```',
      ].join('\n')
      const res = await window.dataAPI?.sendFeedback?.({
        category: 'build',
        message: msg,
        playerName: payload.author,
        activePage: 'rotation-community',
        includeLogs: false,
      })
      if (res?.ok) {
        setShareOpen(false)
        setShareTitle('')
        setShareSummary('')
        flash(
          tr(
            'Build enviada para revisão! Assim que aprovada, entra automaticamente no Hot-Data OTA de todos os jogadores.',
            'Build submitted for review! Once approved, it goes live via Hot-Data OTA for all players.',
          ),
        )
      } else {
        flash(res?.error || tr('Não foi possível enviar agora — use "Copiar JSON".', 'Could not send now — use "Copy JSON".'))
      }
    } catch {
      flash(tr('Erro ao enviar — use "Copiar JSON" para compartilhar no Discord.', 'Send error — use "Copy JSON".'))
    } finally {
      setShareSending(false)
    }
  }

  function applyMetaPreset(id: string) {
    setSelectedPresetId(id)
    const p = ARCHITECT_META_PRESETS.find((x) => x.id === id)
    if (!p) return
    setWeaponMain(p.weaponMain)
    setWeaponOff(p.weaponOff)
    setMode(p.mode)
    setSkillCores({ ...p.skillCores })
    regenerateBar(p.weaponMain, p.weaponOff, p.mode, p.skillCores)
  }

  function handleWeaponChange(slot: 'main' | 'off', nextW: string) {
    setSelectedPresetId('custom')
    const wM = slot === 'main' ? nextW : weaponMain
    const wO = slot === 'off' ? nextW : weaponOff
    if (slot === 'main') setWeaponMain(nextW)
    else setWeaponOff(nextW)
    const nextCores: BuildSkillCores = {}
    setSkillCores(nextCores)
    regenerateBar(wM, wO, mode, nextCores)
  }

  function toggleActiveSkill(skillId: string) {
    setActiveSkillIds((prev) => {
      if (prev.includes(skillId)) return prev.filter((id) => id !== skillId)
      if (prev.length >= 12) {
        flash(tr('Barra cheia (12/12). Remova uma skill antes de adicionar outra.', 'Bar full (12/12). Remove a skill first.'))
        return prev
      }
      setFocusedSkillId(skillId)
      return [...prev, skillId]
    })
  }

  function togglePassiveSkill(skillId: string) {
    setPassiveSkillIds((prev) => {
      if (prev.includes(skillId)) return prev.filter((id) => id !== skillId)
      if (prev.length >= 8) {
        flash(tr('Limite de 8 passivas atingido.', '8 passives limit reached.'))
        return prev
      }
      return [...prev, skillId]
    })
  }

  function toggleSpec(skill: ArchitectSkill, specId: string) {
    const spec = skill.specializations.find((s) => s.id === specId)
    if (!spec) return
    setSelectedSpecIds((prev) => {
      if (prev.includes(specId)) return prev.filter((id) => id !== specId)
      let next = prev
      if (spec.groupId) {
        const sameGroupIds = new Set(skill.specializations.filter((s) => s.groupId === spec.groupId).map((s) => s.id))
        next = prev.filter((id) => !sameGroupIds.has(id))
      }
      return [...next, specId]
    })
  }

  async function handleSaveForBis() {
    const comboName = `${getWeaponCategoryLabel(weaponMain, isEn)} + ${getWeaponCategoryLabel(weaponOff, isEn)}`
    const label = activeMetaPreset
      ? (isEn ? activeMetaPreset.nameEn : activeMetaPreset.namePt)
      : `${comboName} (${mode.toUpperCase()})`
    const entry: CustomSavedRotation = {
      id: `rot_${weaponMain}_${weaponOff}_${mode}_${Date.now()}`,
      name: label,
      weaponMain,
      weaponOff,
      mode,
      activeSkillIds,
      passiveSkillIds,
      selectedSpecIds,
      skillCores,
      createdAt: new Date().toISOString(),
      skills: toSimulatedSkillDefs(activeSkillIds, weaponMain, weaponOff),
    }
    const nextList = [entry, ...savedRotations.filter((r) => !(r.weaponMain === weaponMain && r.weaponOff === weaponOff && r.mode === mode))].slice(0, 12)
    setSavedRotations(nextList)
    try {
      await window.dataAPI?.write?.(CUSTOM_ROTATIONS_FILE, nextList)
      flash(
        tr(
          `Rotação "${label}" salva! Agora ela aparece no seletor de Simulação do Otimizador de BiS.`,
          `Rotation "${label}" saved! Select it in the BiS Optimizer simulation dropdown.`,
        ),
      )
    } catch {
      flash(tr('Não foi possível salvar em disco.', 'Could not save to disk.'))
    }
  }

  const secondaryBtnStyle: React.CSSProperties = {
    background: 'rgba(255,255,255,0.04)',
    border: '1px solid rgba(255,255,255,0.14)',
    color: 'var(--text-soft)',
    borderRadius: 7,
    padding: '0.4rem 0.75rem',
    fontSize: '0.75rem',
    fontWeight: 600,
    cursor: 'pointer',
  }

  return (
    <div style={{ height: '100%', overflowY: 'auto', padding: '1.1rem 1.75rem 2.5rem' }}>
      <style>{`@keyframes tlSpin { to { transform: rotate(360deg); } }`}</style>
      <div style={{ maxWidth: 1320, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
      {/* ── FLUXO GUIADO DE PREENCHIMENTO (PASSO 1 → PASSO 2 → PASSO 3) ────── */}
      <div className="tl-panel" style={{ padding: '1rem 1.2rem', display: 'flex', flexDirection: 'column', gap: 14 }}>
        {/* Título + Ações finais */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <div>
            <h1 style={{ margin: 0, fontSize: '1.22rem', fontWeight: 800, color: 'var(--text-bright)', display: 'flex', alignItems: 'center', gap: 8 }}>
              <span>🔄 {tr('Skills & Rotação', 'Skills & Rotation')}</span>
              <span style={{ fontSize: '0.67rem', fontWeight: 700, padding: '2px 8px', borderRadius: 999, background: 'rgba(192,132,252,0.14)', color: '#d8b4fe', border: '1px solid rgba(192,132,252,0.3)' }}>
                {tr('10 Armas · 45 Pares', '10 Weapons · 45 Pairs')}
              </span>
            </h1>
          </div>

          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <button
              type="button"
              style={{ ...secondaryBtnStyle, borderColor: 'rgba(192,132,252,0.38)', color: '#e9d5ff' }}
              onClick={() => {
                if (!shareTitle) setShareTitle(`${getWeaponCategoryLabel(weaponMain, isEn)} + ${getWeaponCategoryLabel(weaponOff, isEn)} (${mode.toUpperCase()})`)
                setShareOpen(true)
              }}
            >
              🌐 {tr('Enviar para Comunidade', 'Share with Community')}
            </button>
            <button
              type="button"
              onClick={() => void handleSaveForBis()}
              style={{
                background: 'linear-gradient(135deg, #e5be53, #c4972a)',
                color: '#11131a',
                border: 'none',
                borderRadius: 7,
                padding: '0.44rem 0.95rem',
                fontSize: '0.76rem',
                fontWeight: 800,
                cursor: 'pointer',
              }}
            >
              🎯 {tr('Usar esta Rotação no BiS', 'Use Rotation in BiS')}
            </button>
          </div>
        </div>

        {statusMsg && (
          <div style={{ padding: '0.5rem 0.8rem', borderRadius: 7, background: 'rgba(52,211,153,0.12)', border: '1px solid rgba(52,211,153,0.4)', color: '#6ee7b7', fontSize: '0.75rem', fontWeight: 600 }}>
            ✓ {statusMsg}
          </div>
        )}

        {/* 3 Blocos Numerados em Fluxo da Esquerda para a Direita */}
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(280px, 1.35fr) minmax(300px, 1.45fr) minmax(210px, 0.85fr)', gap: 10 }}>
          {/* PASSO 1: Classe & Armas */}
          <div style={{ padding: '0.7rem 0.85rem', borderRadius: 9, background: 'rgba(255,255,255,0.025)', border: '1px solid rgba(255,255,255,0.08)', display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ fontSize: '0.66rem', fontWeight: 800, color: '#93c5fd', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
              1. {tr('Classe, Armas & Preset', 'Class, Weapons & Preset')}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 70px', gap: 6 }}>
              <div>
                <div style={{ fontSize: '0.6rem', color: 'var(--text-muted)', marginBottom: 2 }}>{tr('Arma Principal', 'Main Weapon')}</div>
                <select className="tl-input" value={weaponMain} onChange={(e) => handleWeaponChange('main', e.target.value)} style={{ width: '100%', fontSize: '0.76rem', padding: '0.32rem 0.45rem' }}>
                  {ALL_WEAPONS.map((w) => <option key={w} value={w}>{getWeaponCategoryLabel(w, isEn)}</option>)}
                </select>
              </div>
              <div>
                <div style={{ fontSize: '0.6rem', color: 'var(--text-muted)', marginBottom: 2 }}>{tr('Arma Secundária', 'Off-Hand')}</div>
                <select className="tl-input" value={weaponOff} onChange={(e) => handleWeaponChange('off', e.target.value)} style={{ width: '100%', fontSize: '0.76rem', padding: '0.32rem 0.45rem' }}>
                  {ALL_WEAPONS.map((w) => <option key={w} value={w}>{getWeaponCategoryLabel(w, isEn)}</option>)}
                </select>
              </div>
              <div>
                <div style={{ fontSize: '0.6rem', color: 'var(--text-muted)', marginBottom: 2 }}>{tr('Modo', 'Mode')}</div>
                <select
                  className="tl-input"
                  value={mode}
                  onChange={(e) => {
                    const m = e.target.value as 'pve' | 'pvp'
                    setMode(m)
                    regenerateBar(weaponMain, weaponOff, m, skillCores)
                  }}
                  style={{ width: '100%', fontSize: '0.76rem', padding: '0.32rem 0.35rem' }}
                >
                  <option value="pve">PvE</option>
                  <option value="pvp">PvP</option>
                </select>
              </div>
            </div>
            <div>
              <div style={{ fontSize: '0.6rem', color: 'var(--text-muted)', marginBottom: 2 }}>{tr('Ou carregue um Preset / Build da Comunidade', 'Or load a Meta / Community Preset')}</div>
              <select
                className="tl-input"
                value={selectedPresetId}
                onChange={(e) => {
                  const v = e.target.value
                  if (v === 'custom') setSelectedPresetId('custom')
                  else if (v.startsWith('comm:')) {
                    const found = COMMUNITY_BUILDS.find((b) => `comm:${b.id}` === v)
                    if (found) applyCommunityBuild(found)
                  } else {
                    applyMetaPreset(v)
                  }
                }}
                style={{ width: '100%', fontSize: '0.75rem', padding: '0.3rem 0.5rem', fontWeight: 700 }}
              >
                <optgroup label={tr('★ Presets Curados Meta', '★ Curated Meta Presets')}>
                  {ARCHITECT_META_PRESETS.map((p) => (
                    <option key={p.id} value={p.id}>★ {isEn ? p.nameEn : p.namePt}</option>
                  ))}
                </optgroup>
                {COMMUNITY_BUILDS.length > 0 && (
                  <optgroup label={tr('🌐 Builds da Comunidade (Hot-Data)', '🌐 Community Builds (Hot-Data)')}>
                    {COMMUNITY_BUILDS.map((cb) => (
                      <option key={cb.id} value={`comm:${cb.id}`}>
                        🌐 {cb.title} — {cb.author}{cb.guild ? ` [${cb.guild}]` : ''}
                      </option>
                    ))}
                  </optgroup>
                )}
                <option value="custom">⚙️ {tr('Personalizado (livre)', 'Custom (free pick)')}</option>
              </select>
            </div>
          </div>

          {/* PASSO 2: Núcleos filtrados APENAS pelas 2 armas escolhidas */}
          <div style={{ padding: '0.7rem 0.85rem', borderRadius: 9, background: 'rgba(192,132,252,0.04)', border: '1px solid rgba(192,132,252,0.2)', display: 'flex', flexDirection: 'column', gap: 7 }}>
            <div style={{ fontSize: '0.66rem', fontWeight: 800, color: '#d8b4fe', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
              2. {tr('Núcleos de Habilidade', 'Skill Cores')} ({getWeaponCategoryLabel(weaponMain, isEn)} / {getWeaponCategoryLabel(weaponOff, isEn)})
            </div>
            {(['weapon', 'armor', 'accessory'] as const).map((slot) => {
              const label = slot === 'weapon' ? tr('Arma', 'Weapon') : slot === 'armor' ? tr('Armadura', 'Armor') : tr('Acessório', 'Accessory')
              const options = coresBySlot[slot]
              return (
                <div key={slot} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ fontSize: '0.66rem', fontWeight: 700, color: 'var(--text-muted)', width: 62, flexShrink: 0 }}>{label}</span>
                  <select
                    className="tl-input"
                    value={skillCores[slot] ?? ''}
                    onChange={(e) => {
                      const next = { ...skillCores, [slot]: e.target.value || undefined }
                      setSkillCores(next)
                    }}
                    style={{ flex: 1, minWidth: 0, fontSize: '0.74rem', padding: '0.24rem 0.45rem' }}
                  >
                    <option value="">{tr('Nenhum', 'None')} ({options.length})</option>
                    {options.map((c) => (
                      <option key={c.id} value={c.id}>{isEn ? (c.nameEn || c.namePt) : c.namePt}</option>
                    ))}
                  </select>
                </div>
              )
            })}
          </div>

          {/* PASSO 3: Ritmo (CDR / Vel. Ataque) + Gerar */}
          <div style={{ padding: '0.7rem 0.85rem', borderRadius: 9, background: 'rgba(52,211,153,0.04)', border: '1px solid rgba(52,211,153,0.2)', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 8 }}>
            <div style={{ fontSize: '0.66rem', fontWeight: 800, color: '#6ee7b7', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
              3. {tr('Seu Ritmo & Gerar', 'Your Pace & Generate')}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <div>
                <div style={{ fontSize: '0.6rem', color: 'var(--text-muted)', marginBottom: 2 }}>CDR %</div>
                <input
                  type="number"
                  className="tl-input font-mono"
                  value={cdrPct}
                  onChange={(e) => setCdrPct(Math.max(0, Math.min(150, Number(e.target.value) || 0)))}
                  style={{ width: '100%', fontSize: '0.78rem', padding: '0.32rem 0.45rem' }}
                />
              </div>
              <div>
                <div style={{ fontSize: '0.6rem', color: 'var(--text-muted)', marginBottom: 2 }}>{tr('Vel. Atq %', 'Atk Spd %')}</div>
                <input
                  type="number"
                  className="tl-input font-mono"
                  value={attackSpeedPct}
                  onChange={(e) => setAttackSpeedPct(Math.max(0, Math.min(150, Number(e.target.value) || 0)))}
                  style={{ width: '100%', fontSize: '0.78rem', padding: '0.32rem 0.45rem' }}
                />
              </div>
            </div>
            <button
              type="button"
              disabled={isGenerating}
              onClick={() => regenerateBar(weaponMain, weaponOff, mode, skillCores, true)}
              style={{
                width: '100%',
                background: isGenerating
                  ? 'rgba(124,92,252,0.28)'
                  : justGenerated
                    ? 'rgba(52,211,153,0.32)'
                    : 'rgba(52,211,153,0.16)',
                border: isGenerating
                  ? '1px solid #c084fc'
                  : justGenerated
                    ? '1px solid #34d399'
                    : '1px solid rgba(52,211,153,0.45)',
                color: isGenerating ? '#f3e8ff' : justGenerated ? '#ecfdf5' : '#6ee7b7',
                borderRadius: 7,
                padding: '0.42rem 0.7rem',
                fontSize: '0.75rem',
                fontWeight: 800,
                cursor: isGenerating ? 'wait' : 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 7,
                boxShadow: isGenerating
                  ? '0 0 14px rgba(192,132,252,0.35)'
                  : justGenerated
                    ? '0 0 14px rgba(52,211,153,0.35)'
                    : 'none',
                transition: 'all 0.2s ease',
              }}
            >
              {isGenerating ? (
                <>
                  <span style={{ width: 12, height: 12, border: '2px solid rgba(255,255,255,0.25)', borderTopColor: '#e9d5ff', borderRadius: '50%', display: 'inline-block', animation: 'tlSpin 0.6s linear infinite' }} />
                  <span>{tr('Calculando sinergias...', 'Computing synergies...')}</span>
                </>
              ) : justGenerated ? (
                `✓ ${tr('Barra Atualizada!', 'Bar Updated!')}`
              ) : (
                `⚡ ${tr('Gerar / Atualizar Barra', 'Generate / Refresh Bar')}`
              )}
            </button>
          </div>
        </div>

        {/* Racional curto + Alerta de núcleo faltando */}
        {(activeMetaPreset || activeCommunityBuild) && (
          <div style={{ padding: '0.55rem 0.85rem', borderRadius: 8, background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)', fontSize: '0.76rem', color: 'var(--text-soft)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <span>
              <strong style={{ color: activeCommunityBuild ? '#6ee7b7' : '#f0cc55' }}>
                {activeCommunityBuild ? `🌐 ${activeCommunityBuild.author}:` : `💡 ${tr('Conceito:', 'Concept:')}`}
              </strong>{' '}
              {activeCommunityBuild ? activeCommunityBuild.summary : (isEn ? activeMetaPreset!.rationaleEn : activeMetaPreset!.rationalePt)}
            </span>
            {activeMetaPreset && (
              <span style={{ fontSize: '0.71rem', color: '#93c5fd', whiteSpace: 'nowrap' }}>
                {isEn ? activeMetaPreset.statsPriorityEn : activeMetaPreset.statsPriorityPt}
              </span>
            )}
          </div>
        )}

        {missingCoreAlerts.map((al) => (
          <div
            key={al.coreId}
            style={{
              padding: '0.5rem 0.8rem',
              borderRadius: 7,
              background: 'rgba(248,113,113,0.12)',
              border: '1px solid rgba(248,113,113,0.45)',
              color: '#fca5a5',
              fontSize: '0.75rem',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 10,
            }}
          >
            <span>⚠️ {isEn ? al.noteEn : al.notePt}</span>
            {al.suggestedSkillId && (
              <button type="button" style={{ ...secondaryBtnStyle, borderColor: 'rgba(248,113,113,0.5)', color: '#fecaca', padding: '0.24rem 0.6rem' }} onClick={() => toggleActiveSkill(al.suggestedSkillId!)}>
                + {tr('Adicionar skill', 'Add skill')}
              </button>
            )}
          </div>
        ))}
      </div>

      {/* ── NAVEGAÇÃO EM 3 ABAS LIMPAS ─────────────────────────────────────── */}
      <div style={{ display: 'flex', gap: 8, borderBottom: '1px solid rgba(255,255,255,0.08)', paddingBottom: 8 }}>
        {([
          { id: 'bar',      label: `⚔️ ${tr('Barra & Especializações', 'Skill Bar & Specs')} (${activeSkills.length}/12 · ${analysis.totalSpecPoints}/100)` },
          { id: 'synergy',  label: `🔗 ${tr('Opener & Sinergias', 'Opener & Synergies')} (${analysis.synergyLinks.length})` },
          { id: 'timeline', label: `⏱️ ${tr('Timeline 60s & Pull Real', '60s Timeline & Real Pull')} (${analysis.hitsPerSec} hits/s)` },
        ] as const).map((tab) => {
          const isAct = activeTab === tab.id
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              style={{
                padding: '0.48rem 0.95rem',
                borderRadius: 8,
                fontSize: '0.78rem',
                fontWeight: 700,
                cursor: 'pointer',
                background: isAct ? 'rgba(124,92,252,0.2)' : 'rgba(255,255,255,0.03)',
                border: isAct ? '1px solid rgba(192,132,252,0.55)' : '1px solid rgba(255,255,255,0.08)',
                color: isAct ? '#f3e8ff' : 'var(--text-muted)',
              }}
            >
              {tab.label}
            </button>
          )
        })}
      </div>

      {/* ── ABA 1: BARRA 12 ATIVAS + 8 PASSIVAS + INSPECTOR DE ESPECIALIZAÇÕES ─ */}
      {activeTab === 'bar' && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'minmax(0, 1.55fr) minmax(340px, 1fr)',
            gap: '1rem',
            alignItems: 'start',
            opacity: isGenerating ? 0.55 : 1,
            transform: isGenerating ? 'scale(0.995)' : 'scale(1)',
            transition: 'opacity 0.22s ease, transform 0.22s ease',
          }}
        >
          {/* Esquerda: 12 Ativas + 8 Passivas */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
            {/* 12 Ativas em grid espaçoso de 3 colunas (sem cortar nomes!) */}
            <div className="tl-panel" style={{ padding: '0.95rem 1.05rem', display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span className="tl-eyebrow" style={{ color: '#93c5fd', margin: 0 }}>
                  ⚔️ {tr('Skills Ativas', 'Active Skills')} ({activeSkills.length}/12)
                </span>
                <button
                  type="button"
                  style={{ ...secondaryBtnStyle, padding: '0.24rem 0.65rem', fontSize: '0.72rem' }}
                  onClick={() => setShowPickerTab((cur) => (cur === 'active' ? null : 'active'))}
                >
                  {showPickerTab === 'active' ? tr('Fechar catálogo', 'Close catalog') : tr('+ Trocar Skills', '+ Swap Skills')}
                </button>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
                {activeSkills.map((sk) => {
                  const rm = ROLE_META[sk.role] ?? ROLE_META.filler
                  const isFocused = focusedSkill?.id === sk.id
                  const specCount = sk.specializations.filter((sp) => selectedSpecIds.includes(sp.id)).length
                  const icon = skillIconSrc(sk.iconFile)
                  return (
                    <div
                      key={sk.id}
                      onClick={() => setFocusedSkillId(sk.id)}
                      style={{
                        padding: '0.6rem 0.7rem',
                        borderRadius: 9,
                        cursor: 'pointer',
                        background: isFocused ? 'rgba(124,92,252,0.16)' : 'rgba(255,255,255,0.028)',
                        border: isFocused ? '1px solid rgba(192,132,252,0.7)' : '1px solid rgba(255,255,255,0.08)',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 10,
                        transition: 'border-color 0.15s',
                      }}
                    >
                      {icon ? (
                        <img src={icon} alt="" style={{ width: 38, height: 38, borderRadius: 7, flexShrink: 0, border: '1px solid rgba(255,255,255,0.16)' }} />
                      ) : (
                        <div style={{ width: 38, height: 38, borderRadius: 7, flexShrink: 0, background: rm.bg, display: 'grid', placeItems: 'center', fontSize: '0.78rem', color: rm.color, fontWeight: 800 }}>
                          {sk.namePt.slice(0, 2).toUpperCase()}
                        </div>
                      )}
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-bright)', lineHeight: 1.25 }}>
                          {isEn ? sk.nameEn : sk.namePt}
                        </div>
                        <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 4, flexWrap: 'wrap' }}>
                          <span style={{ fontSize: '0.62rem', fontWeight: 700, padding: '1px 6px', borderRadius: 4, background: rm.bg, color: rm.color }}>
                            {isEn ? rm.labelEn : rm.labelPt}
                          </span>
                          {sk.cooldownSec > 0 && <span className="font-mono" style={{ fontSize: '0.64rem', color: 'var(--text-muted)' }}>{sk.cooldownSec}s</span>}
                          {specCount > 0 && (
                            <span className="font-mono" style={{ fontSize: '0.62rem', color: '#f0cc55', fontWeight: 700 }}>★{specCount}</span>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        title={tr('Remover', 'Remove')}
                        onClick={(e) => {
                          e.stopPropagation()
                          toggleActiveSkill(sk.id)
                        }}
                        style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: '0.78rem', padding: 2 }}
                      >
                        ✕
                      </button>
                    </div>
                  )
                })}
                {Array.from({ length: Math.max(0, 12 - activeSkills.length) }).map((_, idx) => (
                  <div
                    key={`free_slot_${idx}`}
                    onClick={() => setShowPickerTab('active')}
                    style={{
                      padding: '0.6rem 0.7rem',
                      borderRadius: 9,
                      cursor: 'pointer',
                      border: '1px dashed rgba(52,211,153,0.35)',
                      background: 'rgba(52,211,153,0.04)',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'center',
                      gap: 2,
                    }}
                  >
                    <div style={{ fontSize: '0.73rem', fontWeight: 700, color: '#6ee7b7' }}>
                      ✓ {tr('Slot livre proposital', 'Intentional free slot')}
                    </div>
                    <div style={{ fontSize: '0.63rem', color: 'var(--text-muted)', lineHeight: 1.3 }}>
                      {tr('Evita atrasar a animação da skill #1 (ou use para mobilidade/utilidade)', 'Avoids delaying skill #1 animation (or use for utility/mobility)')}
                    </div>
                  </div>
                ))}
              </div>

              {showPickerTab === 'active' && (
                <div style={{ padding: '0.75rem', borderRadius: 8, background: 'rgba(0,0,0,0.3)', border: '1px solid rgba(255,255,255,0.08)' }}>
                  <div style={{ fontSize: '0.7rem', fontWeight: 700, color: 'var(--text-muted)', marginBottom: 8 }}>
                    {tr('Clique para adicionar ou remover skills da barra:', 'Click to add or remove skills from the bar:')}
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {poolActive.map((sk) => {
                      const eq = activeSkillIds.includes(sk.id)
                      const icon = skillIconSrc(sk.iconFile)
                      return (
                        <button
                          key={sk.id}
                          type="button"
                          onClick={() => toggleActiveSkill(sk.id)}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 6,
                            padding: '4px 9px',
                            borderRadius: 6,
                            fontSize: '0.73rem',
                            cursor: 'pointer',
                            background: eq ? 'rgba(52,211,153,0.16)' : 'rgba(255,255,255,0.04)',
                            border: eq ? '1px solid rgba(52,211,153,0.5)' : '1px solid rgba(255,255,255,0.1)',
                            color: eq ? '#6ee7b7' : 'var(--text-soft)',
                          }}
                        >
                          {icon && <img src={icon} alt="" style={{ width: 20, height: 20, borderRadius: 4 }} />}
                          <span>{isEn ? sk.nameEn : sk.namePt}</span>
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* 8 Passivas em grid limpo de 4 colunas */}
            <div className="tl-panel" style={{ padding: '0.9rem 1.05rem', display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span className="tl-eyebrow" style={{ color: '#a78bfa', margin: 0 }}>
                  🛡️ {tr('Skills Passivas', 'Passive Skills')} ({passiveSkills.length}/8)
                </span>
                <button
                  type="button"
                  style={{ ...secondaryBtnStyle, padding: '0.24rem 0.65rem', fontSize: '0.72rem' }}
                  onClick={() => setShowPickerTab((cur) => (cur === 'passive' ? null : 'passive'))}
                >
                  {showPickerTab === 'passive' ? tr('Fechar passivas', 'Close passives') : tr('+ Editar Passivas', '+ Edit Passives')}
                </button>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 8 }}>
                {passiveSkills.map((sk) => {
                  const icon = skillIconSrc(sk.iconFile)
                  return (
                    <div
                      key={sk.id}
                      onClick={() => setFocusedSkillId(sk.id)}
                      style={{
                        padding: '0.5rem 0.6rem',
                        borderRadius: 8,
                        cursor: 'pointer',
                        background: focusedSkill?.id === sk.id ? 'rgba(167,139,250,0.16)' : 'rgba(167,139,250,0.05)',
                        border: focusedSkill?.id === sk.id ? '1px solid rgba(167,139,250,0.65)' : '1px solid rgba(167,139,250,0.2)',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8,
                      }}
                    >
                      {icon && <img src={icon} alt="" style={{ width: 30, height: 30, borderRadius: 6, flexShrink: 0 }} />}
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ fontSize: '0.73rem', fontWeight: 700, color: 'var(--text-bright)', lineHeight: 1.2 }}>
                          {isEn ? sk.nameEn : sk.namePt}
                        </div>
                        <div style={{ fontSize: '0.62rem', color: 'var(--text-muted)', marginTop: 2 }}>
                          {getWeaponCategoryLabel(sk.weapon, isEn)}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          togglePassiveSkill(sk.id)
                        }}
                        style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: '0.72rem' }}
                      >
                        ✕
                      </button>
                    </div>
                  )
                })}
              </div>

              {showPickerTab === 'passive' && (
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', padding: '0.65rem', borderRadius: 8, background: 'rgba(0,0,0,0.28)' }}>
                  {poolPassive.map((sk) => {
                    const eq = passiveSkillIds.includes(sk.id)
                    const icon = skillIconSrc(sk.iconFile)
                    return (
                      <button
                        key={sk.id}
                        type="button"
                        onClick={() => togglePassiveSkill(sk.id)}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 6,
                          padding: '4px 8px',
                          borderRadius: 6,
                          fontSize: '0.72rem',
                          cursor: 'pointer',
                          background: eq ? 'rgba(167,139,250,0.2)' : 'rgba(255,255,255,0.04)',
                          border: eq ? '1px solid rgba(167,139,250,0.55)' : '1px solid rgba(255,255,255,0.1)',
                          color: eq ? '#e9d5ff' : 'var(--text-soft)',
                        }}
                      >
                        {icon && <img src={icon} alt="" style={{ width: 18, height: 18, borderRadius: 4 }} />}
                        <span>{isEn ? sk.nameEn : sk.namePt}</span>
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Direita: Inspector da Skill + Especializações (X / 100 pts) */}
          <div className="tl-panel" style={{ padding: '1rem 1.1rem', display: 'flex', flexDirection: 'column', gap: 12, position: 'sticky', top: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="tl-eyebrow" style={{ color: '#f0cc55', margin: 0 }}>
                ★ {tr('Especializações', 'Specializations')}
              </span>
              <span
                className="font-mono"
                style={{
                  fontSize: '0.76rem',
                  fontWeight: 800,
                  padding: '3px 9px',
                  borderRadius: 6,
                  background: analysis.specPointsOverCap ? 'rgba(248,113,113,0.2)' : 'rgba(240,204,85,0.14)',
                  color: analysis.specPointsOverCap ? '#fca5a5' : '#f0cc55',
                  border: analysis.specPointsOverCap ? '1px solid rgba(248,113,113,0.5)' : '1px solid rgba(240,204,85,0.35)',
                }}
              >
                {analysis.totalSpecPoints} / 100 pts
              </span>
            </div>

            {focusedSkill && (
              <>
                <div style={{ display: 'flex', alignItems: 'center', gap: 11, paddingBottom: 10, borderBottom: '1px solid rgba(255,255,255,0.08)' }}>
                  {skillIconSrc(focusedSkill.iconFile) && (
                    <img src={skillIconSrc(focusedSkill.iconFile)!} alt="" style={{ width: 44, height: 44, borderRadius: 8, border: '1px solid rgba(255,255,255,0.18)' }} />
                  )}
                  <div>
                    <div style={{ fontSize: '0.95rem', fontWeight: 800, color: 'var(--text-bright)' }}>
                      {isEn ? focusedSkill.nameEn : focusedSkill.namePt}
                    </div>
                    <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: 2 }}>
                      {getWeaponCategoryLabel(focusedSkill.weapon, isEn)}
                      {focusedSkill.cooldownSec > 0 ? ` · CD ${focusedSkill.cooldownSec}s` : ''}
                      {focusedSkill.manaCost > 0 ? ` · Mana ${focusedSkill.manaCost}` : ''}
                    </div>
                  </div>
                </div>

                {focusedSkill.tags.length > 0 && (
                  <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                    {focusedSkill.tags.map((tg) => {
                      const tl = TAG_LABELS[tg]
                      if (!tl) return null
                      return (
                        <span key={tg} style={{ fontSize: '0.64rem', fontWeight: 700, padding: '2px 7px', borderRadius: 999, background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.12)', color: tl.color }}>
                          {isEn ? tl.en : tl.pt}
                        </span>
                      )
                    })}
                  </div>
                )}

                {(focusedSkill.descPt || focusedSkill.descEn) && (
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-soft)', lineHeight: 1.45 }}>
                    {isEn ? (focusedSkill.descEn || focusedSkill.descPt) : (focusedSkill.descPt || focusedSkill.descEn)}
                  </div>
                )}

                <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                  {focusedSkill.specializations.length === 0 ? (
                    <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                      {focusedSkill.type === 'passive'
                        ? tr('Passivas não consomem pontos de especialização.', 'Passives do not use specialization points.')
                        : tr('Sem especializações cadastradas para esta skill.', 'No specializations listed for this skill.')}
                    </div>
                  ) : (
                    focusedSkill.specializations.map((sp) => {
                      const checked = selectedSpecIds.includes(sp.id)
                      return (
                        <label
                          key={sp.id}
                          style={{
                            display: 'flex',
                            alignItems: 'flex-start',
                            gap: 9,
                            padding: '0.55rem 0.65rem',
                            borderRadius: 8,
                            cursor: 'pointer',
                            background: checked ? 'rgba(240,204,85,0.12)' : 'rgba(255,255,255,0.028)',
                            border: checked ? '1px solid rgba(240,204,85,0.45)' : '1px solid rgba(255,255,255,0.08)',
                          }}
                        >
                          <input type="checkbox" checked={checked} onChange={() => toggleSpec(focusedSkill, sp.id)} style={{ marginTop: 3 }} />
                          <div style={{ flex: 1 }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6, fontSize: '0.76rem', fontWeight: 700, color: checked ? '#fef08a' : 'var(--text-bright)' }}>
                              <span>{isEn ? (sp.nameEn || sp.namePt) : (sp.namePt || sp.nameEn)}</span>
                              <span className="font-mono" style={{ fontSize: '0.69rem', color: '#f0cc55', whiteSpace: 'nowrap' }}>{sp.points} pts</span>
                            </div>
                            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: 2, lineHeight: 1.38 }}>
                              {isEn ? (sp.effectEn || sp.effectPt) : (sp.effectPt || sp.effectEn)}
                            </div>
                          </div>
                        </label>
                      )
                    })
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* ── ABA 2: OPENER PASSO A PASSO & MAPA DE SINERGIAS ────────────────── */}
      {activeTab === 'synergy' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <div className="tl-panel" style={{ padding: '1rem 1.15rem', display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="tl-eyebrow" style={{ color: '#60a5fa', margin: 0 }}>
              🚀 {tr('Sequência de Opener (Ordem dos Botões)', 'Opener Sequence (Button Order)')}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(195px, 1fr))', gap: 10 }}>
              {analysis.openerSteps.map((st) => {
                const icon = skillIconSrc(st.skill.iconFile)
                const rm = ROLE_META[st.skill.role] ?? ROLE_META.filler
                return (
                  <div
                    key={st.skill.id}
                    style={{
                      padding: '0.75rem 0.85rem',
                      borderRadius: 10,
                      background: 'rgba(255,255,255,0.03)',
                      border: `1px solid ${rm.color}44`,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 7,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontSize: '0.66rem', fontWeight: 800, color: rm.color, textTransform: 'uppercase' }}>
                        {isEn ? st.roleLabelEn : st.roleLabelPt}
                      </span>
                      <span className="font-mono" style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>#{st.step}</span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                      {icon && <img src={icon} alt="" style={{ width: 38, height: 38, borderRadius: 7, border: '1px solid rgba(255,255,255,0.18)' }} />}
                      <span style={{ fontSize: '0.84rem', fontWeight: 800, color: 'var(--text-bright)', lineHeight: 1.2 }}>
                        {isEn ? st.skill.nameEn : st.skill.namePt}
                      </span>
                    </div>
                    <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', lineHeight: 1.4 }}>
                      {isEn ? st.whyEn : st.whyPt}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>

          <div className="tl-panel" style={{ padding: '1rem 1.15rem', display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div className="tl-eyebrow" style={{ color: '#f0cc55', margin: 0 }}>
              🔗 {tr('Mapa de Sinergias Ativas na Sua Barra', 'Active Synergies in Your Bar')} ({analysis.synergyLinks.length})
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 }}>
              {analysis.synergyLinks.map((link) => (
                <div
                  key={link.id}
                  style={{
                    padding: '0.7rem 0.85rem',
                    borderRadius: 9,
                    background: link.kind === 'core' ? 'rgba(192,132,252,0.08)' : 'rgba(96,165,250,0.06)',
                    border: link.kind === 'core' ? '1px solid rgba(192,132,252,0.3)' : '1px solid rgba(96,165,250,0.22)',
                  }}
                >
                  <div style={{ fontSize: '0.82rem', fontWeight: 800, color: 'var(--text-bright)', marginBottom: 4 }}>
                    {link.fromLabel} <span style={{ color: '#f0cc55', margin: '0 4px' }}>→</span> {link.toLabel}
                  </div>
                  <div style={{ fontSize: '0.74rem', color: 'var(--text-soft)', lineHeight: 1.4 }}>
                    {isEn ? link.reasonEn : link.reasonPt}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ── ABA 3: TIMELINE 60s & DIAGNÓSTICO VS PULL REAL ─────────────────── */}
      {activeTab === 'timeline' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <div className="tl-panel" style={{ padding: '1rem 1.15rem', display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <div className="tl-eyebrow" style={{ color: '#60a5fa', margin: 0 }}>
                ⏱️ {tr('Simulação de Cadência (0s – 60s)', 'Cadence Simulation (0s – 60s)')}
              </div>
              <span className="font-mono" style={{ fontSize: '0.76rem', color: '#93c5fd', fontWeight: 700 }}>
                CDR {cdrPct}% · Vel. Atq {attackSpeedPct}% · {analysis.totalCasts60s} casts · {analysis.totalHits60s} hits ({analysis.hitsPerSec}/s)
              </span>
            </div>

            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.66rem', color: 'var(--text-muted)', marginBottom: 5 }} className="font-mono">
                <span>0s (Opener)</span>
                <span>15s</span>
                <span>30s</span>
                <span>45s</span>
                <span>60s</span>
              </div>
              <div style={{ position: 'relative', height: 38, borderRadius: 8, background: 'rgba(0,0,0,0.38)', border: '1px solid rgba(255,255,255,0.08)', overflow: 'hidden' }}>
                {analysis.timelineEvents.map((ev, i) => {
                  const leftPct = (ev.timeSec / 60) * 100
                  const widthPct = Math.max(1.2, (ev.durationSec / 60) * 100)
                  const rm = ROLE_META[ev.role] ?? ROLE_META.filler
                  return (
                    <div
                      key={`${ev.skillId}_${i}`}
                      title={`${ev.timeSec.toFixed(1)}s · ${isEn ? ev.skillNameEn : ev.skillNamePt} (${ev.hits} hits)`}
                      style={{
                        position: 'absolute',
                        left: `${leftPct}%`,
                        width: `${widthPct}%`,
                        top: 5,
                        bottom: 5,
                        borderRadius: 4,
                        background: rm.color,
                        opacity: 0.88,
                        borderRight: '1px solid rgba(0,0,0,0.45)',
                      }}
                    />
                  )
                })}
              </div>
              <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', marginTop: 8, fontSize: '0.68rem', color: 'var(--text-muted)' }}>
                {(['buff', 'debuff', 'burst', 'reset', 'filler'] as const).map((r) => (
                  <span key={r} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                    <span style={{ width: 10, height: 10, borderRadius: 3, background: ROLE_META[r].color }} />
                    {isEn ? ROLE_META[r].labelEn : ROLE_META[r].labelPt}
                  </span>
                ))}
              </div>
            </div>

            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.76rem' }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid rgba(255,255,255,0.1)', color: 'var(--text-muted)', textAlign: 'left' }}>
                    <th style={{ padding: '6px 8px' }}>Skill</th>
                    <th style={{ padding: '6px 8px' }}>{tr('Papel', 'Role')}</th>
                    <th style={{ padding: '6px 8px', textAlign: 'right' }}>{tr('CD Efetivo', 'Eff. CD')}</th>
                    <th style={{ padding: '6px 8px', textAlign: 'right' }}>Cast</th>
                    <th style={{ padding: '6px 8px', textAlign: 'right' }}>Casts/60s</th>
                    <th style={{ padding: '6px 8px', textAlign: 'right' }}>Hits/60s</th>
                    <th style={{ padding: '6px 8px', textAlign: 'right' }}>{tr('ΔDPS Marginal', 'Marginal ΔDPS')}</th>
                  </tr>
                </thead>
                <tbody>
                  {analysis.skillCastCounts.slice(0, 11).map((row) => {
                    const rm = ROLE_META[row.skill.role] ?? ROLE_META.filler
                    const icon = skillIconSrc(row.skill.iconFile)
                    const mColor = row.skipInLoop ? 'var(--text-muted)' : row.marginalDpsPct >= 8 ? '#34d399' : row.marginalDpsPct >= 2 ? '#93c5fd' : '#fbbf24'
                    return (
                      <tr key={row.skill.id} style={{ borderBottom: '1px solid rgba(255,255,255,0.04)', opacity: row.skipInLoop ? 0.55 : 1 }}>
                        <td style={{ padding: '6px 8px', fontWeight: 600, color: 'var(--text-bright)', display: 'flex', alignItems: 'center', gap: 8 }}>
                          {icon && <img src={icon} alt="" style={{ width: 22, height: 22, borderRadius: 4 }} />}
                          <span>{isEn ? row.skill.nameEn : row.skill.namePt}</span>
                        </td>
                        <td style={{ padding: '6px 8px', color: rm.color, fontSize: '0.7rem', fontWeight: 700 }}>{isEn ? rm.labelEn : rm.labelPt}</td>
                        <td className="font-mono" style={{ padding: '6px 8px', textAlign: 'right', color: 'var(--text-soft)' }}>{row.effectiveCd}s</td>
                        <td className="font-mono" style={{ padding: '6px 8px', textAlign: 'right', color: 'var(--text-soft)' }}>{row.effectiveCast}s</td>
                        <td className="font-mono" style={{ padding: '6px 8px', textAlign: 'right', color: '#93c5fd', fontWeight: 700 }}>{row.casts60s}×</td>
                        <td className="font-mono" style={{ padding: '6px 8px', textAlign: 'right', color: 'var(--text-bright)' }}>{row.hits60s}</td>
                        <td className="font-mono" style={{ padding: '6px 8px', textAlign: 'right', color: mColor, fontWeight: 700 }}>
                          {row.skipInLoop
                            ? tr('Pular no loop', 'Skip in loop')
                            : `${row.marginalDpsPct >= 0 ? '+' : ''}${row.marginalDpsPct.toFixed(1)}%`}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="tl-panel" style={{ padding: '1rem 1.15rem', display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <div className="tl-eyebrow" style={{ color: '#34d399', margin: 0 }}>
                📡 {tr('Diagnóstico: Rotação Ideal vs Seu Pull Real (Overlay)', 'Diagnosis: Ideal Rotation vs Real Pull (Overlay)')}
              </div>
              {availablePulls.length > 0 && (
                <select className="tl-input" value={selectedPullId} onChange={(e) => setSelectedPullId(e.target.value)} style={{ fontSize: '0.76rem', padding: '0.3rem 0.55rem', maxWidth: 420 }}>
                  {availablePulls.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
                </select>
              )}
            </div>

            {availablePulls.length === 0 ? (
              <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                {tr('Faça um teste de 60s no Boneco de Prática com o Overlay aberto para comparar sua execução real com esta rotação.', 'Record a 60s dummy parse with the Overlay open to compare your real execution.')}
              </div>
            ) : !pullCompat.compatible ? (
              <div style={{ padding: '0.55rem 0.8rem', borderRadius: 8, background: 'rgba(245,158,11,0.12)', border: '1px solid rgba(245,158,11,0.4)', color: '#fcd34d', fontSize: '0.75rem' }}>
                ⚠️ {tr(`O pull selecionado parece ser de ${pullCompat.detectedWeapons.map((w) => getWeaponCategoryLabel(w, false)).join(' + ')} (classe diferente da barra atual).`, `Selected pull is from ${pullCompat.detectedWeapons.map((w) => getWeaponCategoryLabel(w, true)).join(' + ')} (different class).`)}
              </div>
            ) : analysis.pullDiagnosis ? (() => {
              const pd = analysis.pullDiagnosis
              const vStyle =
                pd.verdict === 'great'
                  ? { bg: 'rgba(52,211,153,0.12)', bd: 'rgba(52,211,153,0.45)', col: '#6ee7b7' }
                  : pd.verdict === 'good'
                    ? { bg: 'rgba(245,158,11,0.12)', bd: 'rgba(245,158,11,0.45)', col: '#fcd34d' }
                    : { bg: 'rgba(248,113,113,0.12)', bd: 'rgba(248,113,113,0.45)', col: '#fca5a5' }
              return (
                <>
                  {/* Banner Semáforo (🟢 / 🟡 / 🔴) */}
                  <div style={{ padding: '0.75rem 0.95rem', borderRadius: 9, background: vStyle.bg, border: `1px solid ${vStyle.bd}`, display: 'flex', flexDirection: 'column', gap: 4 }}>
                    <div style={{ fontSize: '0.88rem', fontWeight: 800, color: vStyle.col }}>
                      {isEn ? pd.verdictTitleEn : pd.verdictTitlePt}
                    </div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-soft)', lineHeight: 1.4 }}>
                      {isEn ? pd.verdictDetailEn : pd.verdictDetailPt}
                    </div>
                  </div>

                  {/* Comparativo Lado a Lado: Seu Pull Real vs Ações de Maior Ganho */}
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                    <div style={{ padding: '0.7rem 0.85rem', borderRadius: 8, background: 'rgba(255,255,255,0.025)', border: '1px solid rgba(255,255,255,0.08)', display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <div style={{ fontSize: '0.67rem', fontWeight: 800, color: '#93c5fd', textTransform: 'uppercase' }}>
                        📊 {tr('O que mais deu dano no SEU Pull Real', 'Top Damage in YOUR Real Pull')}
                      </div>
                      {pd.topRealSkills.map((sk) => (
                        <div key={sk.name} style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.73rem' }}>
                            <span style={{ color: 'var(--text-bright)', fontWeight: 600 }}>{sk.name}</span>
                            <span className="font-mono" style={{ color: '#93c5fd' }}>{sk.sharePct.toFixed(1)}% · {sk.hits} hits</span>
                          </div>
                          <div style={{ height: 4, borderRadius: 2, background: 'rgba(255,255,255,0.07)', overflow: 'hidden' }}>
                            <div style={{ width: `${Math.min(100, sk.sharePct * 2)}%`, height: '100%', background: '#60a5fa' }} />
                          </div>
                        </div>
                      ))}
                    </div>

                    <div style={{ padding: '0.7rem 0.85rem', borderRadius: 8, background: 'rgba(255,255,255,0.025)', border: '1px solid rgba(255,255,255,0.08)', display: 'flex', flexDirection: 'column', gap: 7 }}>
                      <div style={{ fontSize: '0.67rem', fontWeight: 800, color: '#f0cc55', textTransform: 'uppercase' }}>
                        🎯 {tr('Ações Prioritárias (por Ganho Marginal)', 'Priority Actions (by Marginal Gain)')}
                      </div>
                      {pd.topActions.length === 0 ? (
                        <div style={{ fontSize: '0.75rem', color: '#6ee7b7', lineHeight: 1.45 }}>
                          ✓ {tr('Nenhuma pendência crítica! Sua rotação real já está aproveitando muito bem as skills de maior impacto.', 'No critical gaps! Your real rotation is already maximizing the highest-impact skills.')}
                        </div>
                      ) : (
                        pd.topActions.map((act) => (
                          <div key={act.skillName} style={{ padding: '0.5rem 0.65rem', borderRadius: 7, background: 'rgba(240,204,85,0.08)', border: '1px solid rgba(240,204,85,0.28)', fontSize: '0.73rem' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700, color: '#fef08a' }}>
                              <span>{act.skillName}</span>
                              <span className="font-mono">~+{act.gainPct}% DPS</span>
                            </div>
                            <div style={{ color: 'var(--text-soft)', marginTop: 3, fontSize: '0.7rem' }}>
                              {isEn ? act.tipEn : act.tipPt}
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </>
              )
            })() : null}
          </div>
        </div>
      )}

      {/* ── Modal: Enviar Build/Rotação para a Comunidade ─────────────────── */}
      {shareOpen && (
        <div
          onClick={() => setShareOpen(false)}
          style={{ position: 'fixed', inset: 0, zIndex: 9999, background: 'rgba(8, 10, 16, 0.78)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => void handleSubmitCommunity(e)}
            style={{ width: '100%', maxWidth: 500, background: '#141722', border: '1px solid rgba(192,132,252,0.45)', borderRadius: 12, boxShadow: '0 20px 60px rgba(0,0,0,0.65)', padding: '1.25rem 1.35rem', display: 'flex', flexDirection: 'column', gap: 11 }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <div className="tl-eyebrow" style={{ color: '#c084fc', margin: 0 }}>HOT-DATA OTA · {tr('COMUNIDADE', 'COMMUNITY')}</div>
                <h2 style={{ margin: '2px 0 0', fontSize: '1.05rem', fontWeight: 800, color: 'var(--text-bright)' }}>
                  🌐 {tr('Enviar Build & Rotação', 'Submit Build & Rotation')}
                </h2>
              </div>
              <button type="button" onClick={() => setShareOpen(false)} style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', fontSize: '1.1rem', cursor: 'pointer' }}>✕</button>
            </div>
            <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', lineHeight: 1.4 }}>
              {tr('Sua barra atual será enviada para revisão. Quando aprovada, aparece automaticamente para todos via Hot-Data OTA.', 'Your current bar will be submitted for review and pushed via Hot-Data OTA once approved.')}
            </div>
            <div>
              <div style={{ fontSize: '0.66rem', fontWeight: 700, color: 'var(--text-muted)', marginBottom: 3 }}>{tr('Título da Build', 'Build Title')}</div>
              <input className="tl-input" value={shareTitle} onChange={(e) => setShareTitle(e.target.value)} required style={{ width: '100%', fontSize: '0.8rem', padding: '0.38rem 0.55rem' }} />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <div>
                <div style={{ fontSize: '0.66rem', fontWeight: 700, color: 'var(--text-muted)', marginBottom: 3 }}>{tr('Seu Nick', 'Your Nickname')}</div>
                <input className="tl-input" value={shareAuthor} onChange={(e) => setShareAuthor(e.target.value)} placeholder="Ex: Agrmonteiro" required style={{ width: '100%', fontSize: '0.8rem', padding: '0.38rem 0.55rem' }} />
              </div>
              <div>
                <div style={{ fontSize: '0.66rem', fontWeight: 700, color: 'var(--text-muted)', marginBottom: 3 }}>{tr('Guilda (opcional)', 'Guild (optional)')}</div>
                <input className="tl-input" value={shareGuild} onChange={(e) => setShareGuild(e.target.value)} placeholder="Ex: Tier II" style={{ width: '100%', fontSize: '0.8rem', padding: '0.38rem 0.55rem' }} />
              </div>
            </div>
            <div>
              <div style={{ fontSize: '0.66rem', fontWeight: 700, color: 'var(--text-muted)', marginBottom: 3 }}>{tr('Resumo / Dica de Rotação', 'Summary / Rotation Tip')}</div>
              <textarea className="tl-input" rows={3} value={shareSummary} onChange={(e) => setShareSummary(e.target.value)} placeholder={tr('Explique rapidamente o foco da build...', 'Briefly explain the build focus...')} style={{ width: '100%', fontSize: '0.78rem', padding: '0.4rem 0.55rem', resize: 'vertical' }} />
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginTop: 4 }}>
              <button
                type="button"
                style={secondaryBtnStyle}
                onClick={() => {
                  void navigator.clipboard?.writeText(JSON.stringify(buildCommunityPayload(), null, 2))
                  flash(tr('JSON copiado!', 'JSON copied!'))
                }}
              >
                📋 {tr('Copiar JSON', 'Copy JSON')}
              </button>
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" style={secondaryBtnStyle} onClick={() => setShareOpen(false)}>{tr('Cancelar', 'Cancel')}</button>
                <button type="submit" disabled={shareSending} style={{ background: 'linear-gradient(135deg, #e5be53, #c4972a)', color: '#11131a', border: 'none', borderRadius: 7, padding: '0.4rem 0.9rem', fontSize: '0.76rem', fontWeight: 800, cursor: 'pointer' }}>
                  {shareSending ? tr('Enviando...', 'Sending...') : tr('🚀 Enviar', '🚀 Submit')}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
      </div>
    </div>
  )
}

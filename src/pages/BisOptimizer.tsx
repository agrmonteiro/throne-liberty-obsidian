import React, { useEffect, useMemo, useState } from 'react'
import { useCharacters } from '../store/useCharacters'
import { useBuilds } from '../store/useBuilds'
import { useOverlay } from '../hooks/useOverlay'
import {
  extractOverlayPullFingerprint,
  extractPullFingerprintsFromEncounters,
  type OverlayPullFingerprint,
  type SimulationMode,
} from '../engine/rotationProfile'
import {
  EQUIPMENT_BY_UID,
  GEAR_SLOT_DEFS,
  WEAPON_CATEGORY_LABELS_PT,
  getWeaponCategoryLabel,
  getItemDisplayName,
  getSlotLabel,
  gradeBorderColor,
} from '../engine/equipmentCatalog'
import { useLangText } from '../i18n/useT'
import { EquipmentIcon } from '../components/EquipmentPicker'
import { WithEquipmentTooltip } from '../components/EquipmentTooltip'
import { HelpTip } from '../components/HelpTip'
import { SkillCorePicker } from '../components/SkillCoreAndVars'
import { SKILL_CORE_BY_ID } from '../engine/skillCoresCatalog'
import {
  BIS_PRESETS,
  DEFAULT_BASE_ATTRS,
  DEFAULT_BIS_WEIGHTS,
  ZERO_DEFENSE_WEIGHTS,
  optimizeTopBisFromArsenal,
  type ArsenalOptimizeResult,
  type BisConstraints,
  type BisPriorityWeights,
} from '../engine/arsenalOptimizer'
import { fmt, fmtPct } from '../engine/fmt'
import { calcResult } from '../engine/calculator'
import { hasCustomBaseLayer } from '../engine/characterLayers'
import type { Build, BuildSkillCores } from '../engine/types'

interface BisOptimizerProps {
  onOpenCharacter?: () => void
  onOpenBuilds?: () => void
}

const WEIGHT_FIELDS: Array<{ key: keyof BisPriorityWeights; label: string; labelEn: string; color: string }> = [
  { key: 'dps',          label: 'DPS Real (Engine)',       labelEn: 'Real DPS (Engine)',     color: '#f0cc55' },
  { key: 'critChance',   label: 'Chance de Crítico',       labelEn: 'Critical Hit Chance',   color: '#fbbf24' },
  { key: 'critDmg',      label: 'Ganho Dano Crítico',      labelEn: 'Critical Damage %',     color: '#f59e0b' },
  { key: 'heavyChance',  label: 'Chance Ataque Pesado',    labelEn: 'Heavy Attack Chance',   color: '#c084fc' },
  { key: 'heavyDmg',     label: 'Ganho Dano Pesado',       labelEn: 'Heavy Attack Damage %', color: '#a78bfa' },
  { key: 'bonusDmg',     label: 'Bônus de Dano',           labelEn: 'Bonus Damage',          color: '#fb923c' },
  { key: 'attackSpeed',  label: 'Velocidade de Ataque',    labelEn: 'Attack Speed',          color: '#38bdf8' },
  { key: 'cdr',          label: 'Vel. de Recarga (CDR)',   labelEn: 'Cooldown Speed (CDR)',  color: '#34d399' },
  { key: 'blockOffhand', label: 'Bloqueio / Off-Hand',     labelEn: 'Block / Off-Hand',      color: '#3dd68c' },
  { key: 'attrSTR',      label: 'Atributo: Força (FOR)',   labelEn: 'Attribute: Strength (STR)',  color: '#f87171' },
  { key: 'attrDEX',      label: 'Atributo: Destreza (DES)',labelEn: 'Attribute: Dexterity (DEX)', color: '#fbbf24' },
  { key: 'attrWIS',      label: 'Atributo: Sabedoria (SAB)',labelEn: 'Attribute: Wisdom (WIS)',   color: '#60a5fa' },
  { key: 'attrPER',      label: 'Atributo: Percepção (PER)',labelEn: 'Attribute: Perception (PER)', color: '#a78bfa' },
  { key: 'attrCON',      label: 'Atributo: Fortaleza (CON)',labelEn: 'Attribute: Fortitude (CON)', color: '#94a3b8' },
]

const DEFENSE_WEIGHT_FIELDS: Array<{ key: keyof BisPriorityWeights; label: string; labelEn: string; color: string }> = [
  { key: 'allEvasion',        label: 'Esquiva (Todas)',           labelEn: 'Evasion (All)',            color: '#38bdf8' },
  { key: 'meleeEvasion',      label: 'Esquiva Corpo a Corpo',     labelEn: 'Melee Evasion',            color: '#60a5fa' },
  { key: 'rangedEvasion',     label: 'Esquiva à Distância',       labelEn: 'Ranged Evasion',           color: '#60a5fa' },
  { key: 'magicEvasion',      label: 'Esquiva Mágica',            labelEn: 'Magic Evasion',            color: '#60a5fa' },
  { key: 'allEndurance',      label: 'Resist. Crítica (Todas)',   labelEn: 'Endurance (All)',          color: '#a78bfa' },
  { key: 'meleeEndurance',    label: 'Resist. Crít. Corpo a Corpo', labelEn: 'Melee Endurance',        color: '#c084fc' },
  { key: 'rangedEndurance',   label: 'Resist. Crít. à Distância', labelEn: 'Ranged Endurance',         color: '#c084fc' },
  { key: 'magicEndurance',    label: 'Resist. Crít. Mágica',      labelEn: 'Magic Endurance',          color: '#c084fc' },
  { key: 'heavyEvasion',      label: 'Evasão Ataque Pesado',      labelEn: 'Heavy Attack Evasion',     color: '#34d399' },
  { key: 'skillDamageResist', label: 'Resist. Dano Habilidade',   labelEn: 'Skill Damage Resistance',  color: '#2dd4bf' },
  { key: 'damageReduction',   label: 'Redução de Dano',           labelEn: 'Damage Reduction',         color: '#fbbf24' },
  { key: 'maxHealth',         label: 'Vida Máxima',               labelEn: 'Max Health',               color: '#f87171' },
]

export function BisOptimizer({ onOpenCharacter, onOpenBuilds }: BisOptimizerProps): React.ReactElement {
  const { isEn, tr } = useLangText()
  const { characters, activeCharacterId, loadFromDisk, setActiveCharacter } = useCharacters()
  const { builds, saveBuild, setActive } = useBuilds()
  const { state: overlayState } = useOverlay()
  const [savedPulls, setSavedPulls] = useState<OverlayPullFingerprint[]>([])
  const [selectedPullId, setSelectedPullId] = useState<string>('')
  const [simulationMode, setSimulationMode] = useState<SimulationMode>('timeline60s')

  useEffect(() => {
    void (async () => {
      try {
        const raw = await window.dataAPI?.read?.('overlay-encounters.json')
        const fps = extractPullFingerprintsFromEncounters(raw)
        setSavedPulls(fps)
        if (fps.length > 0) {
          setSelectedPullId((cur) => cur || fps[0].id)
          setSimulationMode('overlayPull')
        }
      } catch { /* ignora se sem arquivo */ }
    })()
  }, [])

  const availablePulls = useMemo(() => {
    const liveFp = extractOverlayPullFingerprint(overlayState.session, 'live_session')
    return liveFp ? [liveFp, ...savedPulls] : savedPulls
  }, [overlayState.session, savedPulls])

  const overlayPull = useMemo(
    () => availablePulls.find((p) => p.id === selectedPullId) ?? availablePulls[0] ?? null,
    [availablePulls, selectedPullId],
  )

  useEffect(() => {
    void loadFromDisk()
  }, [loadFromDisk])

  const charList = useMemo(() => Object.values(characters), [characters])
  const activeChar = activeCharacterId ? characters[activeCharacterId] ?? charList[0] ?? null : charList[0] ?? null
  const totalOwned = activeChar ? Object.keys(activeChar.ownedEquipment).length : 0

  // Apenas Fichas Reais capturadas da janela de status (com characterSnapshot) servem como régua de delta.
  // Builds geradas pelo BiS (build_bis_*) ou conjuntos de equipamento do login (build_net_*) não entram aqui.
  const candidateBaseBuilds = useMemo(() => {
    return Object.values(builds)
      .filter((b) => Boolean(b.characterSnapshot) && b.equippedSlots && Object.keys(b.equippedSlots).length > 0)
      .filter((b) => !b.id.startsWith('build_bis_') && !b.id.startsWith('build_net_'))
      .filter((b) => !activeChar || !b.characterId || b.characterId === activeChar.id)
      .sort((a, b) => (b.importedAt ?? '').localeCompare(a.importedAt ?? ''))
  }, [builds, activeChar])

  const [baseBuildId, setBaseBuildId] = useState<string>('__auto__')

  const selectedBaseBuild: Build | null = useMemo(() => {
    if (baseBuildId === '') return null
    if (baseBuildId === '__auto__') {
      return candidateBaseBuilds[0] ?? null
    }
    const found = builds[baseBuildId] ?? null
    return found && Boolean(found.characterSnapshot) ? found : null
  }, [baseBuildId, candidateBaseBuilds, builds])

  const defaultPreset = BIS_PRESETS[0]
  const [poolMode, setPoolMode] = useState<'owned' | 'all'>('owned')
  const [presetId, setPresetId] = useState<string>(defaultPreset.id)
  const [attackType, setAttackType] = useState<'melee' | 'ranged' | 'magic'>(defaultPreset.attackType)
  const [mainWeapon, setMainWeapon] = useState<string>(defaultPreset.weaponMainCategory)
  const [offWeapon, setOffWeapon] = useState<string>(defaultPreset.weaponOffCategory)
  const [shortFight60s, setShortFight60s] = useState<boolean>(defaultPreset.shortFight60s)
  const [requireCoreActivation, setRequireCoreActivation] = useState<boolean>(true)
  const [statPointsPool, setStatPointsPool] = useState<number>(59)
  const [baseAttrs, setBaseAttrs] = useState<Record<'STR' | 'DEX' | 'WIS' | 'PER' | 'CON', number>>({ ...DEFAULT_BASE_ATTRS })
  const [showAdvancedCalib, setShowAdvancedCalib] = useState<boolean>(false)
  const [showExtras, setShowExtras] = useState<boolean>(false)
  const [showDefenseWeights, setShowDefenseWeights] = useState<boolean>(false)
  const [showDefenseResult, setShowDefenseResult] = useState<boolean>(false)
  const [extraCharStats, setExtraCharStats] = useState<Record<string, number>>({})
  const [skillCores, setSkillCores] = useState<BuildSkillCores>({ ...defaultPreset.skillCores })
  const [constraints, setConstraints] = useState<BisConstraints>({ ...defaultPreset.constraints })
  const [weights, setWeights] = useState<BisPriorityWeights>({ ...defaultPreset.weights })

  const activeDefenseCount = useMemo(
    () => DEFENSE_WEIGHT_FIELDS.filter((f) => (weights[f.key] ?? 0) > 0).length,
    [weights],
  )
  const activePresetName = useMemo(() => {
    if (presetId === 'custom') return 'Personalizado'
    return BIS_PRESETS.find((p) => p.id === presetId)?.name ?? 'Personalizado'
  }, [presetId])

  const [results, setResults] = useState<ArsenalOptimizeResult[]>([])
  const [selectedRank, setSelectedRank] = useState<number>(0)
  const [statusMsg, setStatusMsg] = useState<string | null>(null)

  function flash(msg: string) {
    setStatusMsg(msg)
    setTimeout(() => setStatusMsg((cur) => (cur === msg ? null : cur)), 5000)
  }

  function applyPreset(id: string) {
    setPresetId(id)
    const p = BIS_PRESETS.find((x) => x.id === id)
    if (!p) return
    setAttackType(p.attackType)
    setMainWeapon(p.weaponMainCategory)
    setOffWeapon(p.weaponOffCategory)
    setShortFight60s(p.shortFight60s)
    setSkillCores({ ...p.skillCores })
    setConstraints({ ...p.constraints })
    setWeights({ ...p.weights })
  }

  function setConstraintVal(key: keyof BisConstraints, raw: string) {
    setPresetId('custom')
    const num = Number(raw)
    setConstraints((prev) => {
      const next = { ...prev }
      if (!raw.trim() || !Number.isFinite(num) || num <= 0) delete next[key]
      else next[key] = num
      return next
    })
  }

  function setWeightVal(key: keyof BisPriorityWeights, val: number) {
    setPresetId('custom')
    setWeights((prev) => ({ ...prev, [key]: val }))
  }

  function handleCalculate() {
    if (poolMode === 'owned' && (!activeChar || totalOwned === 0)) {
      flash('Adicione ou sincronize peças no Meu Arsenal (👤 Personagem) ou altere a fonte para "Todos os Itens do Jogo".')
      return
    }
    const top = optimizeTopBisFromArsenal(
      {
        ownedEquipment: activeChar?.ownedEquipment ?? {},
        poolMode,
        attackType,
        weaponMainCategory: mainWeapon,
        weaponOffCategory: offWeapon,
        shortFight60s,
        constraints,
        weights,
        skillCores,
        requireCoreActivation,
        baseAttrs,
        statPointsPool,
        extraCharStats,
        baseBuild: selectedBaseBuild,
        baseLayer: activeChar?.baseLayer ?? null,
        masteryPreset:
          activeChar?.masteryPresets?.find((p) => p.id === activeChar.activeMasteryPresetId) ??
          activeChar?.masteryPresets?.[0] ??
          null,
        artifactPreset:
          activeChar?.artifactPresets?.find((p) => p.id === activeChar.activeArtifactPresetId) ??
          activeChar?.artifactPresets?.[0] ??
          null,
        runePreset:
          activeChar?.runePresets?.find((p) => p.id === activeChar.activeRunePresetId) ??
          activeChar?.runePresets?.[0] ??
          null,
        simulationMode,
        overlayPull,
      },
      3,
    )
    setResults(top)
    setSelectedRank(0)
  }

  async function handleSaveResultAsBuild(res: ArsenalOptimizeResult, rankIdx: number) {
    if (!activeChar) return
    const comboLabel = [
      mainWeapon ? (WEAPON_CATEGORY_LABELS_PT[mainWeapon] ?? mainWeapon) : '',
      offWeapon ? (WEAPON_CATEGORY_LABELS_PT[offWeapon] ?? offWeapon) : '',
    ].filter(Boolean).join(' / ')

    const metSummary = res.constraintChecks.length > 0
      ? `Metas: ${res.constraintChecks.map((c) => `${c.met ? 'OK' : 'FALTA'} ${c.label} ${c.actual}/${c.target}${c.unit}`).join(', ')}`
      : ''

    const newBuild: Build = {
      id: `build_bis_${Date.now()}`,
      characterId: activeChar.id,
      name: `${activeChar.name} · BiS #${rankIdx + 1} (${comboLabel || 'Arsenal'})`,
      weaponCombo: comboLabel || 'Personalizado',
      notes: [metSummary, ...res.activeBonuses].filter(Boolean).join(' | '),
      importedAt: new Date().toISOString(),
      stats: res.stats,
      equippedSlots: res.equippedSlots,
      slotExtraStats: res.slotExtraStats,
      skillCores: res.skillCores,
      rawAttributes: {
        Strength:   { total: res.attrs.STR, display: String(res.attrs.STR) },
        Dexterity:  { total: res.attrs.DEX, display: String(res.attrs.DEX) },
        Wisdom:     { total: res.attrs.WIS, display: String(res.attrs.WIS) },
        Perception: { total: res.attrs.PER, display: String(res.attrs.PER) },
        Fortitude:  { total: res.attrs.CON, display: String(res.attrs.CON) },
      },
    }
    await saveBuild(newBuild)
    setActive(newBuild.id)
    flash(`✅ Build "${newBuild.name}" salva e ativada!`)
  }

  const currentResult = results[selectedRank] ?? null

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
      <div className="tl-hero" style={{ flexShrink: 0 }}>
        <h1>{tr('🎯 Otimizador BiS · Metas & Prioridades', '🎯 BiS Optimizer · Goals & Priorities')}</h1>
        <p>
          {tr(
            'Defina seus requisitos obrigatórios (ex.: Crítico ≥ 3.000 para Emboscada, 120 DES / 120 SAB) e pesos de prioridade — o motor calcula o Top 3 usando exclusivamente o seu Arsenal.',
            'Set your hard requirements (e.g. Crit ≥ 3,000, 120 DEX / 120 WIS) and priority weights — Engine v2 computes the Top 3 setups from your Arsenal or the full catalog.',
          )}
        </p>
      </div>

      <div style={{ flex: 1, overflowY: 'auto', padding: '0 1.75rem 2rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        {statusMsg && (
          <div className="tl-panel" style={{ padding: '0.55rem 0.9rem', fontSize: '0.8rem', borderColor: 'rgba(61,214,140,0.45)', color: '#3dd68c' }}>
            {statusMsg}
          </div>
        )}

        {/* ── Barra Superior (2 linhas limpas com mini-labels + pílulas de camadas) ── */}
        <div className="tl-panel" style={{ borderColor: 'var(--border-gold)', padding: '0.85rem 1.05rem', display: 'flex', flexDirection: 'column', gap: 10 }}>
          {/* Linha 1: Personagem, Fonte, Camadas ativas, Arsenal e CTA Calcular */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 10, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'flex-end', gap: 10, flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                <span style={{ fontSize: '0.6rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.07em', color: 'var(--text-muted)' }}>
                  {tr('Personagem', 'Character')}
                </span>
                <select
                  className="tl-input"
                  value={activeChar?.id ?? ''}
                  onChange={(e) => { setActiveCharacter(e.target.value); setResults([]) }}
                  style={{ fontSize: '0.78rem', padding: '0.32rem 0.55rem', fontWeight: 600 }}
                >
                  {charList.map((c) => (
                    <option key={c.id} value={c.id}>
                      👤 {c.name} ({Object.keys(c.ownedEquipment).length} {tr('peças', 'items')})
                    </option>
                  ))}
                </select>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                <span style={{ fontSize: '0.6rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.07em', color: 'var(--text-muted)' }}>
                  {tr('Fonte de Itens', 'Item Pool')}
                </span>
                <select
                  className="tl-input"
                  value={poolMode}
                  onChange={(e) => { setPoolMode(e.target.value as 'owned' | 'all'); setResults([]) }}
                  style={{
                    fontSize: '0.78rem',
                    padding: '0.32rem 0.55rem',
                    fontWeight: 700,
                    borderColor: poolMode === 'all' ? 'rgba(96,165,250,0.55)' : 'rgba(212,175,55,0.45)',
                    color: poolMode === 'all' ? '#93c5fd' : '#f0cc55',
                  }}
                >
                  <option value="owned">{tr(`🎒 Somente Meu Arsenal (${totalOwned} peças)`, `🎒 My Arsenal Only (${totalOwned} items)`)}</option>
                  <option value="all">{tr('🌐 Todos os Itens do Jogo (BiS Teórico)', '🌐 All Game Items (Global BiS)')}</option>
                </select>
              </div>

              {activeChar && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap', paddingBottom: 3 }}>
                  {[
                    { label: 'Base', ok: hasCustomBaseLayer(activeChar.baseLayer) },
                    { label: tr('Maestrias', 'Masteries'), ok: (activeChar.masteryPresets?.length ?? 0) > 0 },
                    { label: tr('Artefatos', 'Artifacts'), ok: (activeChar.artifactPresets?.length ?? 0) > 0 },
                    { label: tr('Runas', 'Runes'), ok: (activeChar.runePresets?.length ?? 0) > 0 },
                  ].map((l) => (
                    <span
                      key={l.label}
                      style={{
                        fontSize: '0.65rem',
                        fontWeight: 700,
                        padding: '2px 7px',
                        borderRadius: 999,
                        background: l.ok ? 'rgba(61,214,140,0.1)' : 'rgba(255,255,255,0.03)',
                        border: `1px solid ${l.ok ? 'rgba(61,214,140,0.35)' : 'rgba(255,255,255,0.08)'}`,
                        color: l.ok ? '#86efac' : 'var(--text-muted)',
                      }}
                    >
                      {l.label} {l.ok ? '✓' : '—'}
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              {onOpenCharacter && (
                <button className="tl-btn-ghost" onClick={onOpenCharacter} style={{ fontSize: '0.74rem' }}>
                  🎒 Arsenal
                </button>
              )}
              <button
                className="tl-btn"
                onClick={handleCalculate}
                style={{ background: 'linear-gradient(135deg, #d4af37, #f0cc55)', color: '#11131a', fontWeight: 800, padding: '0.45rem 1.15rem', fontSize: '0.82rem' }}
              >
                {tr('🏆 Calcular Top 3 BiS', '🏆 Calculate Top 3 BiS')}
              </button>
            </div>
          </div>

          {/* Linha 2: Preset de Metas + Régua de Calibração */}
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: 10, flexWrap: 'wrap', paddingTop: 8, borderTop: '1px solid rgba(255,255,255,0.06)' }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 3, flex: '1 1 260px', maxWidth: 380 }}>
              <span style={{ fontSize: '0.6rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.07em', color: 'var(--text-muted)' }}>
                {tr('Preset de Metas & Pesos', 'Meta Build Preset (36 PvE/PvP)')}
              </span>
              <select
                className="tl-input"
                value={presetId}
                onChange={(e) => applyPreset(e.target.value)}
                style={{ fontSize: '0.77rem', padding: '0.3rem 0.55rem', width: '100%' }}
              >
                {[
                  {
                    label: tr('⚔️ DPS Corpo a Corpo (PvE & PvP)', '⚔️ Melee DPS (PvE & PvP)'),
                    match: (p: typeof BIS_PRESETS[number]) =>
                      p.attackType === 'melee' &&
                      !p.id.startsWith('tank_') &&
                      !p.id.startsWith('templar_') &&
                      p.id !== 'pvp_defensivo' &&
                      p.id !== 'pure_dps',
                  },
                  {
                    label: tr('🏹 DPS à Distância (PvE & PvP)', '🏹 Ranged DPS (PvE & PvP)'),
                    match: (p: typeof BIS_PRESETS[number]) => p.attackType === 'ranged',
                  },
                  {
                    label: tr('🔮 DPS Mágico (PvE & PvP)', '🔮 Magic DPS (PvE & PvP)'),
                    match: (p: typeof BIS_PRESETS[number]) =>
                      p.attackType === 'magic' &&
                      !p.id.startsWith('healer_') &&
                      !p.id.startsWith('wand_orb_healer_'),
                  },
                  {
                    label: tr('🛡️ Tanks (PvE & PvP)', '🛡️ Tanks (PvE & PvP)'),
                    match: (p: typeof BIS_PRESETS[number]) =>
                      p.id.startsWith('tank_') || p.id.startsWith('templar_'),
                  },
                  {
                    label: tr('💚 Healers (PvE & PvP)', '💚 Healers (PvE & PvP)'),
                    match: (p: typeof BIS_PRESETS[number]) =>
                      p.id.startsWith('healer_') || p.id.startsWith('wand_orb_healer_'),
                  },
                  {
                    label: tr('⚙️ Genéricos', '⚙️ Generic'),
                    match: (p: typeof BIS_PRESETS[number]) =>
                      p.id === 'pvp_defensivo' || p.id === 'pure_dps',
                  },
                ].map((group) => {
                  const items = BIS_PRESETS.filter(group.match)
                  if (items.length === 0) return null
                  return (
                    <optgroup key={group.label} label={group.label}>
                      {items.map((p) => (
                        <option key={p.id} value={p.id}>{p.name}</option>
                      ))}
                    </optgroup>
                  )
                })}
                {presetId === 'custom' && <option value="custom">{tr('🎛️ Personalizado', '🎛️ Custom')}</option>}
              </select>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 3, flex: '1 1 280px', maxWidth: 440 }}>
              <span style={{ fontSize: '0.6rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.07em', color: 'var(--text-muted)' }}>
                Régua de Calibração (Chassi)
              </span>
              <select
                className="tl-input"
                value={selectedBaseBuild?.id ?? ''}
                onChange={(e) => { setBaseBuildId(e.target.value); setResults([]) }}
                title="Calibra automaticamente Maestrias, Runas, Artefatos, Caminho Estelar e Passivas usando a diferença da sua Ficha Real importada"
                style={{
                  fontSize: '0.77rem',
                  padding: '0.3rem 0.55rem',
                  fontWeight: 700,
                  borderColor: selectedBaseBuild ? 'rgba(61,214,140,0.55)' : 'rgba(255,255,255,0.16)',
                  color: selectedBaseBuild ? '#3dd68c' : 'var(--text-soft)',
                  width: '100%',
                }}
              >
                <option value="">
                  {hasCustomBaseLayer(activeChar?.baseLayer) || (activeChar?.masteryPresets?.length ?? 0) > 0 || (activeChar?.artifactPresets?.length ?? 0) > 0 || (activeChar?.runePresets?.length ?? 0) > 0
                    ? '🧬 Camadas do Personagem (Base + Maestrias + Artefatos + Runas) + Equipamentos'
                    : '⚙️ Sem Build Base (Equipamentos Puros)'}
                </option>
                {candidateBaseBuilds.map((b) => (
                  <option key={b.id} value={b.id}>
                    📌 Base (Ficha Real): {b.name} ({fmt(calcResult(b.stats).trueDps)} DPS)
                  </option>
                ))}
              </select>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 3, flex: '1 1 260px', maxWidth: 420 }}>
              <span style={{ fontSize: '0.6rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.07em', color: 'var(--text-muted)' }}>
                Simulação de Combate (Referência BiS)
              </span>
              <select
                className="tl-input"
                value={simulationMode === 'overlayPull' && overlayPull ? `pull:${overlayPull.id}` : simulationMode}
                onChange={(e) => {
                  const v = e.target.value
                  if (v.startsWith('pull:')) {
                    setSelectedPullId(v.slice(5))
                    setSimulationMode('overlayPull')
                  } else {
                    setSimulationMode(v as SimulationMode)
                  }
                  setResults([])
                }}
                style={{
                  fontSize: '0.77rem',
                  padding: '0.3rem 0.55rem',
                  fontWeight: 700,
                  borderColor: simulationMode === 'overlayPull' ? 'rgba(192,132,252,0.55)' : 'rgba(96,165,250,0.45)',
                  color: simulationMode === 'overlayPull' ? '#d8b4fe' : '#93c5fd',
                  width: '100%',
                }}
              >
                {availablePulls.map((p) => (
                  <option key={p.id} value={`pull:${p.id}`}>
                    📡 Híbrido: {p.label}
                  </option>
                ))}
                <option value="timeline60s">⚡ Timeline 60s Offline (Skills + Procs)</option>
                <option value="singleSkill">📐 Skill Única (Clássico)</option>
              </select>
            </div>
          </div>
        </div>

        {/* ── Corpo 2 Colunas: Configuração | Resultados ─────────────────── */}
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(370px, 430px) 1fr', gap: '1rem', alignItems: 'start' }}>
          {/* ESQUERDA: Configuração de Metas e Prioridades */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
            {/* 1. Armas, Escopo e Núcleos */}
            <div className="tl-panel" style={{ padding: '0.85rem 1rem', display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div className="tl-eyebrow" style={{ color: '#f0cc55' }}>{tr('1. Classe, Armas & Núcleos da Build', '1. Class, Weapons & Skill Cores')}</div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <div>
                  <div style={{ fontSize: '0.66rem', color: 'var(--text-muted)', marginBottom: 2 }}>{tr('Arma Principal', 'Main Weapon')}</div>
                  <select className="tl-input" value={mainWeapon} onChange={(e) => { setPresetId('custom'); setMainWeapon(e.target.value) }} style={{ width: '100%', fontSize: '0.74rem', padding: '0.26rem 0.45rem' }}>
                    <option value="">{tr('Qualquer', 'Any')}</option>
                    {Object.keys(WEAPON_CATEGORY_LABELS_PT).map((k) => <option key={k} value={k}>{getWeaponCategoryLabel(k, isEn)}</option>)}
                  </select>
                </div>
                <div>
                  <div style={{ fontSize: '0.66rem', color: 'var(--text-muted)', marginBottom: 2 }}>{tr('Arma Secundária', 'Off-Hand Weapon')}</div>
                  <select className="tl-input" value={offWeapon} onChange={(e) => { setPresetId('custom'); setOffWeapon(e.target.value) }} style={{ width: '100%', fontSize: '0.74rem', padding: '0.26rem 0.45rem' }}>
                    <option value="">{tr('Qualquer', 'Any')}</option>
                    {Object.keys(WEAPON_CATEGORY_LABELS_PT).map((k) => <option key={k} value={k}>{getWeaponCategoryLabel(k, isEn)}</option>)}
                  </select>
                </div>
              </div>

              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <select className="tl-input" value={attackType} onChange={(e) => { setPresetId('custom'); setAttackType(e.target.value as 'melee' | 'ranged' | 'magic') }} style={{ fontSize: '0.74rem', padding: '0.24rem 0.45rem' }}>
                  <option value="melee">{tr('⚔️ Corpo a Corpo (Melee)', '⚔️ Melee')}</option>
                  <option value="ranged">{tr('🏹 Distância (Ranged)', '🏹 Ranged')}</option>
                  <option value="magic">{tr('✨ Mágico (Magic)', '✨ Magic')}</option>
                </select>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.73rem', color: '#e2e4ec', cursor: 'pointer' }}>
                  <input type="checkbox" checked={shortFight60s} onChange={(e) => { setPresetId('custom'); setShortFight60s(e.target.checked) }} />
                  {tr('Luta ≤ 1 min (Eclipse Off-Hand)', 'Fight ≤ 1 min (Short Burst)')}
                </label>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, paddingTop: 4, borderTop: '1px solid rgba(255,255,255,0.06)' }}>
                <SkillCorePicker
                  target="weapon"
                  label="💎 Núcleo de Arma"
                  valueId={skillCores.weapon}
                  onChange={(id) => { setPresetId('custom'); setSkillCores((prev) => ({ ...prev, weapon: id })) }}
                />
                <SkillCorePicker
                  target="armor"
                  label="💎 Núcleo de Armadura"
                  valueId={skillCores.armor}
                  onChange={(id) => { setPresetId('custom'); setSkillCores((prev) => ({ ...prev, armor: id })) }}
                />
                <SkillCorePicker
                  target="accessory"
                  label="💎 Núcleo de Acessório"
                  valueId={skillCores.accessory}
                  onChange={(id) => { setPresetId('custom'); setSkillCores((prev) => ({ ...prev, accessory: id })) }}
                />
                {(() => {
                  const wc = skillCores.weapon ? SKILL_CORE_BY_ID.get(skillCores.weapon) : null
                  const reqLabel = wc?.weaponCategory ? (WEAPON_CATEGORY_LABELS_PT[wc.weaponCategory] ?? wc.weaponCategory) : null
                  return (
                    <>
                      <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.72rem', color: '#f0cc55', cursor: 'pointer', marginTop: 2 }}>
                        <input
                          type="checkbox"
                          checked={requireCoreActivation}
                          onChange={(e) => setRequireCoreActivation(e.target.checked)}
                        />
                        Exigir ativação dos Núcleos selecionados no BiS
                      </label>
                      {wc && reqLabel && (
                        <div style={{ fontSize: '0.67rem', color: '#f0cc55', background: 'rgba(212,175,55,0.08)', padding: '0.32rem 0.5rem', borderRadius: 5, lineHeight: 1.4 }}>
                          💡 <strong>{wc.namePt}</strong> exige <strong>{reqLabel} Heroica</strong> para ativar
                          {wc.id === 'Perk_dagger_aa_S1_001' ? ' (e Crit ≥ 3.000 para +35% Dano Crítico).' : '.'}
                        </div>
                      )}
                    </>
                  )
                })()}
              </div>
            </div>

            {/* 2. Metas Obrigatórias (Thresholds) */}
            <div className="tl-panel" style={{ padding: '0.85rem 1rem', display: 'flex', flexDirection: 'column', gap: 8, borderColor: 'rgba(240,150,90,0.35)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div className="tl-eyebrow" style={{ color: '#f0965a' }}>2. Requisitos Obrigatórios (Mínimos)</div>
                <button
                  className="tl-btn-ghost"
                  style={{ fontSize: '0.66rem', padding: '0.12rem 0.45rem' }}
                  onClick={() => { setPresetId('custom'); setConstraints({}) }}
                >
                  Limpar metas
                </button>
              </div>
              <div style={{ fontSize: '0.69rem', color: 'var(--text-muted)' }}>
                Deixe em branco o que for livre. Combinações que atingem todas as metas sempre vencem.
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 7 }}>
                {([
                  ['minCrit',            'Crítico mín. (ex: 3000)'],
                  ['minHeavy',           'Ataque Pesado mín.'],
                  ['minAttackSpeedPct',  'Vel. Ataque % mín.'],
                  ['minCdrPct',          'Recarga (CDR) % mín.'],
                  ['minBlockOffhandPct', 'Bloqueio / Off-Hand %'],
                ] as const).map(([key, label]) => (
                  <div key={key}>
                    <div style={{ fontSize: '0.65rem', color: 'var(--text-soft)', marginBottom: 2 }}>{label}</div>
                    <input
                      type="number"
                      className="tl-input font-mono"
                      placeholder="Livre"
                      value={constraints[key] ?? ''}
                      onChange={(e) => setConstraintVal(key, e.target.value)}
                      style={{ width: '100%', fontSize: '0.76rem', padding: '0.24rem 0.45rem' }}
                    />
                  </div>
                ))}
              </div>

              <div style={{ fontSize: '0.66rem', color: 'var(--text-muted)', marginTop: 2 }}>Atributos Mínimos (teto do jogo = 130)</div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 5 }}>
                {([
                  ['minSTR', 'FOR'],
                  ['minDEX', 'DES'],
                  ['minWIS', 'SAB'],
                  ['minPER', 'PER'],
                  ['minCON', 'CON'],
                ] as const).map(([key, label]) => (
                  <div key={key}>
                    <div style={{ fontSize: '0.64rem', color: '#f0cc55', fontWeight: 700, textAlign: 'center', marginBottom: 2 }}>{label}</div>
                    <input
                      type="number"
                      min={0}
                      max={130}
                      className="tl-input font-mono"
                      placeholder="—"
                      value={constraints[key] ?? ''}
                      onChange={(e) => setConstraintVal(key, e.target.value)}
                      style={{ width: '100%', fontSize: '0.75rem', padding: '0.22rem 0.25rem', textAlign: 'center' }}
                    />
                  </div>
                ))}
              </div>

              {/* Aviso de calibração pela Ficha Real + Acordeão Calibração Avançada */}
              <div style={{ marginTop: 6, paddingTop: 8, borderTop: '1px solid rgba(255,255,255,0.06)', display: 'flex', flexDirection: 'column', gap: 6 }}>
                {selectedBaseBuild && (
                  <div style={{ fontSize: '0.67rem', color: '#3dd68c', background: 'rgba(61,214,140,0.09)', border: '1px solid rgba(61,214,140,0.3)', padding: '0.35rem 0.55rem', borderRadius: 6, lineHeight: 1.4 }}>
                    ✅ <strong>Calibrado pela Ficha Real "{selectedBaseBuild.name}"</strong> — Maestrias, Runas, Artefatos e Passivas incluídos por delta.
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => setShowAdvancedCalib((v) => !v)}
                  style={{
                    width: '100%',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    fontSize: '0.72rem',
                    fontWeight: 700,
                    padding: '0.36rem 0.6rem',
                    borderRadius: 6,
                    cursor: 'pointer',
                    background: showAdvancedCalib ? 'rgba(212,175,55,0.12)' : 'rgba(255,255,255,0.03)',
                    border: `1px solid ${showAdvancedCalib ? 'rgba(212,175,55,0.45)' : 'rgba(255,255,255,0.1)'}`,
                    color: showAdvancedCalib ? '#f0cc55' : 'var(--text-soft)',
                  }}
                >
                  <span>⚙️ Calibração Avançada (Pontos livres · Base · Bônus extras)</span>
                  <span className="font-mono" style={{ fontSize: '0.66rem' }}>
                    {statPointsPool} pts{Object.keys(extraCharStats).length > 0 ? ` · +${Object.keys(extraCharStats).length}` : ''} {showAdvancedCalib ? '▾' : '▸'}
                  </span>
                </button>

                {showAdvancedCalib && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: '0.5rem 0.55rem', borderRadius: 7, background: 'rgba(15,17,23,0.55)', border: '1px solid rgba(255,255,255,0.06)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <span style={{ fontSize: '0.66rem', color: 'var(--text-soft)' }}>
                        Pontos livres (custo 1 até +20; 2 acima de +20):
                      </span>
                      <input
                        type="number"
                        min={0}
                        max={99}
                        className="tl-input font-mono"
                        value={statPointsPool}
                        onChange={(e) => setStatPointsPool(Math.max(0, Number(e.target.value) || 0))}
                        style={{ width: 58, fontSize: '0.75rem', padding: '0.18rem 0.3rem', textAlign: 'center', color: '#f0cc55', fontWeight: 700 }}
                      />
                    </div>
                    <div style={{ fontSize: '0.63rem', color: 'var(--text-muted)' }}>
                      Base s/ equipamentos (usado apenas no modo Equipamentos Puros):
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 5 }}>
                      {([
                        ['STR', 'FOR'],
                        ['DEX', 'DES'],
                        ['WIS', 'SAB'],
                        ['PER', 'PER'],
                        ['CON', 'CON'],
                      ] as const).map(([key, label]) => (
                        <div key={key}>
                          <div style={{ fontSize: '0.6rem', color: 'var(--text-muted)', textAlign: 'center', marginBottom: 1 }}>{label}</div>
                          <input
                            type="number"
                            min={10}
                            max={90}
                            className="tl-input font-mono"
                            value={baseAttrs[key]}
                            onChange={(e) => setBaseAttrs((prev) => ({ ...prev, [key]: Math.max(0, Number(e.target.value) || 0) }))}
                            style={{ width: '100%', fontSize: '0.73rem', padding: '0.18rem 0.2rem', textAlign: 'center' }}
                          />
                        </div>
                      ))}
                    </div>

                    <button
                      type="button"
                      onClick={() => setShowExtras((v) => !v)}
                      style={{
                        width: '100%',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        fontSize: '0.71rem',
                        fontWeight: 700,
                        padding: '0.32rem 0.55rem',
                        marginTop: 2,
                        borderRadius: 6,
                        cursor: 'pointer',
                        background: showExtras ? 'rgba(212,175,55,0.14)' : 'rgba(96,165,250,0.08)',
                        border: `1px solid ${showExtras ? 'rgba(212,175,55,0.5)' : 'rgba(96,165,250,0.3)'}`,
                        color: showExtras ? '#f0cc55' : '#93c5fd',
                      }}
                    >
                      <span>➕ Bônus Extras Manuais</span>
                      <span>
                        {Object.keys(extraCharStats).length > 0 ? `(${Object.keys(extraCharStats).length} ativos) ` : '(0) '}
                        {showExtras ? '▾' : '▸'}
                      </span>
                    </button>
                    {showExtras && (
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, paddingTop: 2 }}>
                        {([
                          ['critHitChance',      'Crit extra (Maestrias/Runas)'],
                          ['critDmgPct',         'Dano Crítico % extra'],
                          ['heavyAttackChance',  'Heavy extra (incl. Boss)'],
                          ['heavyAttackDmgComp', 'Dano Pesado % extra'],
                          ['bonusDmg',           'Bônus de Dano extra'],
                          ['attackSpeedPct',     'Vel. Ataque % extra'],
                          ['cdrPct',             'CDR % extra'],
                          ['skillDmgBoost',      'Amplif. Skill extra'],
                        ] as const).map(([key, label]) => (
                          <div key={key}>
                            <div style={{ fontSize: '0.61rem', color: 'var(--text-muted)', marginBottom: 1 }}>{label}</div>
                            <input
                              type="number"
                              className="tl-input font-mono"
                              placeholder="0"
                              value={extraCharStats[key] ?? ''}
                              onChange={(e) => {
                                const val = Number(e.target.value)
                                setExtraCharStats((prev) => {
                                  const next = { ...prev }
                                  if (!e.target.value.trim() || !Number.isFinite(val) || val === 0) delete next[key]
                                  else next[key] = val
                                  return next
                                })
                              }}
                              style={{ width: '100%', fontSize: '0.73rem', padding: '0.18rem 0.4rem' }}
                            />
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* 3. Prioridades / Pesos (0..100) */}
            <div className="tl-panel" style={{ padding: '0.85rem 1rem', display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div className="tl-eyebrow" style={{ color: '#60a5fa' }}>{tr('3. Prioridades de Otimização (0–100)', '3. Optimization Priorities (0–100)')}</div>
                <button
                  className="tl-btn-ghost"
                  style={{ fontSize: '0.66rem', padding: '0.12rem 0.45rem' }}
                  onClick={() => { setPresetId('custom'); setWeights({ ...DEFAULT_BIS_WEIGHTS }) }}
                >
                  {tr('Padrão', 'Reset')}
                </button>
              </div>
              <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)', marginBottom: 2 }}>
                {tr('Define o que o otimizador prioriza depois de cumprir os requisitos obrigatórios.', 'Controls what the optimizer prioritizes after satisfying hard constraints.')}
              </div>
              {WEIGHT_FIELDS.map((f) => (
                <div key={f.key} style={{ display: 'grid', gridTemplateColumns: '155px 1fr 32px', alignItems: 'center', gap: 8 }}>
                  <span style={{ fontSize: '0.71rem', color: weights[f.key] > 0 ? '#e2e4ec' : 'var(--text-muted)' }}>
                    {isEn ? f.labelEn : f.label}
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={weights[f.key]}
                    onChange={(e) => setWeightVal(f.key, Number(e.target.value))}
                    style={{ accentColor: f.color, cursor: 'pointer' }}
                  />
                  <span className="font-mono" style={{ fontSize: '0.71rem', fontWeight: 700, textAlign: 'right', color: weights[f.key] > 0 ? f.color : 'var(--text-muted)' }}>
                    {weights[f.key]}
                  </span>
                </div>
              ))}
            </div>

            {/* 4. Prioridades Defensivas / PvP (colapsável quando PvE) */}
            <div className="tl-panel" style={{ padding: '0.75rem 1rem', display: 'flex', flexDirection: 'column', gap: 6, borderColor: 'rgba(96,165,250,0.28)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <button
                  type="button"
                  onClick={() => setShowDefenseWeights((v) => !v)}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    padding: 0,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    textAlign: 'left',
                    flex: 1,
                  }}
                >
                  <span className="tl-eyebrow" style={{ color: '#93c5fd', margin: 0 }}>
                    4. Prioridades Defensivas / PvP
                  </span>
                  <span
                    className="font-mono"
                    style={{
                      fontSize: '0.62rem',
                      padding: '1px 6px',
                      borderRadius: 999,
                      background: activeDefenseCount > 0 ? 'rgba(96,165,250,0.16)' : 'rgba(255,255,255,0.05)',
                      color: activeDefenseCount > 0 ? '#93c5fd' : 'var(--text-muted)',
                      fontWeight: 700,
                    }}
                  >
                    {activeDefenseCount > 0 ? `PvP (${activeDefenseCount} ativos)` : 'PvE (0 ativos)'}
                  </span>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginLeft: 'auto' }}>
                    {showDefenseWeights || activeDefenseCount > 0 ? '▾' : '▸'}
                  </span>
                </button>
                {activeDefenseCount > 0 && (
                  <button
                    className="tl-btn-ghost"
                    style={{ fontSize: '0.66rem', padding: '0.12rem 0.45rem' }}
                    onClick={() => { setPresetId('custom'); setWeights((prev) => ({ ...prev, ...ZERO_DEFENSE_WEIGHTS })) }}
                  >
                    Zerar defesa
                  </button>
                )}
              </div>

              {(showDefenseWeights || activeDefenseCount > 0) && (
                <>
                  <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)', marginBottom: 2 }}>
                    {tr('Deixe em 0 para PvE puro ou aumente para montar builds PvP / Tank (Esquivas, Resistências, Redução e Vida).', 'Leave at 0 for pure PvE, or raise for PvP / Tank builds (Evasion, Endurance, Damage Reduction, Max Health).')}
                  </div>
                  {DEFENSE_WEIGHT_FIELDS.map((f) => (
                    <div key={f.key} style={{ display: 'grid', gridTemplateColumns: '165px 1fr 32px', alignItems: 'center', gap: 8 }}>
                      <span style={{ fontSize: '0.7rem', color: weights[f.key] > 0 ? '#e2e4ec' : 'var(--text-muted)' }}>
                        {isEn ? f.labelEn : f.label}
                      </span>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={5}
                        value={weights[f.key]}
                        onChange={(e) => setWeightVal(f.key, Number(e.target.value))}
                        style={{ accentColor: f.color, cursor: 'pointer' }}
                      />
                      <span className="font-mono" style={{ fontSize: '0.7rem', fontWeight: 700, textAlign: 'right', color: weights[f.key] > 0 ? f.color : 'var(--text-muted)' }}>
                        {weights[f.key]}
                      </span>
                    </div>
                  ))}
                </>
              )}
            </div>
          </div>

          {/* DIREITA: Resultados Top 3 BiS */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
            {results.length === 0 ? (
              <div className="tl-panel" style={{ padding: '2.5rem 1.5rem', textAlign: 'center', display: 'flex', flexDirection: 'column', gap: 10, alignItems: 'center' }}>
                <div style={{ fontSize: '2rem' }}>🎯</div>
                <div style={{ fontSize: '0.95rem', fontWeight: 700, color: '#f0cc55' }}>
                  {tr('Defina suas metas e clique em "Calcular Top 3 BiS" acima', 'Set your goals and click "Calculate Top 3 BiS" above')}
                </div>
                <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', maxWidth: 480, lineHeight: 1.5 }}>
                  {tr('Preset ativo:', 'Active preset:')} <strong style={{ color: '#e2e4ec' }}>{activePresetName}</strong>. {tr('Ajuste qualquer mínimo ou prioridade à esquerda e calcule sobre', 'Adjust any threshold or weight on the left and calculate across')}{' '}
                  {poolMode === 'owned' ? (
                    <>{tr('as', 'the')} <strong>{totalOwned} {tr('peças', 'items')}</strong> {tr('do Arsenal de', 'in the Arsenal of')} <strong>{activeChar?.name ?? tr('seu personagem', 'your character')}</strong></>
                  ) : (
                    <><strong>{tr('todos os itens do catálogo oficial', 'all items in the official catalog')}</strong></>
                  )}.
                </div>
                <details
                  style={{
                    marginTop: 8,
                    maxWidth: 540,
                    width: '100%',
                    textAlign: 'left',
                    background: 'rgba(255,255,255,0.025)',
                    border: '1px solid rgba(255,255,255,0.08)',
                    borderRadius: 8,
                    padding: '0.55rem 0.8rem',
                    fontSize: '0.73rem',
                    color: 'var(--text-soft)',
                  }}
                >
                  <summary style={{ cursor: 'pointer', fontWeight: 700, color: '#93c5fd' }}>
                    {tr('ℹ️ Nota Técnica: por que o DPS Index é menor que um parse de 900k no Guild Boss?', 'ℹ️ Technical Note: why is DPS Index lower than a 900k Guild Boss parse?')}
                  </summary>
                  <div style={{ marginTop: 6, lineHeight: 1.5, display: 'flex', flexDirection: 'column', gap: 5 }}>
                    <div>
                      <strong>{tr('• DPS Index (Offline):', '• DPS Index (Offline):')}</strong>{' '}
                      {tr(
                        'É um índice padronizado sem buffs de PT (sem Marca Mortal, Foco Elevado, Devoção de Sangue, Guardião ou Estelarita) feito para comparar trocas de peças e ganhos percentuais (+% DPS) de forma exata e sem ruído.',
                        'A standardized unbuffed baseline (no party buffs like Deadly Marker, High Focus, Blood Devotion, Guardian, or Stellarite) designed for clean, apples-to-apples % DPS comparisons across gear swaps.',
                      )}
                    </div>
                    <div>
                      <strong>{tr('• Modo Híbrido (Overlay Pull):', '• Hybrid Mode (Overlay Pull):')}</strong>{' '}
                      {tr(
                        'Quando você seleciona um combate real capturado no Overlay na barra superior, a simulação calibra sobre a sua rotação real de skills.',
                        'Select a real boss pull captured in the Overlay above to calibrate the simulation against your actual skill rotation.',
                      )}
                    </div>
                    <div>
                      <strong>{tr('• Regras reais da Engine v2:', '• Engine v2 In-Game Rules:')}</strong>{' '}
                      {tr(
                        'Cap de 130 nos atributos, 1 Armadura + 1 Acessório Heroicos obrigatórios para ativar Núcleos, 122 Núcleos de Habilidade modelados, Dano Pesado 1:1 (ID 288) e proteção contra acúmulo duplo de sets.',
                        '130 attribute cap, mandatory 1 Heroic Armor + 1 Heroic Accessory for Skill Core activation, 122 modeled Skill Cores, 1:1 Heavy Attack Damage (ID 288), and non-stacking set protection.',
                      )}
                    </div>
                  </div>
                </details>
              </div>
            ) : (
              <>
                {/* Seletor Top 3 */}
                <div style={{ display: 'grid', gridTemplateColumns: `repeat(${results.length}, 1fr)`, gap: 8 }}>
                  {results.map((r, i) => {
                    const isSel = selectedRank === i
                    const metCount = r.constraintChecks.filter((c) => c.met).length
                    const totalChecks = r.constraintChecks.length
                    return (
                      <button
                        key={i}
                        onClick={() => setSelectedRank(i)}
                        className="tl-card"
                        style={{
                          textAlign: 'left',
                          padding: '0.65rem 0.85rem',
                          borderColor: isSel ? '#f0cc55' : 'rgba(255,255,255,0.08)',
                          background: isSel ? 'rgba(212,175,55,0.12)' : 'rgba(255,255,255,0.02)',
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                          <span style={{ fontWeight: 800, fontSize: '0.82rem', color: i === 0 ? '#f0cc55' : '#e2e4ec' }}>
                            {i === 0 ? '🏆 #1 BiS' : tr(`#${i + 1} Alternativa`, `#${i + 1} Alternative`)}
                          </span>
                          {totalChecks > 0 && (
                            <span style={{ fontSize: '0.65rem', padding: '1px 6px', borderRadius: 4, fontWeight: 700, background: r.allConstraintsMet ? 'rgba(61,214,140,0.16)' : 'rgba(245,158,11,0.16)', color: r.allConstraintsMet ? '#3dd68c' : '#fbbf24' }}>
                              {r.allConstraintsMet ? tr('✅ Todas metas', '✅ All goals') : `⚠️ ${metCount}/${totalChecks}`}
                            </span>
                          )}
                        </div>
                        <div className="font-mono" style={{ fontSize: '0.92rem', fontWeight: 700, color: '#3dd68c', display: 'flex', alignItems: 'baseline', gap: 6, flexWrap: 'wrap' }}>
                          <span>{fmt(r.timelineSim ? r.timelineSim.dps : r.trueDps)} {simulationMode === 'overlayPull' ? 'DPS (Pull)' : 'DPS Index'}</span>
                          {r.baseBuildDps && r.baseBuildDps > 0 && (() => {
                            const deltaPct = ((r.trueDps - r.baseBuildDps) / r.baseBuildDps) * 100
                            const col = deltaPct >= 0.05 ? '#3dd68c' : deltaPct <= -0.05 ? '#f87171' : '#f0cc55'
                            return (
                              <span style={{ fontSize: '0.66rem', fontWeight: 700, color: col }}>
                                ({deltaPct >= 0 ? '+' : ''}{deltaPct.toFixed(2)}% {tr('vs Ficha', 'vs Sheet')})
                              </span>
                            )
                          })()}
                        </div>
                        <div style={{ fontSize: '0.66rem', color: 'var(--text-muted)', marginTop: 2 }}>
                          Crit {fmt(r.stats.critHitChance + (r.stats.bossCritChance || 0))} ({fmtPct(r.critPct)}) · Heavy {fmt(r.stats.heavyAttackChance + (r.stats.bossHeavyChance || 0))} ({fmtPct(r.heavyPct)})
                        </div>
                      </button>
                    )
                  })}
                </div>

                {/* Detalhe da combinação selecionada */}
                {currentResult && (
                  <div className="tl-panel" style={{ borderColor: 'rgba(212,175,55,0.45)', padding: '1rem 1.15rem', display: 'flex', flexDirection: 'column', gap: 12 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                      <div>
                        <div style={{ fontSize: '0.96rem', fontWeight: 800, color: '#f0cc55', display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <span>{selectedRank === 0 ? tr('🏆 #1 Combinação BiS', '🏆 #1 BiS Setup') : tr(`#${selectedRank + 1} Alternativa BiS`, `#${selectedRank + 1} BiS Alternative`)} · {currentResult.filledSlots}/14 slots</span>
                          <HelpTip
                            help={tr(
                              'O DPS Index é uma base padronizada sem buffs de PT (sem Marca Mortal / Foco Elevado / Guardião / Estelarita) para medir ganhos % exatos entre peças — por isso é menor que um parse buffado de 800k–900k em Guild Boss.',
                              'DPS Index is a standardized unbuffed baseline (no Deadly Marker / High Focus / Blood Devotion / Guardian / Stellarite) built for exact % gear comparisons — it is intentionally not a raid-buffed 800k–900k Guild Boss parse.',
                            )}
                          />
                          {currentResult.baseBuildDps && currentResult.baseBuildDps > 0 && (() => {
                            const deltaPct = ((currentResult.trueDps - currentResult.baseBuildDps) / currentResult.baseBuildDps) * 100
                            const isUp = deltaPct >= 0.05
                            const isDown = deltaPct <= -0.05
                            return (
                              <span
                                className="font-mono"
                                style={{
                                  fontSize: '0.72rem',
                                  padding: '2px 8px',
                                  borderRadius: 5,
                                  fontWeight: 700,
                                  background: isUp ? 'rgba(61,214,140,0.16)' : isDown ? 'rgba(248,113,113,0.16)' : 'rgba(240,204,85,0.16)',
                                  border: `1px solid ${isUp ? 'rgba(61,214,140,0.45)' : isDown ? 'rgba(248,113,113,0.45)' : 'rgba(240,204,85,0.45)'}`,
                                  color: isUp ? '#3dd68c' : isDown ? '#fca5a5' : '#f0cc55',
                                }}
                              >
                                {deltaPct >= 0 ? '+' : ''}{deltaPct.toFixed(2)}% {tr('vs Ficha Real', 'vs Live Sheet')} ({fmt(currentResult.baseBuildDps)} {tr('Índice', 'Index')})
                              </span>
                            )
                          })()}
                        </div>
                        <div style={{ fontSize: '0.71rem', color: 'var(--text-muted)' }}>
                          {tr('Score ponderado:', 'Weighted score:')} <strong style={{ color: '#e2e4ec' }}>{fmt(currentResult.score)}</strong>
                          {currentResult.calibratedFromBase && selectedBaseBuild && (
                            <span style={{ color: '#3dd68c', marginLeft: 8 }}>· {tr('Calibrado sobre', 'Calibrated on')} "{selectedBaseBuild.name}"</span>
                          )}
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: 8 }}>
                        <button
                          className="tl-btn"
                          style={{ fontSize: '0.75rem' }}
                          onClick={() => void handleSaveResultAsBuild(currentResult, selectedRank)}
                        >
                          {tr('💾 Salvar como Build', '💾 Save as Build')}
                        </button>
                        {onOpenBuilds && (
                          <button className="tl-btn-ghost" style={{ fontSize: '0.74rem' }} onClick={onOpenBuilds}>
                            {tr('📁 Ir para Builds', '📁 Go to Builds')}
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Checklist das Metas Obrigatórias */}
                    {currentResult.constraintChecks.length > 0 && (
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {currentResult.constraintChecks.map((c) => (
                          <span
                            key={c.key}
                            className="font-mono"
                            style={{
                              fontSize: '0.71rem',
                              padding: '3px 9px',
                              borderRadius: 6,
                              fontWeight: 700,
                              background: c.met ? 'rgba(61,214,140,0.14)' : 'rgba(242,95,92,0.16)',
                              border: `1px solid ${c.met ? 'rgba(61,214,140,0.4)' : 'rgba(242,95,92,0.45)'}`,
                              color: c.met ? '#3dd68c' : '#fca5a5',
                            }}
                          >
                            {c.met ? '✅' : '⚠️'} {c.label}: {c.actual}{c.unit} / {c.target}{c.unit}
                            {!c.met ? ` (faltam ${(c.target - c.actual).toFixed(c.unit ? 1 : 0)}${c.unit})` : ''}
                          </span>
                        ))}
                      </div>
                    )}

                    {/* KPIs de Dano (todos na mesma régua do modo selecionado) */}
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 8 }}>
                      {currentResult.timelineSim ? (
                        <>
                          <div className="tl-card" style={{ padding: '0.5rem 0.7rem', cursor: 'default', borderColor: 'rgba(61,214,140,0.45)' }}>
                            <div style={{ fontSize: '0.62rem', color: '#86efac' }}>⚡ DPS TIMELINE 60s</div>
                            <div className="font-mono" style={{ fontSize: '1.02rem', fontWeight: 700, color: '#3dd68c' }}>{fmt(currentResult.timelineSim.dps)}</div>
                          </div>
                          <div className="tl-card" style={{ padding: '0.5rem 0.7rem', cursor: 'default', borderColor: 'rgba(96,165,250,0.35)' }}>
                            <div style={{ fontSize: '0.62rem', color: '#93c5fd' }}>DANO TOTAL (60s)</div>
                            <div className="font-mono" style={{ fontSize: '0.98rem', fontWeight: 700, color: '#60a5fa' }}>{fmt(currentResult.timelineSim.totalDmg60s)}</div>
                          </div>
                          <div className="tl-card" style={{ padding: '0.5rem 0.7rem', cursor: 'default' }}>
                            <div style={{ fontSize: '0.62rem', color: 'var(--text-muted)' }}>RITMO (HITS/S · CASTS)</div>
                            <div className="font-mono" style={{ fontSize: '0.96rem', fontWeight: 700, color: '#e2e4ec' }}>
                              {currentResult.timelineSim.hitsPerSec.toFixed(1)}/s · {currentResult.timelineSim.totalCasts}
                            </div>
                          </div>
                          <div className="tl-card" style={{ padding: '0.5rem 0.7rem', cursor: 'default', borderColor: 'rgba(212,175,55,0.25)' }}>
                            <div style={{ fontSize: '0.62rem', color: 'var(--text-muted)' }}>ÍNDICE 1-SKILL (v2)</div>
                            <div className="font-mono" style={{ fontSize: '0.92rem', fontWeight: 700, color: '#f0cc55' }}>{fmt(currentResult.trueDps)}</div>
                          </div>
                        </>
                      ) : (
                        <>
                          <div className="tl-card" style={{ padding: '0.5rem 0.7rem', cursor: 'default', borderColor: 'rgba(212,175,55,0.35)' }}>
                            <div style={{ fontSize: '0.62rem', color: 'var(--text-muted)' }}>DPS ENGINE v2</div>
                            <div className="font-mono" style={{ fontSize: '1rem', fontWeight: 700, color: '#f0cc55' }}>{fmt(currentResult.trueDps)}</div>
                          </div>
                          <div className="tl-card" style={{ padding: '0.5rem 0.7rem', cursor: 'default' }}>
                            <div style={{ fontSize: '0.62rem', color: 'var(--text-muted)' }}>DANO / CAST</div>
                            <div className="font-mono" style={{ fontSize: '0.96rem', fontWeight: 700, color: '#e2e4ec' }}>{fmt(currentResult.avgDamage)}</div>
                          </div>
                          <div className="tl-card" style={{ padding: '0.5rem 0.7rem', cursor: 'default' }}>
                            <div style={{ fontSize: '0.62rem', color: 'var(--text-muted)' }}>DANO TOTAL (60s)</div>
                            <div className="font-mono" style={{ fontSize: '0.96rem', fontWeight: 700, color: '#60a5fa' }}>{fmt(currentResult.totalDmg60s)}</div>
                          </div>
                        </>
                      )}
                    </div>

                    {/* Resumo da Timeline 60s (Skills + Procs Ativos) */}
                    {currentResult.timelineSim && (
                      <div style={{ padding: '0.6rem 0.8rem', borderRadius: 8, background: 'rgba(96,165,250,0.06)', border: '1px solid rgba(96,165,250,0.25)', display: 'flex', flexDirection: 'column', gap: 6 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <span style={{ fontSize: '0.69rem', fontWeight: 700, color: '#93c5fd' }}>
                            ⚡ {currentResult.timelineSim.label}
                          </span>
                          <span className="font-mono" style={{ fontSize: '0.67rem', color: 'var(--text-muted)' }}>
                            {currentResult.timelineSim.totalHits} hits em 60s · Procs: {currentResult.timelineSim.procDamageSharePct.toFixed(1)}% do DPS
                          </span>
                        </div>
                        {currentResult.timelineSim.activeProcs.length > 0 && (
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                            {currentResult.timelineSim.activeProcs.map((p) => (
                              <span
                                key={p.id}
                                className="font-mono"
                                style={{
                                  fontSize: '0.66rem',
                                  padding: '2px 7px',
                                  borderRadius: 5,
                                  background: 'rgba(192,132,252,0.12)',
                                  border: '1px solid rgba(192,132,252,0.35)',
                                  color: '#e9d5ff',
                                }}
                              >
                                ✨ {p.name}: {p.procsIn60s}× (+{p.sharePct.toFixed(1)}%)
                              </span>
                            ))}
                          </div>
                        )}
                        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', fontSize: '0.66rem', color: 'var(--text-soft)' }}>
                          {currentResult.timelineSim.topSkills.slice(0, 4).map((sk) => (
                            <span key={sk.name}>
                              <strong>{sk.name}</strong> ({sk.casts}× · {sk.sharePct.toFixed(1)}%)
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* 5 Atributos (Cap 130) + Distribuição real dos pontos */}
                    <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap', alignItems: 'center' }}>
                      {([
                        ['FOR', 'STR', currentResult.attrs.STR, currentResult.allocatedAttrs.STR],
                        ['DES', 'DEX', currentResult.attrs.DEX, currentResult.allocatedAttrs.DEX],
                        ['SAB', 'WIS', currentResult.attrs.WIS, currentResult.allocatedAttrs.WIS],
                        ['PER', 'PER', currentResult.attrs.PER, currentResult.allocatedAttrs.PER],
                        ['CON', 'CON', currentResult.attrs.CON, currentResult.allocatedAttrs.CON],
                      ] as const).map(([label, _k, val, alloc]) => {
                        const ptsCost = alloc <= 20 ? alloc : 20 + (alloc - 20) * 2
                        return (
                          <span
                            key={label}
                            className="font-mono"
                            title={alloc > 0 ? `+${alloc} graus investidos (${ptsCost} pts gastos)` : 'Sem pontos distribuídos'}
                            style={{
                              fontSize: '0.73rem',
                              padding: '3px 9px',
                              borderRadius: 5,
                              background: val >= 130 ? 'rgba(212,175,55,0.16)' : 'rgba(255,255,255,0.04)',
                              border: `1px solid ${val >= 130 ? 'rgba(212,175,55,0.45)' : 'rgba(255,255,255,0.08)'}`,
                              color: val >= 130 ? '#f0cc55' : '#cbd5e1',
                              fontWeight: 700,
                            }}
                          >
                            {label} {val}
                            {alloc > 0 && (
                              <span style={{ color: alloc > 20 ? '#fb923c' : '#3dd68c', fontWeight: 600, marginLeft: 4, fontSize: '0.66rem' }}>
                                (+{alloc}{alloc > 20 ? `·${ptsCost}pt` : ''})
                              </span>
                            )}
                          </span>
                        )
                      })}
                      <span className="font-mono" style={{ fontSize: '0.67rem', color: 'var(--text-muted)' }}>
                        Pontos: {currentResult.pointsSpent}/{currentResult.pointsTotal}
                      </span>
                    </div>

                    {/* Status de Ativação dos Núcleos de Habilidade */}
                    {currentResult.coreStatuses.length > 0 && (
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {currentResult.coreStatuses.map((cs) => (
                          <span
                            key={`${cs.slot}_${cs.coreName}`}
                            style={{
                              fontSize: '0.69rem',
                              padding: '2px 8px',
                              borderRadius: 5,
                              fontWeight: 700,
                              background: cs.active ? 'rgba(96,165,250,0.12)' : 'rgba(242,95,92,0.16)',
                              border: `1px solid ${cs.active ? 'rgba(96,165,250,0.35)' : 'rgba(242,95,92,0.45)'}`,
                              color: cs.active ? '#93c5fd' : '#fca5a5',
                            }}
                          >
                            {cs.active ? '💎' : '⚠️'} {cs.coreName}: {cs.reason}
                          </span>
                        ))}
                      </div>
                    )}

                    {/* Bônus de Conjuntos Ativos */}
                    {currentResult.activeBonuses.length > 0 && (
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {currentResult.activeBonuses.map((b) => (
                          <span key={b} style={{ fontSize: '0.7rem', padding: '2px 8px', borderRadius: 5, background: 'rgba(61,214,140,0.12)', border: '1px solid rgba(61,214,140,0.3)', color: '#3dd68c', fontWeight: 600 }}>
                            ✨ {b}
                          </span>
                        ))}
                      </div>
                    )}

                    {/* 14 Peças Escolhidas (em destaque logo após KPIs e Atributos) */}
                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6, gap: 8, flexWrap: 'wrap' }}>
                        <span className="tl-eyebrow" style={{ color: '#f0cc55', margin: 0 }}>
                          ⚔️ 14 Peças Escolhidas ({currentResult.filledSlots}/14)
                        </span>
                        {poolMode === 'all' && activeChar && (() => {
                          const uids = Object.values(currentResult.equippedSlots)
                          const ownedCount = uids.filter((u) => Boolean(activeChar.ownedEquipment[u])).length
                          const missingCount = uids.length - ownedCount
                          return (
                            <div style={{ fontSize: '0.7rem', color: 'var(--text-soft)', display: 'flex', gap: 10, alignItems: 'center' }}>
                              <span style={{ color: '#3dd68c', fontWeight: 700 }}>✓ {ownedCount}/{uids.length} no Arsenal</span>
                              {missingCount > 0 && (
                                <span style={{ color: '#fbbf24', fontWeight: 700 }}>🛒 {missingCount} para farmar</span>
                              )}
                            </div>
                          )
                        })()}
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(195px, 1fr))', gap: 7 }}>
                        {GEAR_SLOT_DEFS.map((def) => {
                          const uid = currentResult.equippedSlots[def.key]
                          const item = uid ? EQUIPMENT_BY_UID.get(uid) ?? null : null
                          if (!item) return null
                          const isOwned = Boolean(activeChar?.ownedEquipment[uid])
                          return (
                            <WithEquipmentTooltip key={def.key} item={item} extraStats={currentResult.slotExtraStats[def.key]}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 7, padding: '0.35rem 0.5rem', borderRadius: 7, background: 'rgba(15,17,23,0.9)', border: `1px solid ${gradeBorderColor(item.grade)}66` }}>
                                <EquipmentIcon item={item} size={32} />
                                <div style={{ minWidth: 0, flex: 1 }}>
                                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 4 }}>
                                    <span style={{ color: 'var(--text-muted)', fontSize: '0.59rem', textTransform: 'uppercase' }}>{getSlotLabel(def.slot, isEn)}</span>
                                    {poolMode === 'all' && (
                                      <span style={{ fontSize: '0.57rem', fontWeight: 700, color: isOwned ? '#3dd68c' : '#fbbf24' }}>
                                        {isOwned ? tr('✓ Arsenal', '✓ Owned') : tr('🛒 Farmar', '🛒 Farm')}
                                      </span>
                                    )}
                                  </div>
                                  <div style={{ fontSize: '0.72rem', fontWeight: 600, color: '#e2e4ec', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                    {getItemDisplayName(item, isEn)}
                                  </div>
                                </div>
                              </div>
                            </WithEquipmentTooltip>
                          )
                        })}
                      </div>
                    </div>

                    {/* Grade completa de Status Ofensivos */}
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(auto-fit, minmax(165px, 1fr))',
                        gap: 8,
                        padding: '0.7rem 0.85rem',
                        borderRadius: 8,
                        background: 'rgba(15,17,23,0.75)',
                        border: '1px solid rgba(255,255,255,0.08)',
                      }}
                    >
                      <div>
                        <div style={{ fontSize: '0.61rem', color: 'var(--text-muted)', textTransform: 'uppercase' }}>{tr('Chance de Crítico', 'Critical Hit Chance')}</div>
                        <div className="font-mono" style={{ fontSize: '0.84rem', fontWeight: 700, color: '#f0cc55' }}>
                          {fmt(currentResult.stats.critHitChance + (currentResult.stats.bossCritChance || 0))} <span style={{ color: '#e2e4ec', fontWeight: 500 }}>({fmtPct(currentResult.critPct)})</span>
                        </div>
                      </div>
                      <div>
                        <div style={{ fontSize: '0.61rem', color: 'var(--text-muted)', textTransform: 'uppercase' }}>{tr('Ganho Dano Crítico', 'Critical Damage')}</div>
                        <div className="font-mono" style={{ fontSize: '0.84rem', fontWeight: 700, color: '#f59e0b' }}>
                          +{currentResult.stats.critDmgPct.toFixed(1)}%
                        </div>
                      </div>
                      <div>
                        <div style={{ fontSize: '0.61rem', color: 'var(--text-muted)', textTransform: 'uppercase' }}>{tr('Chance Ataque Pesado', 'Heavy Attack Chance')}</div>
                        <div className="font-mono" style={{ fontSize: '0.84rem', fontWeight: 700, color: '#c084fc' }}>
                          {fmt(currentResult.stats.heavyAttackChance + (currentResult.stats.bossHeavyChance || 0))} <span style={{ color: '#e2e4ec', fontWeight: 500 }}>({fmtPct(currentResult.heavyPct)})</span>
                        </div>
                      </div>
                      <div>
                        <div style={{ fontSize: '0.61rem', color: 'var(--text-muted)', textTransform: 'uppercase' }}>{tr('Ganho Dano Pesado', 'Heavy Attack Damage')}</div>
                        <div className="font-mono" style={{ fontSize: '0.84rem', fontWeight: 700, color: '#a78bfa' }}>
                          +{(100 + currentResult.stats.heavyAttackDmgComp).toFixed(1)}% <span style={{ fontSize: '0.65rem', color: 'var(--text-muted)', fontWeight: 400 }}>(100% + {currentResult.stats.heavyAttackDmgComp.toFixed(1)}%)</span>
                        </div>
                      </div>
                      <div>
                        <div style={{ fontSize: '0.61rem', color: 'var(--text-muted)', textTransform: 'uppercase' }}>{tr('Dano da Arma', 'Weapon Damage')}</div>
                        <div className="font-mono" style={{ fontSize: '0.84rem', fontWeight: 700, color: '#e2e4ec' }}>
                          {Math.round(currentResult.stats.minWeaponDmg)} – {Math.round(currentResult.stats.maxWeaponDmg)}
                        </div>
                      </div>
                      <div>
                        <div style={{ fontSize: '0.61rem', color: 'var(--text-muted)', textTransform: 'uppercase' }}>{tr('Bônus de Dano', 'Bonus Damage')}</div>
                        <div className="font-mono" style={{ fontSize: '0.84rem', fontWeight: 700, color: '#fb923c' }}>
                          +{fmt(currentResult.stats.bonusDmg)}
                        </div>
                      </div>
                      <div>
                        <div style={{ fontSize: '0.61rem', color: 'var(--text-muted)', textTransform: 'uppercase' }}>{tr('Vel. de Ataque', 'Attack Speed')}</div>
                        <div className="font-mono" style={{ fontSize: '0.84rem', fontWeight: 700, color: '#38bdf8' }}>
                          +{currentResult.stats.attackSpeedPct.toFixed(1)}%
                        </div>
                      </div>
                      <div>
                        <div style={{ fontSize: '0.61rem', color: 'var(--text-muted)', textTransform: 'uppercase' }}>{tr('Vel. de Recarga (CDR)', 'Cooldown Speed (CDR)')}</div>
                        <div className="font-mono" style={{ fontSize: '0.84rem', fontWeight: 700, color: '#34d399' }}>
                          +{currentResult.stats.cdrPct.toFixed(1)}%
                        </div>
                      </div>
                      <div>
                        <div style={{ fontSize: '0.61rem', color: 'var(--text-muted)', textTransform: 'uppercase' }}>{tr('Bloqueio / Off-Hand', 'Block / Off-Hand')}</div>
                        <div className="font-mono" style={{ fontSize: '0.84rem', fontWeight: 700, color: currentResult.blockOffhandPct > 0 ? '#3dd68c' : 'var(--text-muted)' }}>
                          +{currentResult.blockOffhandPct.toFixed(1)}%
                        </div>
                      </div>
                      <div>
                        <div style={{ fontSize: '0.61rem', color: 'var(--text-muted)', textTransform: 'uppercase' }}>{tr('Amplif. Skill / Espécie', 'Skill / Species Boost')}</div>
                        <div className="font-mono" style={{ fontSize: '0.84rem', fontWeight: 700, color: '#cbd5e1' }}>
                          +{fmt(currentResult.stats.skillDmgBoost)} / +{fmt(currentResult.stats.speciesDmgBoost)}
                        </div>
                      </div>
                    </div>

                    {/* Resumo Defensivo (aberto automaticamente em PvP; colapsável em PvE) */}
                    <div>
                      <button
                        type="button"
                        onClick={() => setShowDefenseResult((v) => !v)}
                        style={{
                          width: '100%',
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          fontSize: '0.7rem',
                          fontWeight: 700,
                          padding: '0.36rem 0.65rem',
                          borderRadius: 7,
                          cursor: 'pointer',
                          background: 'rgba(96,165,250,0.06)',
                          border: '1px solid rgba(96,165,250,0.2)',
                          color: '#93c5fd',
                        }}
                      >
                        <span>{tr('🛡️ Atributos Defensivos / PvP das Peças & Conjuntos', '🛡️ Defensive / PvP Stats from Gear & Sets')}</span>
                        <span>{showDefenseResult || activeDefenseCount > 0 ? '▾' : '▸'}</span>
                      </button>

                      {(showDefenseResult || activeDefenseCount > 0) && (
                        <div
                          style={{
                            display: 'grid',
                            gridTemplateColumns: 'repeat(auto-fit, minmax(155px, 1fr))',
                            gap: 6,
                            marginTop: 6,
                            padding: '0.55rem 0.75rem',
                            borderRadius: 8,
                            background: 'rgba(96,165,250,0.06)',
                            border: '1px solid rgba(96,165,250,0.2)',
                          }}
                        >
                          <div>
                            <div style={{ fontSize: '0.59rem', color: '#93c5fd', textTransform: 'uppercase' }}>🛡️ Esquiva (M / D / Mg)</div>
                            <div className="font-mono" style={{ fontSize: '0.76rem', fontWeight: 700, color: '#e2e4ec' }}>
                              {Math.round(currentResult.defense.meleeEvasion)} / {Math.round(currentResult.defense.rangedEvasion)} / {Math.round(currentResult.defense.magicEvasion)}
                            </div>
                          </div>
                          <div>
                            <div style={{ fontSize: '0.59rem', color: '#c4b5fd', textTransform: 'uppercase' }}>Resist. Crít. (M / D / Mg)</div>
                            <div className="font-mono" style={{ fontSize: '0.76rem', fontWeight: 700, color: '#e2e4ec' }}>
                              {Math.round(currentResult.defense.meleeEndurance)} / {Math.round(currentResult.defense.rangedEndurance)} / {Math.round(currentResult.defense.magicEndurance)}
                            </div>
                          </div>
                          <div>
                            <div style={{ fontSize: '0.59rem', color: '#6ee7b7', textTransform: 'uppercase' }}>Evasão Pesada</div>
                            <div className="font-mono" style={{ fontSize: '0.76rem', fontWeight: 700, color: '#6ee7b7' }}>
                              +{Math.round(currentResult.defense.heavyEvasion)}
                            </div>
                          </div>
                          <div>
                            <div style={{ fontSize: '0.59rem', color: '#5eead4', textTransform: 'uppercase' }}>Resist. Skill / Red. Dano</div>
                            <div className="font-mono" style={{ fontSize: '0.76rem', fontWeight: 700, color: '#e2e4ec' }}>
                              +{Math.round(currentResult.defense.skillDamageResist)} / +{Math.round(currentResult.defense.damageReduction)}
                            </div>
                          </div>
                          <div>
                            <div style={{ fontSize: '0.59rem', color: '#fca5a5', textTransform: 'uppercase' }}>Vida Máx. (Peças/Sets)</div>
                            <div className="font-mono" style={{ fontSize: '0.76rem', fontWeight: 700, color: '#fca5a5' }}>
                              +{fmt(currentResult.defense.maxHealth)}
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

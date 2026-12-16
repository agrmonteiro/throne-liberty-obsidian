import React, { useEffect, useMemo, useState } from 'react'
import { useCharacters } from '../store/useCharacters'
import { useBuilds } from '../store/useBuilds'
import { useOverlay } from '../hooks/useOverlay'
import {
  extractOverlayPullFingerprint,
  extractPullFingerprintsFromEncounters,
  isPullCompatibleWithWeapons,
  pickSkillProfile,
  calcBuildDpsV3,
  simulateTimeline60s,
  type OverlayPullFingerprint,
  type SimulationMode,
} from '../engine/rotationProfile'
import type { CustomSavedRotation } from '../engine/rotationArchitect'
import { ARCHITECT_SKILL_BY_ID } from '../engine/rotationArchitect'
import { generateCompleteBuildPlan } from '../engine/completeBuildAdvisor'
import { CONSUMABLE_PRESETS_V3 } from '../engine/v3/passivesAndConsumables'
import { MASTERY_WEAPONS_MAP } from '../engine/masteryCatalog'
import { MasteryRecommendationWheel } from '../components/MasteryRecommendationWheel'
import {
  EQUIPMENT_BY_UID,
  EQUIPMENT_CATALOG,
  GEAR_SLOT_DEFS,
  WEAPON_CATEGORY_LABELS_PT,
  getWeaponCategoryLabel,
  getItemDisplayName,
  getSlotLabel,
  gradeBorderColor,
  type GearSlotKey,
} from '../engine/equipmentCatalog'
import { useLangText } from '../i18n/useT'
import { EquipmentIcon } from '../components/EquipmentPicker'
import { WithEquipmentTooltip } from '../components/EquipmentTooltip'
import { HelpTip } from '../components/HelpTip'
import { SkillCoreIcon, SkillCorePicker } from '../components/SkillCoreAndVars'
import { SKILL_CORE_BY_ID } from '../engine/skillCoresCatalog'
import {
  BIS_PRESETS,
  DEFAULT_BASE_ATTRS,
  DEFAULT_BIS_WEIGHTS,
  ZERO_DEFENSE_WEIGHTS,
  evaluateEquipmentBuild,
  optimizeTopBisFromArsenal,
  type ArsenalOptimizeResult,
  type BisConstraints,
  type BisPriorityWeights,
} from '../engine/arsenalOptimizer'
import { fmt, fmtPct } from '../engine/fmt'
import { calcResult } from '../engine/calculator'
import { hasCustomBaseLayer } from '../engine/characterLayers'
import type { Build, BuildSkillCores } from '../engine/types'

export interface BisOpenIntent {
  profileName?: string
  mainWeapon?: string
  offWeapon?: string
  skillCores?: BuildSkillCores
  nonce: number
}

interface BisOptimizerProps {
  onOpenCharacter?: () => void
  onOpenBuilds?: () => void
  initialIntent?: BisOpenIntent | null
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

export function BisOptimizer({ onOpenCharacter, onOpenBuilds, initialIntent }: BisOptimizerProps): React.ReactElement {
  const { isEn, tr } = useLangText()
  const { characters, activeCharacterId, loadFromDisk, setActiveCharacter } = useCharacters()
  const { builds, saveBuild, setActive } = useBuilds()
  const { state: overlayState } = useOverlay()
  const [savedPulls, setSavedPulls] = useState<OverlayPullFingerprint[]>([])
  const [selectedPullId, setSelectedPullId] = useState<string>('')
  const [customRotations, setCustomRotations] = useState<CustomSavedRotation[]>([])
  const [selectedCustomRotId, setSelectedCustomRotId] = useState<string>('')
  const [simulationMode, setSimulationMode] = useState<SimulationMode>('timeline60s')

  useEffect(() => {
    void (async () => {
      try {
        const raw = await window.dataAPI?.read?.('overlay-encounters.json')
        const fps = extractPullFingerprintsFromEncounters(raw)
        setSavedPulls(fps)
        if (fps.length > 0) {
          setSelectedPullId((cur) => cur || fps[0].id)
          const compat = isPullCompatibleWithWeapons(fps[0], BIS_PRESETS[0].weaponMainCategory, BIS_PRESETS[0].weaponOffCategory)
          if (compat.compatible) {
            setSimulationMode('overlayPull')
          }
        }
      } catch { /* ignora se sem arquivo */ }
      try {
        const rawRots = await window.dataAPI?.read?.('custom-rotations.json')
        if (Array.isArray(rawRots)) setCustomRotations(rawRots as CustomSavedRotation[])
      } catch { /* ignora se sem rotações customizadas */ }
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
  const [showAdvancedSetup, setShowAdvancedSetup] = useState(false)
  const [selectedGoalId, setSelectedGoalId] = useState<string>('dps_boss')
  const [isCalculating, setIsCalculating] = useState(false)
  const [consumablePresetId, setConsumablePresetId] = useState<string>('boss_heavy_crit')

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
  const [showRotationDetails, setShowRotationDetails] = useState<boolean>(false)
  const [buildSectionTab, setBuildSectionTab] = useState<'gear' | 'skills' | 'masteries' | 'runes' | 'artifacts'>('gear')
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
  const [editedResult, setEditedResult] = useState<ArsenalOptimizeResult | null>(null)
  const [editingSlot, setEditingSlot] = useState<GearSlotKey | null>(null)
  const [slotSearchQuery, setSlotSearchQuery] = useState<string>('')
  const [statusMsg, setStatusMsg] = useState<string | null>(null)

  function flash(msg: string) {
    setStatusMsg(msg)
    setTimeout(() => setStatusMsg((cur) => (cur === msg ? null : cur)), 5000)
  }

  const activeSkillProfile = useMemo(
    () => pickSkillProfile(mainWeapon, offWeapon),
    [mainWeapon, offWeapon],
  )
  const pullCompat = useMemo(
    () => isPullCompatibleWithWeapons(overlayPull, mainWeapon, offWeapon),
    [overlayPull, mainWeapon, offWeapon],
  )

  function syncSimulationForWeapons(nextMain: string, nextOff: string) {
    if (simulationMode !== 'overlayPull' || !overlayPull) return
    const check = isPullCompatibleWithWeapons(overlayPull, nextMain, nextOff)
    if (!check.compatible) {
      const nextProf = pickSkillProfile(nextMain, nextOff)
      setSimulationMode('timeline60s')
      const profLabel = isEn ? nextProf.labelEn : nextProf.label
      flash(
        isEn
          ? `Overlay pull is from another class — switched simulation to Timeline 60s (${profLabel}).`
          : `Pull do overlay é de outra classe — simulação alternada para Timeline 60s (${profLabel}).`,
      )
    }
  }

  useEffect(() => {
    if (!initialIntent?.nonce) return
    const nextMain = initialIntent.mainWeapon ?? ''
    const nextOff = initialIntent.offWeapon ?? ''
    const matchedPreset = nextMain && nextOff
      ? BIS_PRESETS.find(
          (p) =>
            (p.weaponMainCategory === nextMain && p.weaponOffCategory === nextOff) ||
            (p.weaponMainCategory === nextOff && p.weaponOffCategory === nextMain),
        )
      : undefined
    const hasCustomCores = Boolean(
      initialIntent.skillCores?.weapon ||
      initialIntent.skillCores?.armor ||
      initialIntent.skillCores?.accessory,
    )
    if (nextMain) {
      setPresetId(matchedPreset && !hasCustomCores ? matchedPreset.id : 'custom')
      setMainWeapon(nextMain)
      setOffWeapon(nextOff)
      if (nextMain === 'Bow' || nextMain === 'Crossbow') setAttackType('ranged')
      else if (nextMain === 'Staff' || nextMain === 'Wand' || nextMain === 'Orb') setAttackType('magic')
      else setAttackType('melee')
      if (hasCustomCores && initialIntent.skillCores) {
        setSkillCores({ ...initialIntent.skillCores })
      } else if (matchedPreset) {
        setSkillCores({ ...matchedPreset.skillCores })
      } else {
        setSkillCores({})
      }
      if (matchedPreset) {
        setShortFight60s(matchedPreset.shortFight60s)
      }
      syncSimulationForWeapons(nextMain, nextOff)
    }
    if (initialIntent.profileName) {
      flash(
        isEn
          ? `✅ Profile "${initialIntent.profileName}" applied and loaded in BiS Optimizer!`
          : `✅ Perfil "${initialIntent.profileName}" aplicado e carregado no Otimizador BiS!`,
      )
    }
  }, [initialIntent?.nonce])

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
    syncSimulationForWeapons(p.weaponMainCategory, p.weaponOffCategory)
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
    if (isCalculating) return
    if (poolMode === 'owned' && (!activeChar || totalOwned === 0)) {
      flash('Adicione ou sincronize peças no Meu Arsenal (👤 Personagem) ou altere a fonte para "Todos os Itens do Jogo".')
      return
    }
    setIsCalculating(true)
    const startedAt = performance.now()
    // Permite o browser pintar o spinner/banner "Calculando..." antes do cálculo pesado
    requestAnimationFrame(() => {
      setTimeout(() => {
        try {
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
              customRotation:
                simulationMode === 'timeline60s' && selectedCustomRotId
                  ? (() => {
                      const cr = customRotations.find((r) => r.id === selectedCustomRotId)
                      return cr
                        ? {
                            label: `Minha Rotação · ${cr.name}`,
                            skills: cr.skills,
                            activeSkillIds: cr.activeSkillIds,
                            passiveSkillIds: cr.passiveSkillIds,
                            selectedSpecIds: cr.selectedSpecIds,
                          }
                        : null
                    })()
                  : null,
            },
            3,
          )
          setResults(top)
          setSelectedRank(0)
          setEditedResult(null)
          setEditingSlot(null)
          const elapsed = ((performance.now() - startedAt) / 1000).toFixed(2)
          flash(tr(`✓ Top 3 BiS calculado em ${elapsed}s (Engine v3 APL)`, `✓ Top 3 BiS calculated in ${elapsed}s (Engine v3 APL)`))
        } finally {
          setIsCalculating(false)
        }
      }, 35)
    })
  }

  function handleSwapSlotItem(slotKey: GearSlotKey, newUid: number) {
    const baseRes = editedResult ?? results[selectedRank]
    if (!baseRes) return
    const nextSlots: Record<string, number> = { ...baseRes.equippedSlots, [slotKey]: newUid }
    const masteryPreset =
      activeChar?.masteryPresets?.find((p) => p.id === activeChar.activeMasteryPresetId) ??
      activeChar?.masteryPresets?.[0] ??
      null
    const artifactPreset =
      activeChar?.artifactPresets?.find((p) => p.id === activeChar.activeArtifactPresetId) ??
      activeChar?.artifactPresets?.[0] ??
      null
    const runePreset =
      activeChar?.runePresets?.find((p) => p.id === activeChar.activeRunePresetId) ??
      activeChar?.runePresets?.[0] ??
      null

    const evaluated = evaluateEquipmentBuild(nextSlots, {
      ownedEquipment: activeChar?.ownedEquipment ?? {},
      poolMode,
      attackType,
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
      masteryPreset,
      artifactPreset,
      runePreset,
    })

    const wMain = nextSlots.weaponMain ? EQUIPMENT_BY_UID.get(nextSlots.weaponMain)?.category : mainWeapon
    const wOff = nextSlots.weaponOff ? EQUIPMENT_BY_UID.get(nextSlots.weaponOff)?.category : offWeapon
    const customRot =
      simulationMode === 'timeline60s' && selectedCustomRotId
        ? customRotations.find((r) => r.id === selectedCustomRotId) ?? null
        : null
    const activePull = simulationMode === 'overlayPull' ? overlayPull : null

    const timelineSim =
      simulationMode === 'singleSkill'
        ? undefined
        : simulateTimeline60s(evaluated.stats, {
            weaponMainCategory: wMain || undefined,
            weaponOffCategory: wOff || undefined,
            skillCores: evaluated.skillCores,
            unifiedMasteryNodes: masteryPreset?.unifiedNodes,
            overlayPull: activePull,
            anchorRefTimelineDps: baseRes.timelineSim?.dps,
            anchorRefBonusDmg: baseRes.stats.bonusDmg,
            customSkills: customRot?.skills,
            customProfileLabel: customRot ? `Minha Rotação · ${customRot.name}` : undefined,
            dynamicBar: customRot?.activeSkillIds?.length
              ? {
                  activeSkillIds: customRot.activeSkillIds,
                  passiveSkillIds: customRot.passiveSkillIds,
                  selectedSpecIds: customRot.selectedSpecIds,
                  labelPt: `Minha Rotação · ${customRot.name}`,
                }
              : undefined,
          })

    setEditedResult({
      ...evaluated,
      baseBuildDps: activePull ? activePull.observedDps : baseRes.baseBuildDps,
      calibratedFromBase: Boolean(activePull || evaluated.calibratedFromBase),
      timelineSim,
    })
    setEditingSlot(null)
    setSlotSearchQuery('')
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

  const currentResult = editedResult ?? results[selectedRank] ?? null

  const editingSwapCandidates = useMemo(() => {
    if (!editingSlot || !currentResult) return []
    const def = GEAR_SLOT_DEFS.find((d) => d.key === editingSlot)
    if (!def) return []
    const currentUid = currentResult.equippedSlots[editingSlot]
    const q = slotSearchQuery.trim().toLowerCase()
    const rawList = EQUIPMENT_CATALOG.filter((cand) => {
      if (cand.slot !== def.slot) return false
      if (poolMode === 'owned' && !activeChar?.ownedEquipment[cand.uid]) return false
      if (def.key === 'weaponMain' && mainWeapon && !q && cand.category !== mainWeapon) return false
      if (def.key === 'weaponOff' && offWeapon && !q && cand.category !== offWeapon) return false
      if (!q) return true
      return (
        cand.namePt.toLowerCase().includes(q) ||
        cand.nameEn.toLowerCase().includes(q) ||
        (cand.category || '').toLowerCase().includes(q)
      )
    })
      .sort(
        (a, b) =>
          (a.uid === currentUid ? -1 : b.uid === currentUid ? 1 : 0) ||
          (b.grade === 'Heroico' ? 1 : 0) - (a.grade === 'Heroico' ? 1 : 0) ||
          (b.itemLevel ?? 0) - (a.itemLevel ?? 0) ||
          (b.stats?.bonusDmg ?? 0) - (a.stats?.bonusDmg ?? 0),
      )
      .slice(0, 30)

    const masteryPreset =
      activeChar?.masteryPresets?.find((p) => p.id === activeChar.activeMasteryPresetId) ??
      activeChar?.masteryPresets?.[0] ??
      null
    const artifactPreset =
      activeChar?.artifactPresets?.find((p) => p.id === activeChar.activeArtifactPresetId) ??
      activeChar?.artifactPresets?.[0] ??
      null
    const runePreset =
      activeChar?.runePresets?.find((p) => p.id === activeChar.activeRunePresetId) ??
      activeChar?.runePresets?.[0] ??
      null
    const customRot =
      simulationMode === 'timeline60s' && selectedCustomRotId
        ? customRotations.find((r) => r.id === selectedCustomRotId) ?? null
        : null
    const activePull = simulationMode === 'overlayPull' ? overlayPull : null
    const baseDps = currentResult.timelineSim?.dps ?? currentResult.dps

    const scored = rawList.map((cand) => {
      if (cand.uid === currentUid) {
        return { cand, isCurrent: true, deltaPct: 0 }
      }
      const nextSlots: Record<string, number> = { ...currentResult.equippedSlots, [editingSlot]: cand.uid }
      const evaluated = evaluateEquipmentBuild(nextSlots, {
        ownedEquipment: activeChar?.ownedEquipment ?? {},
        poolMode,
        attackType,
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
        masteryPreset,
        artifactPreset,
        runePreset,
      })
      const wMain = nextSlots.weaponMain ? EQUIPMENT_BY_UID.get(nextSlots.weaponMain)?.category : mainWeapon
      const wOff = nextSlots.weaponOff ? EQUIPMENT_BY_UID.get(nextSlots.weaponOff)?.category : offWeapon
      const candDps =
        simulationMode === 'singleSkill'
          ? evaluated.dps
          : simulateTimeline60s(evaluated.stats, {
              weaponMainCategory: wMain || undefined,
              weaponOffCategory: wOff || undefined,
              skillCores: evaluated.skillCores,
              unifiedMasteryNodes: masteryPreset?.unifiedNodes,
              overlayPull: activePull,
              anchorRefTimelineDps: currentResult.timelineSim?.dps,
              anchorRefBonusDmg: currentResult.stats.bonusDmg,
              customSkills: customRot?.skills,
              customProfileLabel: customRot ? `Minha Rotação · ${customRot.name}` : undefined,
              dynamicBar: customRot?.activeSkillIds?.length
                ? {
                    activeSkillIds: customRot.activeSkillIds,
                    passiveSkillIds: customRot.passiveSkillIds,
                    selectedSpecIds: customRot.selectedSpecIds,
                    labelPt: `Minha Rotação · ${customRot.name}`,
                  }
                : undefined,
            }).dps
      const deltaPct = baseDps > 0 ? ((candDps - baseDps) / baseDps) * 100 : 0
      return { cand, isCurrent: false, deltaPct }
    })

    return scored.sort((a, b) => b.deltaPct - a.deltaPct)
  }, [
    editingSlot,
    currentResult,
    slotSearchQuery,
    poolMode,
    activeChar,
    mainWeapon,
    offWeapon,
    attackType,
    shortFight60s,
    constraints,
    weights,
    skillCores,
    requireCoreActivation,
    baseAttrs,
    statPointsPool,
    extraCharStats,
    selectedBaseBuild,
    simulationMode,
    selectedCustomRotId,
    customRotations,
    overlayPull,
  ])

  const completePlansByRank = useMemo(() => {
    const masteryPreset =
      activeChar?.masteryPresets?.find((p) => p.id === activeChar.activeMasteryPresetId) ??
      activeChar?.masteryPresets?.[0] ??
      null
    const runePreset =
      activeChar?.runePresets?.find((p) => p.id === activeChar.activeRunePresetId) ??
      activeChar?.runePresets?.[0] ??
      null
    const artifactPreset =
      activeChar?.artifactPresets?.find((p) => p.id === activeChar.activeArtifactPresetId) ??
      activeChar?.artifactPresets?.[0] ??
      null

    return results.map((res) => {
      const wMain = res.equippedSlots.weaponMain
        ? EQUIPMENT_BY_UID.get(res.equippedSlots.weaponMain)?.category || mainWeapon
        : mainWeapon
      const wOff = res.equippedSlots.weaponOff
        ? EQUIPMENT_BY_UID.get(res.equippedSlots.weaponOff)?.category || offWeapon
        : offWeapon
      return generateCompleteBuildPlan({
        result: res,
        weights,
        attackType,
        weaponMain: wMain,
        weaponOff: wOff,
        masteryPreset,
        runePreset,
        artifactPreset,
        consumablePresetId,
      })
    })
  }, [results, weights, attackType, mainWeapon, offWeapon, activeChar, consumablePresetId])

  const completeBuildPlan = useMemo(() => {
    if (!currentResult) return null
    if (!editedResult && completePlansByRank[selectedRank]) {
      return completePlansByRank[selectedRank]
    }
    const wMain = currentResult.equippedSlots.weaponMain
      ? EQUIPMENT_BY_UID.get(currentResult.equippedSlots.weaponMain)?.category || mainWeapon
      : mainWeapon
    const wOff = currentResult.equippedSlots.weaponOff
      ? EQUIPMENT_BY_UID.get(currentResult.equippedSlots.weaponOff)?.category || offWeapon
      : offWeapon
    return generateCompleteBuildPlan({
      result: currentResult,
      weights,
      attackType,
      weaponMain: wMain,
      weaponOff: wOff,
      masteryPreset:
        activeChar?.masteryPresets?.find((p) => p.id === activeChar.activeMasteryPresetId) ??
        activeChar?.masteryPresets?.[0] ??
        null,
      runePreset:
        activeChar?.runePresets?.find((p) => p.id === activeChar.activeRunePresetId) ??
        activeChar?.runePresets?.[0] ??
        null,
      artifactPreset:
        activeChar?.artifactPresets?.find((p) => p.id === activeChar.activeArtifactPresetId) ??
        activeChar?.artifactPresets?.[0] ??
        null,
      consumablePresetId,
    })
  }, [currentResult, editedResult, completePlansByRank, selectedRank, weights, attackType, mainWeapon, offWeapon, activeChar, consumablePresetId])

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
            </div>
          </div>

          {/* Linha 2: Fluxo Guiado Rápido — Preset + Objetivo em 1 clique */}
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: 10, flexWrap: 'wrap', paddingTop: 8, borderTop: '1px solid rgba(255,255,255,0.06)' }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 3, flex: '1 1 260px', maxWidth: 380 }}>
              <span style={{ fontSize: '0.6rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.07em', color: '#f0cc55' }}>
                {tr('Passo 1 · Escolha um Preset (ou ajuste as armas abaixo)', 'Step 1 · Pick a Preset (or pick weapons below)')}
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

            {/* Passo 2 · Objetivo Real em 1 clique (PvE + PvP, sem precisar mexer em 14 sliders!) */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, flex: '1 1 420px' }}>
              <span style={{ fontSize: '0.6rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.07em', color: '#6ee7b7' }}>
                {tr('Passo 2 · Objetivo da Build (Engine v3 APL)', 'Step 2 · Build Goal (Engine v3 APL)')}
              </span>
              <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                {([
                  {
                    id: 'dps_boss',
                    label: tr('🎯 DPS Boss', '🎯 Boss DPS'),
                    tip: tr('Máximo DPS single-target PvE (Engine v3 puro)', 'Max single-target PvE DPS'),
                    apply: () => {
                      setSelectedGoalId('dps_boss')
                      setWeights({ ...DEFAULT_BIS_WEIGHTS, dps: 100, ...ZERO_DEFENSE_WEIGHTS })
                      setShowDefenseWeights(false)
                      setResults([])
                    },
                  },
                  {
                    id: 'farm_aoe',
                    label: tr('🌾 Farm em Área', '🌾 AoE Farm'),
                    tip: tr('CDR alto + Vel. Ataque + Bônus de Dano + Sabedoria (Mana) para limpar packs rápido', 'High CDR + Attack Speed + Bonus Dmg + Wisdom for fast AoE clears'),
                    apply: () => {
                      setSelectedGoalId('farm_aoe')
                      setWeights({ ...DEFAULT_BIS_WEIGHTS, dps: 85, cdr: 95, attackSpeed: 85, bonusDmg: 65, attrWIS: 70, ...ZERO_DEFENSE_WEIGHTS })
                      setShowDefenseWeights(false)
                      setResults([])
                    },
                  },
                  {
                    id: 'bonus_dmg',
                    label: tr('💥 Max Bônus Dano', '💥 Max Bonus Dmg'),
                    tip: tr('Builds multi-hit (Scout / Scorpion) priorizando Bônus de Dano + Vel. Ataque', 'Multi-hit builds focusing on Bonus Damage + Attack Speed'),
                    apply: () => {
                      setSelectedGoalId('bonus_dmg')
                      setWeights({ ...DEFAULT_BIS_WEIGHTS, dps: 85, bonusDmg: 100, attackSpeed: 95, ...ZERO_DEFENSE_WEIGHTS })
                      setShowDefenseWeights(false)
                      setResults([])
                    },
                  },
                  {
                    id: 'heal_pve',
                    label: tr('💚 Heal PvE', '💚 PvE Heal'),
                    tip: tr('Meta T4 QuestLog: 0 defesa — máximo CDR + Ataque Pesado (cura pesada!) + Sabedoria (Mana)', 'T4 QuestLog Meta: 0 defense — max CDR + Heavy Attack (heavy heals!) + Wisdom (Mana)'),
                    apply: () => {
                      setSelectedGoalId('heal_pve')
                      setWeights({ ...DEFAULT_BIS_WEIGHTS, dps: 20, cdr: 100, heavyChance: 95, heavyDmg: 45, attackSpeed: 65, attrWIS: 95, attrSTR: 45, ...ZERO_DEFENSE_WEIGHTS })
                      setShowDefenseWeights(false)
                      setResults([])
                    },
                  },
                  {
                    id: 'tank_pve',
                    label: tr('🛡️ Tank PvE', '🛡️ PvE Tank'),
                    tip: tr('Meta T4 QuestLog: Bloqueio (Aegis) + Redução de Dano + Tolerância + Vida Máx + CDR + FOR/CON', 'T4 QuestLog Meta: Block (Aegis) + Damage Reduction + Endurance + Max HP + CDR + STR/CON'),
                    apply: () => {
                      setSelectedGoalId('tank_pve')
                      setWeights({ ...DEFAULT_BIS_WEIGHTS, dps: 20, blockOffhand: 100, cdr: 80, attrSTR: 90, attrCON: 90, ...ZERO_DEFENSE_WEIGHTS, maxHealth: 100, damageReduction: 100, allEndurance: 85, skillDamageResist: 80, heavyEvasion: 65 })
                      setShowDefenseWeights(true)
                      setResults([])
                    },
                  },
                  {
                    id: 'dps_pvp',
                    label: tr('⚔️ DPS PvP', '⚔️ PvP DPS'),
                    tip: tr('Meta T4 QuestLog: Percepção/Acerto (5k+) + DPS + Tolerância + Resist. Skill + Esquiva Pesada', 'T4 QuestLog Meta: Perception/Hit (5k+) + DPS + Endurance + Skill Dmg Resist + Heavy Evasion'),
                    apply: () => {
                      setSelectedGoalId('dps_pvp')
                      setWeights({ ...DEFAULT_BIS_WEIGHTS, dps: 75, attrPER: 95, critChance: 65, critDmg: 65, heavyChance: 80, cdr: 55, ...ZERO_DEFENSE_WEIGHTS, allEndurance: 80, skillDamageResist: 75, heavyEvasion: 70, maxHealth: 50 })
                      setShowDefenseWeights(true)
                      setResults([])
                    },
                  },
                  {
                    id: 'heal_pvp',
                    label: tr('💚 Heal PvP', '💚 PvP Heal'),
                    tip: tr('Meta T4 QuestLog (5k Endu Seeker): Tolerância máxima + Esquiva Pesada + Resist. Skill + Vida (25k+) + CDR + Heavy', 'T4 QuestLog Meta (5k Endu Seeker): Max Endurance + Heavy Evasion + Skill Resist + HP (25k+) + CDR + Heavy'),
                    apply: () => {
                      setSelectedGoalId('heal_pvp')
                      setWeights({ ...DEFAULT_BIS_WEIGHTS, dps: 5, cdr: 100, heavyChance: 85, attrWIS: 80, attrSTR: 75, attrCON: 80, ...ZERO_DEFENSE_WEIGHTS, allEndurance: 100, heavyEvasion: 95, skillDamageResist: 95, damageReduction: 75, maxHealth: 95 })
                      setShowDefenseWeights(true)
                      setResults([])
                    },
                  },
                  {
                    id: 'tank_pvp',
                    label: tr('🛡️ Tank PvP', '🛡️ PvP Tank'),
                    tip: tr('Meta T4 QuestLog (Tank Wall): Tolerância + Redução de Dano + Resist. Skill + Bloqueio + Vida (sem Evasão híbrida)', 'T4 QuestLog Meta (Tank Wall): Endurance + Damage Reduction + Skill Resist + Block + HP (no hybrid evasion)'),
                    apply: () => {
                      setSelectedGoalId('tank_pvp')
                      setWeights({ ...DEFAULT_BIS_WEIGHTS, dps: 5, blockOffhand: 95, cdr: 65, attrSTR: 90, attrCON: 95, ...ZERO_DEFENSE_WEIGHTS, allEndurance: 100, damageReduction: 100, skillDamageResist: 100, heavyEvasion: 90, maxHealth: 100 })
                      setShowDefenseWeights(true)
                      setResults([])
                    },
                  },
                ] as const).map((goal) => {
                  const isActive = selectedGoalId === goal.id
                  const isPvpGoal = goal.id.endsWith('_pvp')
                  return (
                    <button
                      key={goal.id}
                      type="button"
                      title={goal.tip}
                      onClick={goal.apply}
                      style={{
                        padding: '0.28rem 0.62rem',
                        borderRadius: 7,
                        fontSize: '0.71rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                        background: isActive
                          ? (isPvpGoal ? 'rgba(96,165,250,0.2)' : 'rgba(61,214,140,0.18)')
                          : 'rgba(255,255,255,0.035)',
                        border: isActive
                          ? (isPvpGoal ? '1px solid rgba(96,165,250,0.75)' : '1px solid rgba(61,214,140,0.7)')
                          : '1px solid rgba(255,255,255,0.1)',
                        color: isActive ? (isPvpGoal ? '#93c5fd' : '#6ee7b7') : 'var(--text-soft)',
                      }}
                    >
                      {goal.label}
                    </button>
                  )
                })}
              </div>
            </div>

            {showAdvancedSetup && (
              <>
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
                    📌 Base (Ficha Real): {b.name} ({fmt(calcBuildDpsV3(b))} DPS)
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
                value={
                  simulationMode === 'overlayPull' && overlayPull
                    ? `pull:${overlayPull.id}`
                    : simulationMode === 'timeline60s' && selectedCustomRotId
                      ? `crot:${selectedCustomRotId}`
                      : simulationMode
                }
                onChange={(e) => {
                  const v = e.target.value
                  if (v.startsWith('pull:')) {
                    setSelectedPullId(v.slice(5))
                    setSelectedCustomRotId('')
                    setSimulationMode('overlayPull')
                  } else if (v.startsWith('crot:')) {
                    setSelectedCustomRotId(v.slice(5))
                    setSimulationMode('timeline60s')
                  } else {
                    setSelectedCustomRotId('')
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
                {customRotations.map((cr) => (
                  <option key={cr.id} value={`crot:${cr.id}`}>
                    🔄 {tr('Minha Rotação', 'My Rotation')}: {cr.name}
                  </option>
                ))}
                <option value="timeline60s">
                  ⚡ {tr('Timeline 60s Offline', 'Offline 60s Timeline')} · {isEn ? activeSkillProfile.labelEn : activeSkillProfile.label}
                </option>
                <option value="singleSkill">📐 {tr('Skill Única (Clássico)', 'Single Skill (Classic)')}</option>
              </select>
              {simulationMode === 'overlayPull' && overlayPull && !pullCompat.compatible && (
                <div
                  style={{
                    marginTop: 4,
                    padding: '0.32rem 0.5rem',
                    borderRadius: 6,
                    background: 'rgba(245,158,11,0.14)',
                    border: '1px solid rgba(245,158,11,0.45)',
                    fontSize: '0.68rem',
                    color: '#fcd34d',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                  }}
                >
                  <span>
                    ⚠️{' '}
                    {tr(
                      `Pull gravado parece ser de ${pullCompat.detectedWeapons.map((w) => getWeaponCategoryLabel(w, false)).join(' + ')} (classe diferente da build atual).`,
                      `Selected pull appears to be from ${pullCompat.detectedWeapons.map((w) => getWeaponCategoryLabel(w, true)).join(' + ')} (different class).`,
                    )}
                  </span>
                  <button
                    type="button"
                    className="tl-btn"
                    onClick={() => {
                      setSimulationMode('timeline60s')
                      setResults([])
                    }}
                    style={{ fontSize: '0.64rem', padding: '0.15rem 0.45rem', whiteSpace: 'nowrap' }}
                  >
                    {tr('Usar Timeline 60s', 'Use 60s Timeline')}
                  </button>
                </div>
              )}
            </div>
              </>
            )}
          </div>
        </div>

        {/* ── Fluxo Guiado Limpo: Armas & Núcleos em faixa compacta + Avançado sob demanda + Resultados ── */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
          {/* Faixa Compacta: Armas + 3 Núcleos lado a lado (sempre limpa e óbvia) */}
          <div className="tl-panel" style={{ padding: '0.75rem 0.95rem', display: 'grid', gridTemplateColumns: 'minmax(240px, 1fr) minmax(360px, 2fr)', gap: '0.9rem', alignItems: 'start' }}>
            {/* 1. Armas & Estilo */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div className="tl-eyebrow" style={{ color: '#f0cc55', margin: 0 }}>{tr('Armas & Tipo de Dano', 'Weapons & Damage Type')}</div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <div>
                  <div style={{ fontSize: '0.66rem', color: 'var(--text-muted)', marginBottom: 2 }}>{tr('Arma Principal', 'Main Weapon')}</div>
                  <select
                    className="tl-input"
                    value={mainWeapon}
                    onChange={(e) => {
                      const next = e.target.value
                      setPresetId('custom')
                      setMainWeapon(next)
                      if (next === 'Bow' || next === 'Crossbow') setAttackType('ranged')
                      else if (next === 'Staff' || next === 'Wand' || next === 'Orb') setAttackType('magic')
                      else if (next) setAttackType('melee')
                      syncSimulationForWeapons(next, offWeapon)
                    }}
                    style={{ width: '100%', fontSize: '0.74rem', padding: '0.26rem 0.45rem' }}
                  >
                    <option value="">{tr('Qualquer', 'Any')}</option>
                    {Object.keys(WEAPON_CATEGORY_LABELS_PT).map((k) => <option key={k} value={k}>{getWeaponCategoryLabel(k, isEn)}</option>)}
                  </select>
                </div>
                <div>
                  <div style={{ fontSize: '0.66rem', color: 'var(--text-muted)', marginBottom: 2 }}>{tr('Arma Secundária', 'Off-Hand Weapon')}</div>
                  <select
                    className="tl-input"
                    value={offWeapon}
                    onChange={(e) => {
                      const next = e.target.value
                      setPresetId('custom')
                      setOffWeapon(next)
                      syncSimulationForWeapons(mainWeapon, next)
                    }}
                    style={{ width: '100%', fontSize: '0.74rem', padding: '0.26rem 0.45rem' }}
                  >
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
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.72rem', color: '#e2e4ec', cursor: 'pointer' }}>
                  <input type="checkbox" checked={shortFight60s} onChange={(e) => { setPresetId('custom'); setShortFight60s(e.target.checked) }} />
                  {tr('Luta ≤ 1 min (Eclipse)', 'Fight ≤ 1 min')}
                </label>
              </div>
            </div>

            {/* 2. Núcleos de Habilidade (3 colunas lado a lado) */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <div className="tl-eyebrow" style={{ color: '#93c5fd', margin: 0 }}>{tr('Núcleos de Habilidade (filtrados pelas armas)', 'Skill Cores (filtered by weapons)')}</div>
                <label style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: '0.68rem', color: '#f0cc55', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={requireCoreActivation}
                    onChange={(e) => setRequireCoreActivation(e.target.checked)}
                  />
                  {tr('Exigir ativação no BiS', 'Require activation')}
                </label>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
                <SkillCorePicker
                  target="weapon"
                  label="💎 Núcleo de Arma"
                  valueId={skillCores.weapon}
                  allowedWeapons={[mainWeapon, offWeapon].filter(Boolean)}
                  onChange={(id) => { setPresetId('custom'); setSkillCores((prev) => ({ ...prev, weapon: id })) }}
                />
                <SkillCorePicker
                  target="armor"
                  label="💎 Núcleo de Armadura"
                  valueId={skillCores.armor}
                  allowedWeapons={[mainWeapon, offWeapon].filter(Boolean)}
                  onChange={(id) => { setPresetId('custom'); setSkillCores((prev) => ({ ...prev, armor: id })) }}
                />
                <SkillCorePicker
                  target="accessory"
                  label="💎 Núcleo de Acessório"
                  valueId={skillCores.accessory}
                  allowedWeapons={[mainWeapon, offWeapon].filter(Boolean)}
                  onChange={(id) => { setPresetId('custom'); setSkillCores((prev) => ({ ...prev, accessory: id })) }}
                />
              </div>
              {(() => {
                const wc = skillCores.weapon ? SKILL_CORE_BY_ID.get(skillCores.weapon) : null
                const reqLabel = wc?.weaponCategory ? (WEAPON_CATEGORY_LABELS_PT[wc.weaponCategory] ?? wc.weaponCategory) : null
                if (!wc || !reqLabel) return null
                return (
                  <div style={{ fontSize: '0.66rem', color: '#f0cc55', background: 'rgba(212,175,55,0.08)', padding: '0.26rem 0.5rem', borderRadius: 5 }}>
                    💡 <strong>{wc.namePt}</strong> exige <strong>{reqLabel} Heroica</strong> para ativar
                    {wc.id === 'Perk_dagger_aa_S1_001' ? ' (e Crit ≥ 3.000 para +35% Dano Crítico).' : '.'}
                  </div>
                )
              })()}
            </div>

            {/* Passo 3 · Barra de Ação (no final da configuração, logo acima do resultado!) */}
            <div
              style={{
                gridColumn: '1 / -1',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 10,
                flexWrap: 'wrap',
                paddingTop: 10,
                borderTop: '1px solid rgba(255,255,255,0.08)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="tl-btn-ghost"
                  onClick={() => setShowAdvancedSetup((v) => !v)}
                  style={{
                    fontSize: '0.73rem',
                    borderColor: showAdvancedSetup ? 'rgba(96,165,250,0.6)' : 'rgba(255,255,255,0.14)',
                    color: showAdvancedSetup ? '#93c5fd' : 'var(--text-soft)',
                  }}
                >
                  ⚙️ {showAdvancedSetup ? tr('Ocultar Ajustes Avançados ▲', 'Hide Advanced Settings ▲') : tr('Ajustes Avançados (Metas, Sliders, Pull Real) ▼', 'Advanced Settings (Thresholds, Sliders, Pull) ▼')}
                </button>
                <span style={{ fontSize: '0.67rem', color: 'var(--text-muted)' }}>
                  {poolMode === 'owned'
                    ? tr(`Calculando sobre seu Arsenal (${totalOwned} peças)`, `Using your Arsenal (${totalOwned} items)`)
                    : tr('Calculando sobre todos os itens do jogo (BiS Teórico)', 'Using all catalog items (Theoretical BiS)')}
                </span>
              </div>
              <button
                type="button"
                className="tl-btn"
                disabled={isCalculating}
                onClick={handleCalculate}
                style={{
                  background: isCalculating
                    ? 'rgba(240,204,85,0.28)'
                    : 'linear-gradient(135deg, #d4af37, #f0cc55)',
                  color: isCalculating ? '#fef08a' : '#11131a',
                  fontWeight: 800,
                  padding: '0.52rem 1.45rem',
                  fontSize: '0.86rem',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 8,
                  cursor: isCalculating ? 'wait' : 'pointer',
                  boxShadow: '0 4px 18px rgba(240,204,85,0.28)',
                }}
              >
                {isCalculating && (
                  <span
                    style={{
                      width: 13,
                      height: 13,
                      borderRadius: '50%',
                      border: '2px solid rgba(254,240,138,0.3)',
                      borderTopColor: '#fef08a',
                      display: 'inline-block',
                      animation: 'spin 0.7s linear infinite',
                    }}
                  />
                )}
                {isCalculating
                  ? tr('Calculando Melhor Build (Engine v3)...', 'Calculating Best Build (Engine v3)...')
                  : tr('🏆 Passo 3 · Calcular Melhor Build', '🏆 Step 3 · Calculate Best Build')}
              </button>
            </div>
          </div>

          {/* PAINEL AVANÇADO OPCIONAL (recolhido por padrão: Metas + 14 Sliders + Defesa PvP) */}
          {showAdvancedSetup && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '0.85rem', alignItems: 'start' }}>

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
          )}

          {/* DIREITA: Resultados Top 3 BiS */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
            {isCalculating && (
              <div
                className="tl-panel"
                style={{
                  padding: '1.1rem 1.25rem',
                  borderColor: 'rgba(240,204,85,0.5)',
                  background: 'rgba(240,204,85,0.08)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 12,
                }}
              >
                <span
                  style={{
                    width: 18,
                    height: 18,
                    borderRadius: '50%',
                    border: '2.5px solid rgba(240,204,85,0.25)',
                    borderTopColor: '#f0cc55',
                    display: 'inline-block',
                    flexShrink: 0,
                    animation: 'spin 0.7s linear infinite',
                  }}
                />
                <div style={{ fontSize: '0.8rem', color: '#fef08a', fontWeight: 700 }}>
                  {tr(
                    'Calculando combinações de 15 peças + Auto-Traits + Engine v3 APL + Monte Carlo...',
                    'Calculating 15-piece combinations + Auto-Traits + Engine v3 APL + Monte Carlo...',
                  )}
                </div>
              </div>
            )}
            {results.length === 0 ? (
              <div className="tl-panel" style={{ padding: '2.5rem 1.5rem', textAlign: 'center', display: 'flex', flexDirection: 'column', gap: 10, alignItems: 'center' }}>
                <div style={{ fontSize: '2rem' }}>🎯</div>
                <div style={{ fontSize: '0.95rem', fontWeight: 700, color: '#f0cc55' }}>
                  {tr('Defina suas metas e clique em "Calcular Top 3 BiS" acima', 'Set your goals and click "Calculate Top 3 BiS" above')}
                </div>
                <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', maxWidth: 480, lineHeight: 1.5 }}>
                  {tr('Preset ativo:', 'Active preset:')} <strong style={{ color: '#e2e4ec' }}>{activePresetName}</strong>. {tr('Ajuste os passos 1, 2 e 3 acima e calcule sobre', 'Adjust steps 1, 2, and 3 above and calculate across')}{' '}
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
                {/* Seletor Top 3 (ordenado pelo DPS Final exibido em PvE puro!) */}
                <div style={{ display: 'grid', gridTemplateColumns: `repeat(${results.length}, 1fr)`, gap: 8 }}>
                  {results
                    .map((r, idx) => ({
                      r,
                      idx,
                      rankFull: completePlansByRank[idx]?.projectedFullBuild,
                      gearDps: r.timelineSim ? r.timelineSim.dps : r.trueDps,
                    }))
                    .sort((a, b) => {
                      if (activeDefenseCount > 0) return a.idx - b.idx
                      if (a.r.allConstraintsMet !== b.r.allConstraintsMet) return a.r.allConstraintsMet ? -1 : 1
                      const da = a.rankFull ? a.rankFull.fullBuildDps : a.gearDps
                      const db = b.rankFull ? b.rankFull.fullBuildDps : b.gearDps
                      return db - da
                    })
                    .map(({ r, idx: i, rankFull, gearDps }, displayPos) => {
                    const isSel = selectedRank === i
                    const metCount = r.constraintChecks.filter((c) => c.met).length
                    const totalChecks = r.constraintChecks.length
                    const mainDps = rankFull ? rankFull.fullBuildDps : gearDps
                    return (
                      <button
                        key={i}
                        onClick={() => { setSelectedRank(i); setEditedResult(null); setEditingSlot(null) }}
                        className="tl-card"
                        style={{
                          textAlign: 'left',
                          padding: '0.65rem 0.85rem',
                          borderColor: isSel ? '#f0cc55' : 'rgba(255,255,255,0.08)',
                          background: isSel ? 'rgba(212,175,55,0.12)' : 'rgba(255,255,255,0.02)',
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                          <span style={{ fontWeight: 800, fontSize: '0.82rem', color: displayPos === 0 ? '#f0cc55' : '#e2e4ec' }}>
                            {displayPos === 0 ? '🏆 #1 BiS' : tr(`#${displayPos + 1} Alternativa`, `#${displayPos + 1} Alternative`)}
                          </span>
                          {totalChecks > 0 && (
                            <span style={{ fontSize: '0.65rem', padding: '1px 6px', borderRadius: 4, fontWeight: 700, background: r.allConstraintsMet ? 'rgba(61,214,140,0.16)' : 'rgba(245,158,11,0.16)', color: r.allConstraintsMet ? '#3dd68c' : '#fbbf24' }}>
                              {r.allConstraintsMet ? tr('✅ Todas metas', '✅ All goals') : `⚠️ ${metCount}/${totalChecks}`}
                            </span>
                          )}
                        </div>
                        <div className="font-mono" style={{ fontSize: '0.96rem', fontWeight: 800, color: '#3dd68c', display: 'flex', alignItems: 'baseline', gap: 6, flexWrap: 'wrap' }}>
                          <span>{fmt(mainDps)} DPS</span>
                          {r.baseBuildDps && r.baseBuildDps > 0 && (() => {
                            const deltaPct = ((mainDps - r.baseBuildDps) / r.baseBuildDps) * 100
                            const col = deltaPct >= 0.05 ? '#3dd68c' : deltaPct <= -0.05 ? '#f87171' : '#f0cc55'
                            return (
                              <span style={{ fontSize: '0.64rem', fontWeight: 700, color: col }}>
                                ({deltaPct >= 0 ? '+' : ''}{deltaPct.toFixed(1)}% {simulationMode === 'overlayPull' ? 'vs Pull' : tr('vs Ficha', 'vs Sheet')})
                              </span>
                            )
                          })()}
                        </div>
                        <div className="font-mono" style={{ fontSize: '0.64rem', color: 'var(--text-muted)', marginTop: 2 }}>
                          {rankFull
                            ? `Crit ${rankFull.projectedCrit} (+${rankFull.projectedCritDmgPct}%) · Heavy ${rankFull.projectedHeavy} · AS ${rankFull.projectedAttackSpeedPct}%`
                            : `Crit ${fmt(r.stats.critHitChance + (r.stats.bossCritChance || 0))} (${fmtPct(r.critPct)}) · Heavy ${fmt(r.stats.heavyAttackChance + (r.stats.bossHeavyChance || 0))} (${fmtPct(r.heavyPct)})`}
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
                          <span>{selectedRank === 0 ? tr('🏆 #1 Combinação BiS', '🏆 #1 BiS Setup') : tr(`#${selectedRank + 1} Alternativa BiS`, `#${selectedRank + 1} BiS Alternative`)} · {currentResult.filledSlots}/{GEAR_SLOT_DEFS.length} slots</span>
                          <HelpTip
                            help={tr(
                              'O DPS Index é uma base padronizada sem buffs de PT (sem Marca Mortal / Foco Elevado / Guardião / Estelarita) para medir ganhos % exatos entre peças — por isso é menor que um parse buffado de 800k–900k em Guild Boss.',
                              'DPS Index is a standardized unbuffed baseline (no Deadly Marker / High Focus / Blood Devotion / Guardian / Stellarite) built for exact % gear comparisons — it is intentionally not a raid-buffed 800k–900k Guild Boss parse.',
                            )}
                          />
                          {currentResult.baseBuildDps && currentResult.baseBuildDps > 0 && (() => {
                            const refVal = currentResult.timelineSim ? currentResult.timelineSim.dps : currentResult.trueDps
                            const deltaPct = ((refVal - currentResult.baseBuildDps) / currentResult.baseBuildDps) * 100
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
                                {deltaPct >= 0 ? '+' : ''}{deltaPct.toFixed(2)}% {simulationMode === 'overlayPull' ? 'vs Pull' : tr('vs Ficha Real', 'vs Live Sheet')} ({fmt(currentResult.baseBuildDps)} {simulationMode === 'overlayPull' ? 'DPS' : tr('Índice', 'Index')})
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

                    {/* KPIs de Dano — Sempre trabalhando com o DPS Final da Build Completa */}
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 8 }}>
                      {currentResult.timelineSim ? (() => {
                        const fb = completeBuildPlan?.projectedFullBuild
                        const finalDps = fb ? fb.fullBuildDps : currentResult.timelineSim.dps
                        const finalTotal60s = finalDps * 60
                        const p10 = fb ? fb.fullBuildP10 : currentResult.timelineSim.monteCarlo?.dpsP10
                        const p90 = fb ? fb.fullBuildP90 : currentResult.timelineSim.monteCarlo?.dpsP90
                        return (
                        <>
                          <div className="tl-card" style={{ padding: '0.55rem 0.75rem', cursor: 'default', borderColor: 'rgba(61,214,140,0.45)' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 4 }}>
                              <span style={{ fontSize: '0.62rem', color: '#86efac', fontWeight: 700 }}>⚡ {tr('DPS FINAL (60s)', 'FINAL DPS (60s)')}</span>
                              {currentResult.timelineSim.engineVersion === 'v3-apl' && (
                                <span style={{ fontSize: '0.55rem', padding: '1px 5px', borderRadius: 4, background: 'rgba(61,214,140,0.16)', color: '#6ee7b7', fontWeight: 700 }}>
                                  v3 APL
                                </span>
                              )}
                            </div>
                            <div className="font-mono" style={{ fontSize: '1.08rem', fontWeight: 800, color: '#3dd68c' }}>{fmt(finalDps)}</div>
                            {p10 != null && p90 != null && (
                              <div className="font-mono" style={{ fontSize: '0.59rem', color: 'var(--text-muted)', marginTop: 2 }} title={tr('Faixa Monte Carlo 60s (P10 azarado – P90 sortudo)', 'Monte Carlo 60s range (P10–P90)')}>
                                P10–P90: {fmt(p10)} – {fmt(p90)}
                              </div>
                            )}
                          </div>
                          <div className="tl-card" style={{ padding: '0.55rem 0.75rem', cursor: 'default', borderColor: 'rgba(96,165,250,0.35)' }}>
                            <div style={{ fontSize: '0.62rem', color: '#93c5fd', fontWeight: 700 }}>{tr('DANO TOTAL (60s)', 'TOTAL DAMAGE (60s)')}</div>
                            <div className="font-mono" style={{ fontSize: '1.02rem', fontWeight: 700, color: '#60a5fa' }}>{fmt(finalTotal60s)}</div>
                          </div>
                          <div className="tl-card" style={{ padding: '0.55rem 0.75rem', cursor: 'default' }}>
                            <div style={{ fontSize: '0.62rem', color: 'var(--text-muted)', fontWeight: 700 }}>RITMO (HITS/S · CASTS)</div>
                            <div className="font-mono" style={{ fontSize: '0.98rem', fontWeight: 700, color: '#e2e4ec' }}>
                              {currentResult.timelineSim.hitsPerSec.toFixed(1)}/s · {currentResult.timelineSim.totalCasts}
                            </div>
                          </div>
                        </>
                        )
                      })() : (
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
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <span className="font-mono" style={{ fontSize: '0.67rem', color: 'var(--text-muted)' }}>
                              {currentResult.timelineSim.totalHits} {tr('hits em 60s', 'hits in 60s')} · Procs: {currentResult.timelineSim.procDamageSharePct.toFixed(1)}% {tr('do DPS', 'of DPS')}
                            </span>
                            <button
                              type="button"
                              className="tl-btn"
                              onClick={() => setShowRotationDetails((v) => !v)}
                              style={{ fontSize: '0.64rem', padding: '0.14rem 0.48rem', whiteSpace: 'nowrap' }}
                            >
                              {showRotationDetails
                                ? tr('Ocultar rotação ▲', 'Hide rotation ▲')
                                : tr('Ver rotação completa ▼', 'View full rotation ▼')}
                            </button>
                          </div>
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
                        {!showRotationDetails ? (
                          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', fontSize: '0.66rem', color: 'var(--text-soft)' }}>
                            {currentResult.timelineSim.topSkills.slice(0, 4).map((sk) => (
                              <span key={sk.name}>
                                <strong>{sk.name}</strong> ({sk.casts}× · {sk.sharePct.toFixed(1)}%)
                              </span>
                            ))}
                          </div>
                        ) : (
                          <div style={{ marginTop: 4, overflowX: 'auto' }}>
                            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.68rem' }}>
                              <thead>
                                <tr style={{ borderBottom: '1px solid rgba(96,165,250,0.22)', color: 'var(--text-muted)', textAlign: 'left' }}>
                                  <th style={{ padding: '4px 6px' }}>{tr('Skill / Proc', 'Skill / Proc')}</th>
                                  <th style={{ padding: '4px 6px', textAlign: 'right' }}>{tr('Casts', 'Casts')}</th>
                                  <th style={{ padding: '4px 6px', textAlign: 'right' }}>{tr('Hits', 'Hits')}</th>
                                  <th style={{ padding: '4px 6px', textAlign: 'right' }}>{tr('Dano (60s)', 'Damage (60s)')}</th>
                                  <th style={{ padding: '4px 6px', textAlign: 'right', width: 92 }}>{tr('% DPS', '% DPS')}</th>
                                </tr>
                              </thead>
                              <tbody>
                                {currentResult.timelineSim.topSkills.map((sk) => (
                                  <tr key={sk.name} style={{ borderBottom: '1px solid rgba(255,255,255,0.04)' }}>
                                    <td style={{ padding: '4px 6px', color: 'var(--text-bright)', fontWeight: 600 }}>{sk.name}</td>
                                    <td className="font-mono" style={{ padding: '4px 6px', textAlign: 'right', color: 'var(--text-soft)' }}>{sk.casts}×</td>
                                    <td className="font-mono" style={{ padding: '4px 6px', textAlign: 'right', color: 'var(--text-soft)' }}>{sk.hits}</td>
                                    <td className="font-mono" style={{ padding: '4px 6px', textAlign: 'right', color: '#93c5fd' }}>{fmt(sk.damage)}</td>
                                    <td className="font-mono" style={{ padding: '4px 6px', textAlign: 'right', color: 'var(--text-bright)' }}>
                                      <div>{sk.sharePct.toFixed(1)}%</div>
                                      <div style={{ height: 3, borderRadius: 2, background: 'rgba(255,255,255,0.08)', overflow: 'hidden', marginTop: 2 }}>
                                        <div style={{ width: `${Math.min(100, sk.sharePct)}%`, height: '100%', background: '#60a5fa' }} />
                                      </div>
                                    </td>
                                  </tr>
                                ))}
                                {currentResult.timelineSim.activeProcs.map((p) => (
                                  <tr key={p.id} style={{ borderBottom: '1px solid rgba(255,255,255,0.04)', background: 'rgba(192,132,252,0.05)' }}>
                                    <td style={{ padding: '4px 6px', color: '#e9d5ff', fontWeight: 600 }}>✨ {p.name}</td>
                                    <td className="font-mono" style={{ padding: '4px 6px', textAlign: 'right', color: 'var(--text-muted)' }}>—</td>
                                    <td className="font-mono" style={{ padding: '4px 6px', textAlign: 'right', color: '#d8b4fe' }}>{p.procsIn60s}</td>
                                    <td className="font-mono" style={{ padding: '4px 6px', textAlign: 'right', color: '#d8b4fe' }}>{fmt(p.dpsContribution * (currentResult.timelineSim?.durationSec ?? 60))}</td>
                                    <td className="font-mono" style={{ padding: '4px 6px', textAlign: 'right', color: '#e9d5ff' }}>
                                      <div>{p.sharePct.toFixed(1)}%</div>
                                      <div style={{ height: 3, borderRadius: 2, background: 'rgba(255,255,255,0.08)', overflow: 'hidden', marginTop: 2 }}>
                                        <div style={{ width: `${Math.min(100, p.sharePct)}%`, height: '100%', background: '#c084fc' }} />
                                      </div>
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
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
                        {currentResult.coreStatuses.map((cs) => {
                          const cid = currentResult.skillCores[cs.slot as 'weapon' | 'armor' | 'accessory']
                          const cEntry = cid ? SKILL_CORE_BY_ID.get(cid) : undefined
                          return (
                            <span
                              key={`${cs.slot}_${cs.coreName}`}
                              style={{
                                fontSize: '0.69rem',
                                padding: '2px 8px 2px 4px',
                                borderRadius: 5,
                                fontWeight: 700,
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 5,
                                background: cs.active ? 'rgba(96,165,250,0.12)' : 'rgba(242,95,92,0.16)',
                                border: `1px solid ${cs.active ? 'rgba(96,165,250,0.35)' : 'rgba(242,95,92,0.45)'}`,
                                color: cs.active ? '#93c5fd' : '#fca5a5',
                              }}
                            >
                              {cs.active ? <SkillCoreIcon icon={cEntry?.icon} size={16} /> : '⚠️'} {cs.coreName}: {cs.reason}
                            </span>
                          )
                        })}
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

                    {/* Navegação das 5 Seções da Build Completa */}
                    {/* Gráfico de Barra Empilhada Horizontal: De onde vem o seu DPS Final */}
                    {completeBuildPlan?.projectedFullBuild && (
                      <div
                        style={{
                          padding: '0.6rem 0.85rem',
                          borderRadius: 8,
                          background: 'rgba(15,18,28,0.8)',
                          border: '1px solid rgba(255,255,255,0.09)',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 7,
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                          <span style={{ fontSize: '0.7rem', fontWeight: 800, color: '#e2e4ec', letterSpacing: '0.03em' }}>
                            📊 {tr('Composição do DPS Final (Origem do Dano)', 'Final DPS Breakdown (Damage Sources)')}
                          </span>
                          <select
                            className="tl-input"
                            value={consumablePresetId}
                            onChange={(e) => setConsumablePresetId(e.target.value)}
                            style={{ fontSize: '0.68rem', padding: '0.2rem 0.45rem', maxWidth: 255 }}
                            title={tr('Selecione a comida / consumível somada na build', 'Select food / consumable included in build')}
                          >
                            {CONSUMABLE_PRESETS_V3.map((c) => (
                              <option key={c.id} value={c.id}>{isEn ? c.nameEn : c.namePt}</option>
                            ))}
                          </select>
                        </div>

                        {/* Barra Empilhada Horizontal */}
                        <div
                          style={{
                            width: '100%',
                            height: 14,
                            borderRadius: 7,
                            overflow: 'hidden',
                            display: 'flex',
                            background: 'rgba(255,255,255,0.05)',
                            border: '1px solid rgba(255,255,255,0.08)',
                          }}
                        >
                          {completeBuildPlan.projectedFullBuild.layerBreakdown.map((seg) => (
                            <div
                              key={seg.id}
                              title={`${isEn ? seg.labelEn : seg.labelPt}: +${fmt(seg.dpsDelta)} DPS (${seg.sharePct.toFixed(1)}%)`}
                              style={{
                                width: `${Math.max(1.5, seg.sharePct)}%`,
                                background: seg.color,
                                height: '100%',
                                transition: 'width 0.25s ease',
                              }}
                            />
                          ))}
                        </div>

                        {/* Legenda compacta das fatias + detalhes auditáveis */}
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                          <div className="font-mono" style={{ display: 'flex', gap: 12, fontSize: '0.64rem', color: '#cbd5e1', flexWrap: 'wrap' }}>
                            {completeBuildPlan.projectedFullBuild.layerBreakdown.map((seg) => (
                              <span key={seg.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                                <span style={{ width: 8, height: 8, borderRadius: 2, background: seg.color, display: 'inline-block' }} />
                                <span style={{ color: 'var(--text-soft)' }}>{isEn ? seg.labelEn : seg.labelPt}:</span>
                                <strong style={{ color: seg.color }}>{seg.sharePct.toFixed(0)}%</strong>
                              </span>
                            ))}
                          </div>

                          {completeBuildPlan.projectedFullBuild.passiveGrants.length > 0 && (
                            <details style={{ fontSize: '0.64rem', color: 'var(--text-muted)' }}>
                              <summary style={{ cursor: 'pointer', color: '#93c5fd', fontWeight: 700 }}>
                                {tr(
                                  `Ver detalhes (${completeBuildPlan.projectedFullBuild.passiveGrants.length} passivas + comida)`,
                                  `View details (${completeBuildPlan.projectedFullBuild.passiveGrants.length} passives + food)`,
                                )}
                              </summary>
                              <div style={{ marginTop: 4, display: 'flex', flexDirection: 'column', gap: 2 }}>
                                {completeBuildPlan.projectedFullBuild.passiveGrants.map((g) => (
                                  <div key={g.skillId}>
                                    <strong style={{ color: '#e2e4ec' }}>{g.namePt}:</strong> {g.notePt}
                                  </div>
                                ))}
                                {completeBuildPlan.projectedFullBuild.consumableApplied.id !== 'none' && (
                                  <div>
                                    <strong style={{ color: '#fcd34d' }}>{completeBuildPlan.projectedFullBuild.consumableApplied.namePt}:</strong>{' '}
                                    {completeBuildPlan.projectedFullBuild.consumableApplied.summaryPt}
                                  </div>
                                )}
                              </div>
                            </details>
                          )}
                        </div>
                      </div>
                    )}

                    {completeBuildPlan && (
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', borderBottom: '1px solid rgba(255,255,255,0.08)', paddingBottom: 8 }}>
                        {([
                          { id: 'gear',      label: `⚔️ ${tr('Equipamentos', 'Gear')} (${currentResult.filledSlots})` },
                          { id: 'skills',    label: `🔄 ${tr('Skills & Rotação', 'Skills & Rotation')} (${completeBuildPlan.skillsBar.activeSkillIds.length}/12)` },
                          { id: 'masteries', label: `🌳 ${tr('Maestrias', 'Masteries')}` },
                          { id: 'runes',     label: `💎 ${tr('Runas & Sinergias', 'Runes & Synergies')}` },
                          { id: 'artifacts', label: `🏺 ${tr('Artefatos & Comidas', 'Artifacts & Food')}` },
                        ] as const).map((tb) => {
                          const isAct = buildSectionTab === tb.id
                          return (
                            <button
                              key={tb.id}
                              type="button"
                              onClick={() => setBuildSectionTab(tb.id)}
                              style={{
                                padding: '0.38rem 0.72rem',
                                borderRadius: 7,
                                fontSize: '0.73rem',
                                fontWeight: 700,
                                cursor: 'pointer',
                                background: isAct ? 'rgba(240,204,85,0.16)' : 'rgba(255,255,255,0.03)',
                                border: isAct ? '1px solid rgba(240,204,85,0.55)' : '1px solid rgba(255,255,255,0.08)',
                                color: isAct ? '#fef08a' : 'var(--text-muted)',
                              }}
                            >
                              {tb.label}
                            </button>
                          )
                        })}
                        <span style={{ marginLeft: 'auto', alignSelf: 'center', fontSize: '0.67rem', color: '#c4b5fd', fontWeight: 700 }}>
                          🎯 {tr('Foco:', 'Focus:')} {isEn ? completeBuildPlan.focusLabelEn : completeBuildPlan.focusLabelPt}
                        </span>
                      </div>
                    )}

                    {/* SEÇÃO 2: SKILLS & ROTAÇÃO */}
                    {buildSectionTab === 'skills' && completeBuildPlan && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                          <span className="tl-eyebrow" style={{ color: '#93c5fd', margin: 0 }}>
                            🔄 {tr('Barra Recomendada para esta Build', 'Recommended Bar for this Build')} ({completeBuildPlan.skillsBar.activeSkillIds.length}/12 {tr('ativas', 'active')} · {completeBuildPlan.skillsAnalysis.totalSpecPoints}/100 pts)
                          </span>
                          <span className="font-mono" style={{ fontSize: '0.68rem', color: '#6ee7b7' }}>
                            CDR {Math.round(currentResult.stats.cdrPct ?? 0)}% · {tr('Vel.', 'Spd')} {Math.round(currentResult.stats.attackSpeedPct ?? 0)}%
                          </span>
                        </div>
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(175px, 1fr))', gap: 6 }}>
                          {completeBuildPlan.skillsBar.activeSkillIds.map((sid) => {
                            const sk = ARCHITECT_SKILL_BY_ID.get(sid)
                            if (!sk) return null
                            return (
                              <div key={sid} style={{ padding: '0.45rem 0.6rem', borderRadius: 7, background: 'rgba(96,165,250,0.07)', border: '1px solid rgba(96,165,250,0.22)', fontSize: '0.73rem' }}>
                                <div style={{ fontWeight: 700, color: 'var(--text-bright)' }}>{isEn ? sk.nameEn : sk.namePt}</div>
                                <div style={{ fontSize: '0.62rem', color: 'var(--text-muted)', marginTop: 2 }}>{sk.role.toUpperCase()} · CD {sk.cooldownSec}s</div>
                              </div>
                            )
                          })}
                        </div>
                        <div style={{ padding: '0.55rem 0.75rem', borderRadius: 8, background: 'rgba(192,132,252,0.08)', border: '1px solid rgba(192,132,252,0.28)', fontSize: '0.73rem' }}>
                          <strong style={{ color: '#e9d5ff' }}>🚀 Opener: </strong>
                          <span style={{ color: 'var(--text-soft)' }}>
                            {completeBuildPlan.skillsAnalysis.openerSteps.map((st) => `${st.step}. ${isEn ? st.skill.nameEn : st.skill.namePt}`).join(' → ')}
                          </span>
                        </div>
                      </div>
                    )}

                    {/* SEÇÃO 3: MAESTRIAS — Roda Visual Interativa igual ao jogo */}
                    {buildSectionTab === 'masteries' && completeBuildPlan && (
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: 12 }}>
                        {completeBuildPlan.masteries.map((wm) => {
                          const officialWeapon = MASTERY_WEAPONS_MAP[wm.masteryKey]
                          if (!officialWeapon) return null
                          return (
                            <MasteryRecommendationWheel
                              key={wm.weaponCategory}
                              weapon={officialWeapon}
                              recommendedNodes={wm.nodes}
                              isEn={isEn}
                            />
                          )
                        })}
                      </div>
                    )}

                    {/* SEÇÃO 4: RUNAS & SINERGIAS */}
                    {buildSectionTab === 'runes' && completeBuildPlan && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          {Object.entries(completeBuildPlan.runeTotals).slice(0, 8).map(([k, v]) => (
                            <span key={k} className="font-mono" style={{ fontSize: '0.68rem', padding: '2px 8px', borderRadius: 5, background: 'rgba(192,132,252,0.12)', border: '1px solid rgba(192,132,252,0.32)', color: '#e9d5ff', fontWeight: 700 }}>
                              💎 {k}: +{v}
                            </span>
                          ))}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: '0.64rem', color: 'var(--text-muted)' }}>
                          <span>{tr('Ordem das 3 Runas da Sinergia:', 'Synergy Rune Order:')}</span>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                            <span style={{ width: 9, height: 9, borderRadius: '50%', background: '#ef4444', display: 'inline-block' }} /> {tr('Vermelha (Ataque)', 'Red (Attack)')}
                          </span>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                            <span style={{ width: 9, height: 9, borderRadius: '50%', background: '#38bdf8', display: 'inline-block' }} /> {tr('Azul (Defesa)', 'Blue (Defense)')}
                          </span>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                            <span style={{ width: 9, height: 9, borderRadius: '50%', background: '#facc15', display: 'inline-block' }} /> {tr('Amarela (Suporte)', 'Yellow (Support)')}
                          </span>
                        </div>
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: 7 }}>
                          {completeBuildPlan.runeSynergies.map((rs) => {
                            const colorMeta = (c: string) =>
                              c === 'Attack'
                                ? { hex: '#ef4444', label: tr('Vermelha (Ataque)', 'Red (Attack)') }
                                : c === 'Defense'
                                  ? { hex: '#38bdf8', label: tr('Azul (Defesa)', 'Blue (Defense)') }
                                  : { hex: '#facc15', label: tr('Amarela (Suporte)', 'Yellow (Support)') }
                            return (
                              <div key={rs.slotLabelPt} style={{ padding: '0.5rem 0.65rem', borderRadius: 7, background: 'rgba(255,255,255,0.025)', border: '1px solid rgba(255,255,255,0.08)', fontSize: '0.71rem' }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, fontWeight: 700, color: 'var(--text-bright)' }}>
                                  <span>{isEn ? rs.slotLabelEn : rs.slotLabelPt}</span>
                                  <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                    {rs.dpsGainPct > 0.01 && (
                                      <span className="font-mono" style={{ fontSize: '0.61rem', color: '#f0cc55', fontWeight: 700 }}>
                                        +{rs.dpsGainPct.toFixed(2)}% DPS
                                      </span>
                                    )}
                                    <span
                                      style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}
                                      title={rs.colors.map((c) => colorMeta(c).label).join(' → ')}
                                    >
                                      {rs.colors.map((c, ci) => {
                                        const m = colorMeta(c)
                                        return (
                                          <span
                                            key={ci}
                                            style={{
                                              width: 10,
                                              height: 10,
                                              borderRadius: '50%',
                                              background: m.hex,
                                              border: '1px solid rgba(255,255,255,0.35)',
                                              display: 'inline-block',
                                            }}
                                          />
                                        )
                                      })}
                                    </span>
                                  </span>
                                </div>
                                <div style={{ fontSize: '0.65rem', color: '#6ee7b7', marginTop: 3 }}>
                                  {rs.stats.map((st) => `${st.labelPt} +${st.value}${st.isPct ? '%' : ''}`).join(' · ')}
                                </div>
                              </div>
                            )
                          })}
                        </div>
                      </div>
                    )}

                    {/* SEÇÃO 5: ARTEFATOS, COMIDAS & PROJEÇÃO TOTAL */}
                    {buildSectionTab === 'artifacts' && completeBuildPlan && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                        {completeBuildPlan.focus === 'bonusDmg' && (
                          <div style={{ padding: '0.7rem 0.9rem', borderRadius: 8, background: 'rgba(52,211,153,0.09)', border: '1px solid rgba(52,211,153,0.38)', fontSize: '0.75rem' }}>
                            <div style={{ fontWeight: 800, color: '#6ee7b7', marginBottom: 4 }}>
                              🔥 {tr('Projeção Total de Bônus de Dano (Todas as Camadas):', 'Projected Total Bonus Damage (All Layers):')}{' '}
                              <span className="font-mono">{completeBuildPlan.projectedBonusDmg.totalFlat}</span>
                              {completeBuildPlan.projectedBonusDmg.fromBossRuneSynergies > 0 && (
                                <span className="font-mono" style={{ color: '#fef08a' }}> ({completeBuildPlan.projectedBonusDmg.totalVsBoss} {tr('vs Boss', 'vs Boss')})</span>
                              )}
                            </div>
                            <div className="font-mono" style={{ fontSize: '0.68rem', color: 'var(--text-soft)' }}>
                              {tr('Peças', 'Gear')}: +{completeBuildPlan.projectedBonusDmg.fromGear} · {tr('Heroicos', 'Heroics')}: +{completeBuildPlan.projectedBonusDmg.fromHeroics} · {tr('Runas', 'Runes')}: +{completeBuildPlan.projectedBonusDmg.fromRuneSynergies} (+{completeBuildPlan.projectedBonusDmg.fromBossRuneSynergies} Boss) · {tr('Ressonância', 'Resonance')}: +{completeBuildPlan.projectedBonusDmg.fromResonance} · {tr('Artefatos', 'Artifacts')}: +{completeBuildPlan.projectedBonusDmg.fromArtifacts} {tr('+ Maestrias/Comidas', '+ Masteries/Food')}
                            </div>
                          </div>
                        )}

                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                          <div style={{ padding: '0.7rem 0.85rem', borderRadius: 8, background: 'rgba(255,255,255,0.025)', border: '1px solid rgba(255,255,255,0.08)', fontSize: '0.74rem' }}>
                            <div style={{ fontWeight: 800, color: '#f0cc55', marginBottom: 6 }}>🏺 {tr('Sets de Artefatos Recomendados', 'Recommended Artifact Sets')}</div>
                            <div style={{ fontWeight: 700, color: 'var(--text-bright)' }}>{isEn ? completeBuildPlan.artifactAdvice.set4En : completeBuildPlan.artifactAdvice.set4Pt}</div>
                            <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)', marginBottom: 8 }}>{isEn ? completeBuildPlan.artifactAdvice.set4EffectEn : completeBuildPlan.artifactAdvice.set4EffectPt}</div>
                            <div style={{ fontWeight: 700, color: 'var(--text-bright)' }}>{isEn ? completeBuildPlan.artifactAdvice.set2En : completeBuildPlan.artifactAdvice.set2Pt}</div>
                            <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>{isEn ? completeBuildPlan.artifactAdvice.set2EffectEn : completeBuildPlan.artifactAdvice.set2EffectPt}</div>
                          </div>

                          <div style={{ padding: '0.7rem 0.85rem', borderRadius: 8, background: 'rgba(255,255,255,0.025)', border: '1px solid rgba(255,255,255,0.08)', fontSize: '0.74rem', display: 'flex', flexDirection: 'column', gap: 6 }}>
                            <div style={{ fontWeight: 800, color: '#93c5fd' }}>🍖 {tr('Comidas / Consumíveis Oficiais', 'Official Food / Consumables')}</div>
                            {completeBuildPlan.consumables.map((co) => (
                              <div key={co.namePt} style={{ fontSize: '0.7rem' }}>
                                <strong style={{ color: 'var(--text-bright)' }}>{isEn ? co.nameEn : co.namePt}</strong>
                                {co.descPt && <div style={{ fontSize: '0.63rem', color: 'var(--text-muted)' }}>{co.descPt}</div>}
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>
                    )}

                    {/* SEÇÃO 1: 15 Peças Escolhidas + Efeitos Heroicos + Ressonância */}
                    {buildSectionTab === 'gear' && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6, gap: 8, flexWrap: 'wrap' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <span className="tl-eyebrow" style={{ color: '#f0cc55', margin: 0 }}>
                            ⚔️ {tr(`${GEAR_SLOT_DEFS.length} Peças Escolhidas`, `${GEAR_SLOT_DEFS.length} Chosen Pieces`)} ({currentResult.filledSlots}/{GEAR_SLOT_DEFS.length})
                          </span>
                          <span style={{ fontSize: '0.64rem', color: 'var(--text-muted)' }}>
                            {tr('· Clique em qualquer peça para pesquisar e trocar', '· Click any piece to search & swap')}
                          </span>
                          {editedResult && (
                            <button
                              type="button"
                              className="tl-btn"
                              onClick={() => { setEditedResult(null); setEditingSlot(null) }}
                              style={{ fontSize: '0.64rem', padding: '0.14rem 0.5rem', borderColor: 'rgba(245,158,11,0.45)', color: '#fcd34d' }}
                            >
                              ↺ {tr('Restaurar BiS original', 'Restore original BiS')}
                            </button>
                          )}
                        </div>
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
                          const isEditing = editingSlot === def.key

                          return (
                            <div key={def.key} style={{ position: 'relative' }}>
                              <WithEquipmentTooltip item={item} extraStats={currentResult.slotExtraStats[def.key]}>
                                <div
                                  role="button"
                                  tabIndex={0}
                                  onClick={() => {
                                    if (isEditing) {
                                      setEditingSlot(null)
                                    } else {
                                      setEditingSlot(def.key)
                                      setSlotSearchQuery('')
                                    }
                                  }}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter' || e.key === ' ') {
                                      e.preventDefault()
                                      setEditingSlot(isEditing ? null : def.key)
                                      setSlotSearchQuery('')
                                    }
                                  }}
                                  style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: 7,
                                    padding: '0.35rem 0.5rem',
                                    borderRadius: 7,
                                    cursor: 'pointer',
                                    background: isEditing ? 'rgba(240,204,85,0.14)' : 'rgba(15,17,23,0.9)',
                                    border: `1px solid ${isEditing ? '#f0cc55' : `${gradeBorderColor(item.grade)}66`}`,
                                  }}
                                >
                                  <EquipmentIcon item={item} size={32} />
                                  <div style={{ minWidth: 0, flex: 1 }}>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 4 }}>
                                      <span style={{ color: 'var(--text-muted)', fontSize: '0.59rem', textTransform: 'uppercase' }}>{getSlotLabel(def.slot, isEn)}</span>
                                      <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                                        {poolMode === 'all' && (
                                          <span style={{ fontSize: '0.57rem', fontWeight: 700, color: isOwned ? '#3dd68c' : '#fbbf24' }}>
                                            {isOwned ? tr('✓ Arsenal', '✓ Owned') : tr('🛒 Farmar', '🛒 Farm')}
                                          </span>
                                        )}
                                        <span style={{ fontSize: '0.62rem', color: '#f0cc55', opacity: 0.85 }} title={tr('Trocar peça', 'Swap item')}>✎</span>
                                      </span>
                                    </div>
                                    <div style={{ fontSize: '0.72rem', fontWeight: 600, color: '#e2e4ec', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                      {getItemDisplayName(item, isEn)}
                                    </div>
                                  </div>
                                </div>
                              </WithEquipmentTooltip>

                              {/* Tooltip / Popover de Pesquisa para Troca de Item */}
                              {isEditing && (
                                <div
                                  onClick={(e) => e.stopPropagation()}
                                  style={{
                                    position: 'absolute',
                                    top: 'calc(100% + 5px)',
                                    left: 0,
                                    zIndex: 90,
                                    width: 360,
                                    maxHeight: 340,
                                    display: 'flex',
                                    flexDirection: 'column',
                                    background: '#131622',
                                    border: '1px solid rgba(240,204,85,0.65)',
                                    borderRadius: 9,
                                    boxShadow: '0 16px 40px rgba(0,0,0,0.75)',
                                    padding: 8,
                                    gap: 6,
                                  }}
                                >
                                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                    <input
                                      autoFocus
                                      className="tl-input"
                                      value={slotSearchQuery}
                                      onChange={(e) => setSlotSearchQuery(e.target.value)}
                                      onKeyDown={(e) => { if (e.key === 'Escape') setEditingSlot(null) }}
                                      placeholder={tr(`Buscar ${getSlotLabel(def.slot, false)} para trocar...`, `Search ${getSlotLabel(def.slot, true)} to swap...`)}
                                      style={{ flex: 1, fontSize: '0.74rem', padding: '0.3rem 0.5rem' }}
                                    />
                                    <button
                                      type="button"
                                      onClick={() => setEditingSlot(null)}
                                      style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: '0.85rem', padding: '0 4px' }}
                                    >
                                      ✕
                                    </button>
                                  </div>
                                  <div style={{ overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 4 }}>
                                    {editingSwapCandidates.length === 0 ? (
                                      <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', padding: '0.5rem', textAlign: 'center' }}>
                                        {tr('Nenhuma peça encontrada.', 'No items found.')}
                                      </div>
                                    ) : (
                                      editingSwapCandidates.map(({ cand, isCurrent, deltaPct }) => {
                                        const tags: string[] = []
                                        if (cand.stats?.bonusDmg) tags.push(`+${cand.stats.bonusDmg} BD`)
                                        if (cand.stats?.attackSpeedPct) tags.push(`+${cand.stats.attackSpeedPct}% AS`)
                                        if (cand.stats?.cdrPct) tags.push(`+${cand.stats.cdrPct}% CDR`)
                                        if (cand.stats?.critHitChance) tags.push(`+${cand.stats.critHitChance} Crit`)
                                        if (cand.stats?.heavyAttackChance) tags.push(`+${cand.stats.heavyAttackChance} Heavy`)
                                        const candOwned = Boolean(activeChar?.ownedEquipment[cand.uid])
                                        const deltaColor = isCurrent
                                          ? '#34d399'
                                          : deltaPct > 0.05
                                            ? '#34d399'
                                            : deltaPct >= -3
                                              ? '#fbbf24'
                                              : '#f87171'
                                        const deltaBg = isCurrent
                                          ? 'rgba(52,211,153,0.16)'
                                          : deltaPct > 0.05
                                            ? 'rgba(52,211,153,0.14)'
                                            : deltaPct >= -3
                                              ? 'rgba(251,191,36,0.12)'
                                              : 'rgba(248,113,113,0.12)'
                                        const deltaLabel = isCurrent
                                          ? tr('ATUAL', 'EQUIPPED')
                                          : `${deltaPct >= 0 ? '+' : ''}${deltaPct.toFixed(1)}%`
                                        return (
                                          <button
                                            key={cand.uid}
                                            type="button"
                                            onClick={() => handleSwapSlotItem(def.key, cand.uid)}
                                            style={{
                                              display: 'flex',
                                              alignItems: 'center',
                                              gap: 7,
                                              padding: '0.35rem 0.45rem',
                                              borderRadius: 6,
                                              textAlign: 'left',
                                              cursor: 'pointer',
                                              background: isCurrent ? 'rgba(52,211,153,0.16)' : 'rgba(255,255,255,0.03)',
                                              border: isCurrent ? '1px solid rgba(52,211,153,0.5)' : '1px solid rgba(255,255,255,0.07)',
                                            }}
                                          >
                                            <EquipmentIcon item={cand} size={26} />
                                            <div style={{ minWidth: 0, flex: 1 }}>
                                              <div style={{ fontSize: '0.72rem', fontWeight: 700, color: cand.grade === 'Heroico' ? '#f0cc55' : '#e2e4ec', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                                {getItemDisplayName(cand, isEn)}
                                              </div>
                                              <div className="font-mono" style={{ fontSize: '0.6rem', color: '#93c5fd', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                                {poolMode === 'all' && candOwned ? '✓ Arsenal · ' : ''}
                                                {tags.slice(0, 3).join(' · ') || cand.grade}
                                              </div>
                                            </div>
                                            <span
                                              className="font-mono"
                                              title={tr('Impacto estimado no DPS desta build ao trocar para esta peça', 'Estimated DPS impact for this build if swapped')}
                                              style={{
                                                fontSize: '0.66rem',
                                                fontWeight: 800,
                                                color: deltaColor,
                                                background: deltaBg,
                                                border: `1px solid ${deltaColor}44`,
                                                borderRadius: 5,
                                                padding: '0.14rem 0.42rem',
                                                whiteSpace: 'nowrap',
                                                flexShrink: 0,
                                              }}
                                            >
                                              {deltaLabel}
                                            </span>
                                          </button>
                                        )
                                      })
                                    )}
                                  </div>
                                </div>
                              )}
                            </div>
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

                    {/* Efeitos Heroicos & Ressonância Recomendados (dentro da aba Equipamentos) */}
                    {completeBuildPlan && (completeBuildPlan.heroicAdvice.length > 0 || completeBuildPlan.resonanceAdvice.length > 0) && (
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 10 }}>
                        {completeBuildPlan.heroicAdvice.length > 0 && (
                          <div style={{ padding: '0.6rem 0.75rem', borderRadius: 8, background: 'rgba(240,204,85,0.06)', border: '1px solid rgba(240,204,85,0.28)', fontSize: '0.71rem' }}>
                            <div style={{ fontWeight: 800, color: '#f0cc55', marginBottom: 4 }}>✨ {tr('Efeitos Heroicos Recomendados', 'Recommended Heroic Traits')}</div>
                            {completeBuildPlan.heroicAdvice.map((h) => (
                              <div key={h.slotKey} style={{ marginBottom: 4 }}>
                                <strong style={{ color: 'var(--text-bright)' }}>{isEn ? h.itemNameEn : h.itemNamePt}:</strong>{' '}
                                <span style={{ color: '#6ee7b7' }}>{(isEn ? h.recommendedEffectsEn : h.recommendedEffectsPt).join(' · ')}</span>
                              </div>
                            ))}
                          </div>
                        )}
                        <div style={{ padding: '0.6rem 0.75rem', borderRadius: 8, background: 'rgba(192,132,252,0.06)', border: '1px solid rgba(192,132,252,0.25)', fontSize: '0.71rem' }}>
                          <div style={{ fontWeight: 800, color: '#e9d5ff', marginBottom: 4 }}>🔮 {tr('Ressonância de Trait Recomendada', 'Recommended Trait Resonance')}</div>
                          {completeBuildPlan.resonanceAdvice.map((r) => (
                            <div key={r.groupPt} style={{ marginBottom: 3 }}>
                              <strong style={{ color: 'var(--text-bright)' }}>{isEn ? r.groupEn : r.groupPt}:</strong>{' '}
                              <span style={{ color: 'var(--text-soft)' }}>{isEn ? r.recommendedEn : r.recommendedPt}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                    </div>
                    )}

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

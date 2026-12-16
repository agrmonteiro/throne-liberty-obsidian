import React, { useEffect, useMemo, useState } from 'react'
import { useCharacters } from '../store/useCharacters'
import { useBuilds } from '../store/useBuilds'
import { useOverlay } from '../hooks/useOverlay'
import {
  EQUIPMENT_BY_UID,
  GEAR_SLOT_DEFS,
  SLOT_LABELS_PT,
  WEAPON_CATEGORY_LABELS_PT,
  getSlotLabel,
  getItemDisplayName,
  formatItemSummary,
  getItemTraitGroup,
  gradeBorderColor,
  type CatalogEquipmentItem,
  type EquipmentSlot,
} from '../engine/equipmentCatalog'
import { useLangText } from '../i18n/useT'
import { EquipmentIcon, EquipmentPicker } from '../components/EquipmentPicker'
import { WithEquipmentTooltip } from '../components/EquipmentTooltip'
import { SlotTraitsEditor, SlotVariableStatsEditor } from '../components/SkillCoreAndVars'
import { CharacterBaseLayerPanel } from '../components/CharacterBaseLayerPanel'
import { CharacterMasteryLayerPanel } from '../components/CharacterMasteryLayerPanel'
import { CharacterArtifactLayerPanel } from '../components/CharacterArtifactLayerPanel'
import { CharacterRuneLayerPanel } from '../components/CharacterRuneLayerPanel'
import { CharacterCombatProfilesPanel } from '../components/CharacterCombatProfilesPanel'
import { syncAccountFromLogin } from '../engine/accountSync'
import { hasCustomBaseLayer } from '../engine/characterLayers'
import { formatExtraSlotStat } from '../engine/skillCoresCatalog'
import { optimizeFromArsenal, type ArsenalOptimizeResult } from '../engine/arsenalOptimizer'
import { calcAverageDPS } from '../engine/calculator'
import { calcBuildDpsV3 } from '../engine/rotationProfile'
import { effectiveCritChancePct, effectiveHeavyChancePct } from '../engine/upgradeAnalysis'
import { fmt, fmtPct } from '../engine/fmt'
import type { Build } from '../engine/types'
import type { BisOpenIntent } from './BisOptimizer'

interface CharacterPageProps {
  onOpenBuilds?: () => void
  onOpenBisOptimizer?: (intent?: Omit<BisOpenIntent, 'nonce'>) => void
  onOpenComparator?: (mode: 'compare' | 'simulator', baseBuildId: string) => void
}

const HEROIC_SYM_TO_KEY: Record<string, string> = {
  kSTR: 'attrSTR',
  kDEX: 'attrDEX',
  kINT: 'attrWIS',
  kPER: 'attrPER',
  kCON: 'attrCON',
  kAttackSpeedModifier: 'attackSpeedPct',
  kSkillCooldownModifier: 'cdrPct',
  kSkillPowerAmplification: 'skillDmgBoost',
  kDamageReductionPenetration: 'bonusDmg',
  kCriticalDamageDealtModifier: 'critDmgPct',
  kDoubleDamageDealtModifier: 'heavyAttackDmgComp',
  kAllCriticalAttack: 'critHitChance',
  kMeleeCriticalAttack: 'critHitChance',
  kRangeCriticalAttack: 'critHitChance',
  kMagicCriticalAttack: 'critHitChance',
  kBossAllCriticalAttack: 'bossCritChance',
  kAllDoubleAttack: 'heavyAttackChance',
  kMeleeDoubleAttack: 'heavyAttackChance',
  kRangeDoubleAttack: 'heavyAttackChance',
  kMagicDoubleAttack: 'heavyAttackChance',
  kBossAllDoubleAttack: 'bossHeavyChance',
  kHpMax: 'maxHealth',
  kDamageReduction: 'damageReduction',
  kSkillPowerResistance: 'skillDamageResist',
  kAllEvasion: 'allEvasion',
  kMeleeEvasion: 'meleeEvasion',
  kRangeEvasion: 'rangedEvasion',
  kMagicEvasion: 'magicEvasion',
  kAllCriticalDefense: 'allEndurance',
  kMeleeCriticalDefense: 'meleeEndurance',
  kRangeCriticalDefense: 'rangedEndurance',
  kMagicCriticalDefense: 'magicEndurance',
  kAllDoubleDefense: 'heavyEvasion',
  kMeleeDoubleDefense: 'heavyEvasion',
  kRangeDoubleDefense: 'heavyEvasion',
  kMagicDoubleDefense: 'heavyEvasion',
}

const ARMOR_SLOTS = new Set<EquipmentSlot>(['head', 'chest', 'hands', 'legs', 'feet', 'cloak'])
const ACCESSORY_SLOTS = new Set<EquipmentSlot>(['necklace', 'bracelet', 'ring', 'earring', 'belt', 'brooch'])
const ADD_SLOTS: EquipmentSlot[] = ['weapon', 'head', 'cloak', 'chest', 'hands', 'legs', 'feet', 'necklace', 'bracelet', 'ring', 'earring', 'belt', 'brooch']

export function Character({ onOpenBuilds, onOpenBisOptimizer, onOpenComparator }: CharacterPageProps): React.ReactElement {
  const { isEn, tr } = useLangText()
  const {
    characters,
    activeCharacterId,
    loadFromDisk,
    createCharacter,
    setActiveCharacter,
    addOwnedItem,
    removeOwnedItem,
    updateOwnedItemMeta,
    updateBaseLayer,
    saveMasteryPreset,
    deleteMasteryPreset,
    setActiveMasteryPreset,
    saveArtifactPreset,
    deleteArtifactPreset,
    setActiveArtifactPreset,
    saveRunePreset,
    deleteRunePreset,
    setActiveRunePreset,
    saveCombatProfile,
    deleteCombatProfile,
    setActiveCombatProfile,
    importItemsFromBuilds,
  } = useCharacters()
  const { builds, saveBuild, setActive } = useBuilds()
  const { state: overlayState, act: overlayAct } = useOverlay()
  const overlayLive = overlayState.status === 'live' || overlayState.status === 'starting'

  const charList = useMemo(() => Object.values(characters), [characters])
  const activeChar = activeCharacterId ? characters[activeCharacterId] ?? charList[0] ?? null : charList[0] ?? null

  const [tab, setTab] = useState<'profiles' | 'base' | 'masteries' | 'artifacts' | 'runes' | 'arsenal' | 'builds'>('profiles')
  const [filterCat, setFilterCat] = useState<'all' | 'heroic' | 'weapon' | 'armor' | 'accessory'>('all')
  const [search, setSearch] = useState('')
  const [selectedUid, setSelectedUid] = useState<number | null>(null)
  const [addSlot, setAddSlot] = useState<EquipmentSlot>('weapon')
  const [showManualAdd, setShowManualAdd] = useState(false)
  const [showNewChar, setShowNewChar] = useState(false)
  const [newCharName, setNewCharName] = useState('')
  const [newCharServer, setNewCharServer] = useState('')
  const [statusMsg, setStatusMsg] = useState<string | null>(null)

  // Otimizador BiS do Arsenal
  const [showOptimizer, setShowOptimizer] = useState(false)
  const [optMainWeapon, setOptMainWeapon] = useState('Gauntlet')
  const [optOffWeapon, setOptOffWeapon] = useState('Dagger')
  const [optShort60s, setOptShort60s] = useState(true)
  const [optResult, setOptResult] = useState<ArsenalOptimizeResult | null>(null)

  useEffect(() => {
    void loadFromDisk(builds)
  }, [])

  const ownedList = useMemo(() => {
    if (!activeChar) return []
    const q = search.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    const rows = Object.values(activeChar.ownedEquipment)
      .map((meta) => ({ meta, item: EQUIPMENT_BY_UID.get(meta.uid) ?? null }))
      .filter((r): r is { meta: typeof r.meta; item: CatalogEquipmentItem } => Boolean(r.item))
      .filter(({ item }) => {
        if (filterCat === 'heroic' && item.grade !== 'Heroico') return false
        if (filterCat === 'weapon' && item.slot !== 'weapon') return false
        if (filterCat === 'armor' && !ARMOR_SLOTS.has(item.slot)) return false
        if (filterCat === 'accessory' && !ACCESSORY_SLOTS.has(item.slot)) return false
        if (q) {
          const hay = `${item.namePt} ${item.nameEn} ${item.setNamePt ?? ''} ${item.grade}`
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
          if (!hay.includes(q)) return false
        }
        return true
      })
      .sort((a, b) => {
        const gOrder: Record<string, number> = { Heroico: 4, 'Épico II': 3, Épico: 2, Raro: 1 }
        const gd = (gOrder[b.item.grade] ?? 0) - (gOrder[a.item.grade] ?? 0)
        if (gd !== 0) return gd
        return a.item.namePt.localeCompare(b.item.namePt, 'pt-BR')
      })
    return rows
  }, [activeChar, filterCat, search])

  const charBuilds = useMemo(() => {
    if (!activeChar) return []
    return Object.values(builds).filter((b) => !b.characterId || b.characterId === activeChar.id)
  }, [builds, activeChar])

  const selectedOwned = useMemo(() => {
    if (!activeChar || !selectedUid) return null
    const meta = activeChar.ownedEquipment[selectedUid]
    const item = EQUIPMENT_BY_UID.get(selectedUid)
    if (!meta || !item) return null
    return { meta, item }
  }, [activeChar, selectedUid])

  function flash(msg: string) {
    setStatusMsg(msg)
    setTimeout(() => setStatusMsg((cur) => (cur === msg ? null : cur)), 5000)
  }

  async function handleSyncOverlay() {
    const summary = await syncAccountFromLogin()
    if (!summary) {
      flash('Nenhum dado capturado pelo Overlay ainda. Ligue o Overlay antes de entrar no personagem ou clique em "Importar das Builds".')
      return
    }
    const prefix = summary.createdNew
      ? `✨ Novo personagem "${summary.characterName}" criado e sincronizado!`
      : `✅ Conta de "${summary.characterName}" sincronizada!`
    flash(
      `${prefix} Perfis: ${summary.combatProfilesCount} · Conjuntos Equip/Artefatos: ${summary.equipSetsCount} · Arsenal: ${summary.arsenalTotal} (${summary.enrichedItems} c/ Traits/Heroicos) · Maestrias: ${summary.masteryCount} · Runas: ${summary.runeCount}.`,
    )
  }

  async function handleImportFromBuilds() {
    if (!activeChar) return
    const added = await importItemsFromBuilds(activeChar.id, builds)
    flash(added > 0 ? `✅ ${added} peça(s) importada(s) das suas builds para o Arsenal de ${activeChar.name}!` : 'Todas as peças das suas builds já estão no Arsenal.')
  }

  function handleRunOptimizer() {
    if (!activeChar) return
    const result = optimizeFromArsenal({
      ownedEquipment: activeChar.ownedEquipment,
      attackType: 'melee',
      weaponMainCategory: optMainWeapon,
      weaponOffCategory: optOffWeapon,
      shortFight60s: optShort60s,
    })
    setOptResult(result)
    setShowOptimizer(true)
  }

  async function handleSaveOptimizedBuild() {
    if (!activeChar || !optResult) return
    const comboLabel = [
      optMainWeapon ? (WEAPON_CATEGORY_LABELS_PT[optMainWeapon] ?? optMainWeapon) : '',
      optOffWeapon ? (WEAPON_CATEGORY_LABELS_PT[optOffWeapon] ?? optOffWeapon) : '',
    ].filter(Boolean).join(' / ')
    const newBuild: Build = {
      id: `build_arsenal_${Date.now()}`,
      characterId: activeChar.id,
      name: `${activeChar.name} · BiS Meu Arsenal (${optShort60s ? '≤1 min' : 'Sustentado'})`,
      weaponCombo: comboLabel || 'Personalizado',
      notes: optResult.activeBonuses.join(' | '),
      importedAt: new Date().toISOString(),
      stats: optResult.stats,
      equippedSlots: optResult.equippedSlots,
      slotExtraStats: optResult.slotExtraStats,
      skillCores: optResult.skillCores,
      rawAttributes: {
        Strength:   { total: optResult.attrs.STR, display: String(optResult.attrs.STR) },
        Dexterity:  { total: optResult.attrs.DEX, display: String(optResult.attrs.DEX) },
        Wisdom:     { total: optResult.attrs.WIS, display: String(optResult.attrs.WIS) },
        Perception: { total: optResult.attrs.PER, display: String(optResult.attrs.PER) },
        Fortitude:  { total: optResult.attrs.CON, display: String(optResult.attrs.CON) },
      },
    }
    await saveBuild(newBuild)
    setActive(newBuild.id)
    flash(`✅ Build "${newBuild.name}" salva e ativada!`)
  }

  async function propagatePieceMetaToBuilds(uid: number) {
    if (!activeChar) return
    const meta = activeChar.ownedEquipment[uid]
    const item = EQUIPMENT_BY_UID.get(uid)
    if (!meta || !item) return
    let updatedCount = 0
    for (const b of charBuilds) {
      let touched = false
      const nextExtra = { ...(b.slotExtraStats ?? {}) }
      for (const [slotKey, eqUid] of Object.entries(b.equippedSlots ?? {})) {
        if (eqUid !== uid) continue
        touched = true
        if (meta.extraStats && meta.extraStats.length > 0) nextExtra[slotKey] = meta.extraStats
        else delete nextExtra[slotKey]
      }
      if (touched) {
        await saveBuild({ ...b, slotExtraStats: nextExtra, editedAt: new Date().toISOString() })
        updatedCount += 1
      }
    }
    flash(updatedCount > 0 ? `✅ Atributos variáveis de "${item.namePt}" aplicados em ${updatedCount} build(s)!` : 'Nenhuma build usa esta peça ainda.')
  }

  const totalOwned = activeChar ? Object.keys(activeChar.ownedEquipment).length : 0

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
      <div className="tl-hero" style={{ flexShrink: 0 }}>
        <h1>{tr('👤 Personagem & Meu Arsenal', '👤 Character & My Arsenal')}</h1>
        <p>{tr('Cadastre os rolls variáveis das suas peças uma única vez e otimize múltiplas builds sobre o que você realmente possui (Núcleos de Habilidade são definidos por build na tela Builds).', 'Sync your equipped gear, inventory, storage, traits, and Heroic rolls once — then optimize multiple BiS builds over what you actually own.')}</p>
      </div>

      <div style={{ flex: 1, overflowY: 'auto', padding: '0 1.75rem 2rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        {statusMsg && (
          <div className="tl-panel" style={{ padding: '0.55rem 0.9rem', fontSize: '0.8rem', borderColor: 'rgba(61,214,140,0.45)', color: '#3dd68c' }}>
            {statusMsg}
          </div>
        )}

        {/* ── Seletor de Personagem + Ações Principais ───────────────────── */}
        <div className="tl-panel" style={{ borderColor: 'var(--border-gold)', padding: '0.9rem 1.1rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              {charList.map((c) => {
                const isCur = activeChar?.id === c.id
                return (
                  <button
                    key={c.id}
                    className="tl-btn-ghost"
                    onClick={() => { setActiveCharacter(c.id); setSelectedUid(null); setOptResult(null) }}
                    style={{
                      borderColor: isCur ? '#f0cc55' : undefined,
                      background: isCur ? 'rgba(212,175,55,0.16)' : undefined,
                      color: isCur ? '#f0cc55' : undefined,
                      fontWeight: isCur ? 700 : 500,
                    }}
                  >
                    👤 {c.name} ({Object.keys(c.ownedEquipment).length} {tr('peças', 'items')})
                  </button>
                )
              })}
              <button className="tl-btn-ghost" onClick={() => setShowNewChar((v) => !v)} style={{ fontSize: '0.74rem' }}>
                {tr('+ Novo Personagem', '+ New Character')}
              </button>
            </div>

            {activeChar && (
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                {overlayLive ? (
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                      fontSize: '0.7rem',
                      padding: '0.28rem 0.6rem',
                      borderRadius: 999,
                      background: 'rgba(61,214,140,0.1)',
                      border: '1px solid rgba(61,214,140,0.35)',
                      color: '#3dd68c',
                      fontWeight: 700,
                    }}
                    title="Overlay Npcap escutando pacotes do jogo"
                  >
                    <span style={{ width: 6, height: 6, borderRadius: '50%', background: '#3dd68c' }} />
                    {tr('Overlay ativo', 'Overlay live')}
                  </span>
                ) : (
                  <button
                    className="tl-btn-ghost"
                    onClick={() => overlayAct(() => window.overlayAPI!.start())}
                    style={{ fontSize: '0.72rem', padding: '0.32rem 0.65rem', borderColor: 'rgba(245,158,11,0.4)', color: '#fbbf24' }}
                    title={tr('Ligue o Overlay antes de entrar no personagem para capturar o pacote de login', 'Start the Overlay before logging into your character to capture the login sync packet')}
                  >
                    {tr('▶ Ligar Overlay', '▶ Start Overlay')}
                  </button>
                )}
                <button
                  className="tl-btn"
                  onClick={() => void handleSyncOverlay()}
                  style={{
                    fontSize: '0.78rem',
                    padding: '0.4rem 0.9rem',
                    background: 'linear-gradient(135deg, #22c55e, #16a34a)',
                    color: '#07140c',
                    fontWeight: 800,
                    border: 'none',
                  }}
                >
                  {tr('🚀 Sincronizar Conta (Login)', '🚀 Sync Account (Login)')}
                </button>
                <button className="tl-btn-ghost" onClick={() => void handleImportFromBuilds()} style={{ fontSize: '0.74rem' }}>
                  {tr('📥 Importar das Builds', '📥 Import from Builds')}
                </button>
                <button
                  className="tl-btn-ghost"
                  onClick={() => {
                    if (onOpenBisOptimizer) onOpenBisOptimizer()
                    else handleRunOptimizer()
                  }}
                  disabled={totalOwned === 0}
                  style={{ fontSize: '0.76rem', borderColor: 'rgba(212,175,55,0.45)', color: '#f0cc55', fontWeight: 700 }}
                >
                  {tr('🎯 Otimizador BiS', '🎯 BiS Optimizer')}
                </button>
              </div>
            )}
          </div>

          {showNewChar && (
            <div style={{ display: 'flex', gap: 8, marginTop: 10, paddingTop: 10, borderTop: '1px solid var(--border)', flexWrap: 'wrap', alignItems: 'center' }}>
              <input
                className="tl-input"
                placeholder="Nome do personagem..."
                value={newCharName}
                onChange={(e) => setNewCharName(e.target.value)}
                style={{ width: 200 }}
              />
              <input
                className="tl-input"
                placeholder="Servidor (opcional)"
                value={newCharServer}
                onChange={(e) => setNewCharServer(e.target.value)}
                style={{ width: 160 }}
              />
              <button
                className="tl-btn"
                onClick={async () => {
                  if (!newCharName.trim()) return
                  await createCharacter(newCharName, newCharServer)
                  setNewCharName(''); setNewCharServer(''); setShowNewChar(false)
                }}
              >
                Criar
              </button>
            </div>
          )}
        </div>

        {/* ── Painel do Otimizador BiS do Meu Arsenal ────────────────────── */}
        {showOptimizer && optResult && activeChar && (
          <div className="tl-panel" style={{ borderColor: '#f0cc55', background: 'rgba(212,175,55,0.05)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 10 }}>
              <div>
                <div className="tl-eyebrow" style={{ color: '#f0cc55' }}>
                  🏆 Melhor Combinação com as Peças de {activeChar.name} ({optResult.filledSlots}/15 slots)
                </div>
                <div style={{ display: 'flex', gap: 8, marginTop: 6, flexWrap: 'wrap', alignItems: 'center', fontSize: '0.74rem' }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                    Arma 1:
                    <select className="tl-input" value={optMainWeapon} onChange={(e) => setOptMainWeapon(e.target.value)} style={{ fontSize: '0.73rem', padding: '0.18rem 0.4rem' }}>
                      <option value="">Qualquer</option>
                      {Object.entries(WEAPON_CATEGORY_LABELS_PT).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                    </select>
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                    Arma 2:
                    <select className="tl-input" value={optOffWeapon} onChange={(e) => setOptOffWeapon(e.target.value)} style={{ fontSize: '0.73rem', padding: '0.18rem 0.4rem' }}>
                      <option value="">Qualquer</option>
                      {Object.entries(WEAPON_CATEGORY_LABELS_PT).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                    </select>
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 4, cursor: 'pointer' }}>
                    <input type="checkbox" checked={optShort60s} onChange={(e) => setOptShort60s(e.target.checked)} />
                    Foco ≤ 1 min (Block → Off-Hand)
                  </label>
                  <button className="tl-btn-ghost" onClick={handleRunOptimizer} style={{ fontSize: '0.72rem', padding: '0.22rem 0.6rem' }}>
                    Recalcular
                  </button>
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button className="tl-btn" onClick={() => void handleSaveOptimizedBuild()} style={{ fontSize: '0.76rem' }}>
                  💾 Salvar como Build
                </button>
                <button className="tl-btn-ghost" onClick={() => setShowOptimizer(false)} style={{ fontSize: '0.74rem' }}>
                  Fechar ✕
                </button>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8, marginBottom: 10 }}>
              <div className="tl-card" style={{ padding: '0.5rem 0.7rem', cursor: 'default', borderColor: 'rgba(212,175,55,0.4)' }}>
                <div style={{ fontSize: '0.64rem', color: 'var(--text-muted)' }}>DPS REAL (ENGINE)</div>
                <div className="font-mono" style={{ fontSize: '1.02rem', fontWeight: 700, color: '#f0cc55' }}>{fmt(optResult.trueDps)}</div>
              </div>
              <div className="tl-card" style={{ padding: '0.5rem 0.7rem', cursor: 'default' }}>
                <div style={{ fontSize: '0.64rem', color: 'var(--text-muted)' }}>DPS C/ ECLIPSE OFF-HAND</div>
                <div className="font-mono" style={{ fontSize: '1.02rem', fontWeight: 700, color: '#3dd68c' }}>{fmt(optResult.eclipseAdjustedDps)}</div>
              </div>
              <div className="tl-card" style={{ padding: '0.5rem 0.7rem', cursor: 'default' }}>
                <div style={{ fontSize: '0.64rem', color: 'var(--text-muted)' }}>DANO / CAST</div>
                <div className="font-mono" style={{ fontSize: '0.98rem', fontWeight: 700, color: '#e2e4ec' }}>{fmt(optResult.avgDamage)}</div>
              </div>
              <div className="tl-card" style={{ padding: '0.5rem 0.7rem', cursor: 'default' }}>
                <div style={{ fontSize: '0.64rem', color: 'var(--text-muted)' }}>DANO TOTAL (60s)</div>
                <div className="font-mono" style={{ fontSize: '0.98rem', fontWeight: 700, color: '#60a5fa' }}>{fmt(optResult.totalDmg60s)}</div>
              </div>
            </div>

            {/* Grade completa de Status, Chances, Ganhos de Dano, Vel. Atk, CDR e Bloqueio/Off-Hand */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(165px, 1fr))',
                gap: 6,
                marginBottom: 10,
                padding: '0.65rem 0.75rem',
                borderRadius: 8,
                background: 'rgba(15,17,23,0.72)',
                border: '1px solid rgba(255,255,255,0.08)',
              }}
            >
              <div>
                <div style={{ fontSize: '0.61rem', color: 'var(--text-muted)', textTransform: 'uppercase' }}>Chance de Crítico</div>
                <div className="font-mono" style={{ fontSize: '0.82rem', fontWeight: 700, color: '#f0cc55' }}>
                  {fmt(optResult.stats.critHitChance + (optResult.stats.bossCritChance || 0))} <span style={{ color: '#e2e4ec', fontWeight: 500 }}>({fmtPct(optResult.critPct)})</span>
                </div>
              </div>
              <div>
                <div style={{ fontSize: '0.61rem', color: 'var(--text-muted)', textTransform: 'uppercase' }}>Ganho Dano Crítico</div>
                <div className="font-mono" style={{ fontSize: '0.82rem', fontWeight: 700, color: '#f59e0b' }}>
                  +{optResult.stats.critDmgPct.toFixed(1)}%
                </div>
              </div>
              <div>
                <div style={{ fontSize: '0.61rem', color: 'var(--text-muted)', textTransform: 'uppercase' }}>Chance Ataque Pesado</div>
                <div className="font-mono" style={{ fontSize: '0.82rem', fontWeight: 700, color: '#c084fc' }}>
                  {fmt(optResult.stats.heavyAttackChance + (optResult.stats.bossHeavyChance || 0))} <span style={{ color: '#e2e4ec', fontWeight: 500 }}>({fmtPct(optResult.heavyPct)})</span>
                </div>
              </div>
              <div>
                <div style={{ fontSize: '0.61rem', color: 'var(--text-muted)', textTransform: 'uppercase' }}>Ganho Dano Pesado</div>
                <div className="font-mono" style={{ fontSize: '0.82rem', fontWeight: 700, color: '#a78bfa' }}>
                  +{(100 + optResult.stats.heavyAttackDmgComp).toFixed(1)}% <span style={{ fontSize: '0.66rem', color: 'var(--text-muted)', fontWeight: 400 }}>(100% + {optResult.stats.heavyAttackDmgComp.toFixed(1)}%)</span>
                </div>
              </div>
              <div>
                <div style={{ fontSize: '0.61rem', color: 'var(--text-muted)', textTransform: 'uppercase' }}>Dano da Arma</div>
                <div className="font-mono" style={{ fontSize: '0.82rem', fontWeight: 700, color: '#e2e4ec' }}>
                  {Math.round(optResult.stats.minWeaponDmg)} – {Math.round(optResult.stats.maxWeaponDmg)}
                </div>
              </div>
              <div>
                <div style={{ fontSize: '0.61rem', color: 'var(--text-muted)', textTransform: 'uppercase' }}>Bônus de Dano</div>
                <div className="font-mono" style={{ fontSize: '0.82rem', fontWeight: 700, color: '#fb923c' }}>
                  +{fmt(optResult.stats.bonusDmg)}
                </div>
              </div>
              <div>
                <div style={{ fontSize: '0.61rem', color: 'var(--text-muted)', textTransform: 'uppercase' }}>Vel. de Ataque</div>
                <div className="font-mono" style={{ fontSize: '0.82rem', fontWeight: 700, color: '#38bdf8' }}>
                  +{optResult.stats.attackSpeedPct.toFixed(1)}%
                </div>
              </div>
              <div>
                <div style={{ fontSize: '0.61rem', color: 'var(--text-muted)', textTransform: 'uppercase' }}>Vel. de Recarga (CDR)</div>
                <div className="font-mono" style={{ fontSize: '0.82rem', fontWeight: 700, color: '#34d399' }}>
                  +{optResult.stats.cdrPct.toFixed(1)}%
                </div>
              </div>
              <div>
                <div style={{ fontSize: '0.61rem', color: 'var(--text-muted)', textTransform: 'uppercase' }}>Bloqueio / Golpe Off-Hand</div>
                <div className="font-mono" style={{ fontSize: '0.82rem', fontWeight: 700, color: optResult.blockOffhandPct > 0 ? '#3dd68c' : 'var(--text-muted)' }}>
                  +{optResult.blockOffhandPct.toFixed(1)}%
                </div>
              </div>
              <div>
                <div style={{ fontSize: '0.61rem', color: 'var(--text-muted)', textTransform: 'uppercase' }}>Amplif. Skill / Espécie</div>
                <div className="font-mono" style={{ fontSize: '0.82rem', fontWeight: 700, color: '#cbd5e1' }}>
                  +{fmt(optResult.stats.skillDmgBoost)} / +{fmt(optResult.stats.speciesDmgBoost)}
                </div>
              </div>
            </div>

            {/* 5 Atributos (Cap 130) */}
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
              {([
                ['FOR', optResult.attrs.STR],
                ['DES', optResult.attrs.DEX],
                ['SAB', optResult.attrs.WIS],
                ['PER', optResult.attrs.PER],
                ['CON', optResult.attrs.CON],
              ] as const).map(([label, val]) => (
                <span
                  key={label}
                  className="font-mono"
                  style={{
                    fontSize: '0.72rem',
                    padding: '2px 8px',
                    borderRadius: 5,
                    background: val >= 130 ? 'rgba(212,175,55,0.16)' : 'rgba(255,255,255,0.04)',
                    border: `1px solid ${val >= 130 ? 'rgba(212,175,55,0.45)' : 'rgba(255,255,255,0.08)'}`,
                    color: val >= 130 ? '#f0cc55' : '#cbd5e1',
                    fontWeight: 600,
                  }}
                >
                  {label} {val}
                </span>
              ))}
            </div>

            {optResult.activeBonuses.length > 0 && (
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
                {optResult.activeBonuses.map((b) => (
                  <span key={b} style={{ fontSize: '0.7rem', padding: '2px 8px', borderRadius: 5, background: 'rgba(61,214,140,0.12)', border: '1px solid rgba(61,214,140,0.3)', color: '#3dd68c', fontWeight: 600 }}>
                    ✨ {b}
                  </span>
                ))}
              </div>
            )}

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {GEAR_SLOT_DEFS.map((def) => {
                const uid = optResult.equippedSlots[def.key]
                const item = uid ? EQUIPMENT_BY_UID.get(uid) ?? null : null
                if (!item) return null
                return (
                  <WithEquipmentTooltip key={def.key} item={item} extraStats={optResult.slotExtraStats[def.key]}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '0.3rem 0.5rem', borderRadius: 7, background: 'rgba(15,17,23,0.9)', border: `1px solid ${gradeBorderColor(item.grade)}66` }}>
                      <EquipmentIcon item={item} size={30} />
                      <div style={{ fontSize: '0.7rem' }}>
                        <div style={{ color: 'var(--text-muted)', fontSize: '0.6rem', textTransform: 'uppercase' }}>{def.label}</div>
                        <div style={{ fontWeight: 600, color: '#e2e4ec', maxWidth: 155, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.namePt}</div>
                      </div>
                    </div>
                  </WithEquipmentTooltip>
                )
              })}
            </div>
          </div>
        )}

        {/* ── Abas: Base do Personagem | Meu Arsenal | Builds do Personagem ── */}
        {activeChar && (
          <>
            {/* ── Abas agrupadas: Coleções | Camadas (0–3) ── */}
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                <span style={{ fontSize: '0.62rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--text-muted)', marginRight: 2 }}>
                  Coleções
                </span>
                <button
                  className="tl-btn-ghost"
                  onClick={() => setTab('profiles')}
                  style={{
                    borderColor: tab === 'profiles' ? '#c084fc' : (activeChar.combatProfiles?.length ?? 0) > 0 ? 'rgba(192,132,252,0.45)' : undefined,
                    color: tab === 'profiles' ? '#e9d5ff' : (activeChar.combatProfiles?.length ?? 0) > 0 ? '#d8b4fe' : undefined,
                    background: tab === 'profiles' ? 'rgba(192,132,252,0.16)' : undefined,
                    fontWeight: tab === 'profiles' ? 700 : 500,
                  }}
                >
                  ⚙️ Perfis de Combate ({activeChar.combatProfiles?.length ?? 0})
                </button>
                <button
                  className="tl-btn-ghost"
                  onClick={() => setTab('arsenal')}
                  style={{
                    borderColor: tab === 'arsenal' ? '#f0cc55' : undefined,
                    color: tab === 'arsenal' ? '#f0cc55' : undefined,
                    background: tab === 'arsenal' ? 'rgba(212,175,55,0.14)' : undefined,
                    fontWeight: tab === 'arsenal' ? 700 : 500,
                  }}
                >
                  {tr(`🎒 Meu Arsenal (${totalOwned})`, `🎒 My Arsenal (${totalOwned})`)}
                </button>
                <button
                  className="tl-btn-ghost"
                  onClick={() => setTab('builds')}
                  style={{
                    borderColor: tab === 'builds' ? '#f0cc55' : undefined,
                    color: tab === 'builds' ? '#f0cc55' : undefined,
                    background: tab === 'builds' ? 'rgba(212,175,55,0.14)' : undefined,
                    fontWeight: tab === 'builds' ? 700 : 500,
                  }}
                >
                  📂 Builds ({charBuilds.length})
                </button>
              </div>

              <div style={{ width: 1, height: 22, background: 'var(--border)', margin: '0 2px' }} />

              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                <span style={{ fontSize: '0.62rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--text-muted)', marginRight: 2 }}>
                  {tr('Camadas (0–3)', 'Layers (0–3)')}
                </span>
                <button
                  className="tl-btn-ghost"
                  onClick={() => setTab('base')}
                  style={{
                    borderColor: tab === 'base' ? '#3dd68c' : hasCustomBaseLayer(activeChar.baseLayer) ? 'rgba(61,214,140,0.4)' : undefined,
                    color: tab === 'base' ? '#3dd68c' : hasCustomBaseLayer(activeChar.baseLayer) ? '#86efac' : undefined,
                    background: tab === 'base' ? 'rgba(61,214,140,0.14)' : undefined,
                    fontWeight: tab === 'base' ? 700 : 500,
                  }}
                >
                  🧬 0·Base {hasCustomBaseLayer(activeChar.baseLayer) ? '✓' : ''}
                </button>
                <button
                  className="tl-btn-ghost"
                  onClick={() => setTab('masteries')}
                  style={{
                    borderColor: tab === 'masteries' ? '#60a5fa' : (activeChar.masteryPresets?.length ?? 0) > 0 ? 'rgba(96,165,250,0.45)' : undefined,
                    color: tab === 'masteries' ? '#93c5fd' : (activeChar.masteryPresets?.length ?? 0) > 0 ? '#93c5fd' : undefined,
                    background: tab === 'masteries' ? 'rgba(96,165,250,0.14)' : undefined,
                    fontWeight: tab === 'masteries' ? 700 : 500,
                  }}
                >
                  {tr('⚔️ 1·Maestrias', '⚔️ 1·Masteries')} {(activeChar.masteryPresets?.length ?? 0) > 0 ? `(${activeChar.masteryPresets!.length})` : ''}
                </button>
                <button
                  className="tl-btn-ghost"
                  onClick={() => setTab('artifacts')}
                  style={{
                    borderColor: tab === 'artifacts' ? '#c084fc' : (activeChar.artifactPresets?.length ?? 0) > 0 ? 'rgba(192,132,252,0.45)' : undefined,
                    color: tab === 'artifacts' ? '#d8b4fe' : (activeChar.artifactPresets?.length ?? 0) > 0 ? '#d8b4fe' : undefined,
                    background: tab === 'artifacts' ? 'rgba(192,132,252,0.14)' : undefined,
                    fontWeight: tab === 'artifacts' ? 700 : 500,
                  }}
                >
                  {tr('🔮 2·Artefatos', '🔮 2·Artifacts')} {(activeChar.artifactPresets?.length ?? 0) > 0 ? `(${activeChar.artifactPresets!.length})` : ''}
                </button>
                <button
                  className="tl-btn-ghost"
                  onClick={() => setTab('runes')}
                  style={{
                    borderColor: tab === 'runes' ? '#38bdf8' : (activeChar.runePresets?.length ?? 0) > 0 ? 'rgba(56,189,248,0.45)' : undefined,
                    color: tab === 'runes' ? '#7dd3fc' : (activeChar.runePresets?.length ?? 0) > 0 ? '#7dd3fc' : undefined,
                    background: tab === 'runes' ? 'rgba(56,189,248,0.14)' : undefined,
                    fontWeight: tab === 'runes' ? 700 : 500,
                  }}
                >
                  {tr('💎 3·Runas', '💎 3·Runes')} {(activeChar.runePresets?.length ?? 0) > 0 ? `(${activeChar.runePresets!.length})` : ''}
                </button>
              </div>
            </div>

            {tab === 'profiles' ? (
              <CharacterCombatProfilesPanel
                character={activeChar}
                characterBuilds={charBuilds}
                onSaveProfile={(profile) => saveCombatProfile(activeChar.id, profile)}
                onDeleteProfile={(id) => deleteCombatProfile(activeChar.id, id)}
                onApplyProfile={async (profile) => {
                  await setActiveCombatProfile(activeChar.id, profile.id)
                  if (profile.buildId) setActive(profile.buildId)
                }}
                onOpenBisOptimizer={onOpenBisOptimizer ? (profile, linkedBuild) => {
                  const mainItem = linkedBuild?.equippedSlots?.weaponMain ? EQUIPMENT_BY_UID.get(linkedBuild.equippedSlots.weaponMain) : null
                  const offUid = linkedBuild?.equippedSlots?.weaponOff ?? (linkedBuild?.equippedSlots as Record<string, number> | undefined)?.weaponSub
                  const offItem = offUid ? EQUIPMENT_BY_UID.get(offUid) : null
                  onOpenBisOptimizer({
                    profileName: profile.name,
                    mainWeapon: mainItem?.category,
                    offWeapon: offItem?.category,
                    skillCores: profile.skillCores ?? linkedBuild?.skillCores,
                  })
                } : undefined}
                onFlash={flash}
              />
            ) : tab === 'base' ? (
              <CharacterBaseLayerPanel
                character={activeChar}
                onSave={(layer) => updateBaseLayer(activeChar.id, layer)}
                onFlash={flash}
              />
            ) : tab === 'masteries' ? (
              <CharacterMasteryLayerPanel
                character={activeChar}
                onSavePreset={(preset) => saveMasteryPreset(activeChar.id, preset)}
                onDeletePreset={(id) => deleteMasteryPreset(activeChar.id, id)}
                onSelectActivePreset={(id) => setActiveMasteryPreset(activeChar.id, id)}
                onFlash={flash}
              />
            ) : tab === 'artifacts' ? (
              <CharacterArtifactLayerPanel
                character={activeChar}
                onSavePreset={(preset) => saveArtifactPreset(activeChar.id, preset)}
                onDeletePreset={(id) => deleteArtifactPreset(activeChar.id, id)}
                onSelectActivePreset={(id) => setActiveArtifactPreset(activeChar.id, id)}
                onFlash={flash}
              />
            ) : tab === 'runes' ? (
              <CharacterRuneLayerPanel
                character={activeChar}
                onSavePreset={(preset) => saveRunePreset(activeChar.id, preset)}
                onDeletePreset={(id) => deleteRunePreset(activeChar.id, id)}
                onSelectActivePreset={(id) => setActiveRunePreset(activeChar.id, id)}
                onFlash={flash}
              />
            ) : tab === 'arsenal' ? (
              <div style={{ display: 'grid', gridTemplateColumns: selectedOwned ? '1fr 360px' : '1fr', gap: '1rem', alignItems: 'start' }}>
                <div className="tl-panel" style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
                  {/* Filtros + Adicionar peça manual */}
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                    <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                      {([
                        { id: 'all', label: 'Todas' },
                        { id: 'heroic', label: '💎 Heroicos' },
                        { id: 'weapon', label: '⚔️ Armas' },
                        { id: 'armor', label: '🛡️ Armaduras' },
                        { id: 'accessory', label: '💍 Acessórios' },
                      ] as const).map((f) => (
                        <button
                          key={f.id}
                          className="tl-btn-ghost"
                          onClick={() => setFilterCat(f.id)}
                          style={{
                            fontSize: '0.72rem',
                            padding: '0.24rem 0.6rem',
                            borderColor: filterCat === f.id ? '#f0cc55' : undefined,
                            color: filterCat === f.id ? '#f0cc55' : undefined,
                          }}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>

                    <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                      <input
                        className="tl-input"
                        placeholder={tr('Filtrar meu arsenal por nome ou conjunto...', 'Filter arsenal by item or set name...')}
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        style={{ width: 240, fontSize: '0.76rem' }}
                      />
                      <button
                        className="tl-btn-ghost"
                        onClick={() => setShowManualAdd((v) => !v)}
                        style={{
                          fontSize: '0.72rem',
                          padding: '0.28rem 0.65rem',
                          borderColor: showManualAdd ? '#f0cc55' : undefined,
                          color: showManualAdd ? '#f0cc55' : undefined,
                        }}
                      >
                        {showManualAdd ? tr('✕ Fechar adição', '✕ Close add') : tr('+ Peça manual', '+ Add item')}
                      </button>
                    </div>
                  </div>

                  {/* Adicionar peça manual rápida (colapsável) */}
                  {showManualAdd && (
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '0.5rem 0.65rem', borderRadius: 8, background: 'rgba(255,255,255,0.025)', border: '1px solid var(--border)', flexWrap: 'wrap' }}>
                      <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontWeight: 700 }}>{tr('+ Adicionar peça ao Arsenal:', '+ Add item to Arsenal:')}</span>
                      <select
                        className="tl-input"
                        value={addSlot}
                        onChange={(e) => setAddSlot(e.target.value as EquipmentSlot)}
                        style={{ width: 130, fontSize: '0.74rem', padding: '0.24rem 0.45rem' }}
                      >
                        {ADD_SLOTS.map((s) => <option key={s} value={s}>{getSlotLabel(s, isEn)}</option>)}
                      </select>
                      <div style={{ flex: 1, minWidth: 240 }}>
                        <EquipmentPicker
                          compact
                          slot={addSlot}
                          value={null}
                          placeholder={tr(`Buscar ${SLOT_LABELS_PT[addSlot]} para adicionar...`, `Search ${getSlotLabel(addSlot, true)} to add...`)}
                          onChange={(picked) => {
                            if (picked) {
                              void addOwnedItem(activeChar.id, picked.uid, { source: 'manual' })
                              setSelectedUid(picked.uid)
                              flash(tr(`Peça "${picked.namePt}" adicionada ao Arsenal.`, `Added "${getItemDisplayName(picked, true)}" to Arsenal.`))
                            }
                          }}
                        />
                      </div>
                    </div>
                  )}

                  {/* Grid do Arsenal */}
                  {ownedList.length === 0 ? (
                    <div style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.82rem' }}>
                      {totalOwned === 0
                        ? tr(
                            'Seu Arsenal está vazio. Ligue o Overlay, entre no personagem no jogo e clique em "🚀 Sincronizar Conta (Login)" acima para importar Bolsa + Armazém + Traits + Heroicos + Presets em 1 clique!',
                            'Your Arsenal is empty. Start the Overlay, log into your character in-game, and click "🚀 Sync Account (Login)" above to import Inventory + Storage + Traits + Heroics + Presets in 1 click!',
                          )
                        : tr('Nenhuma peça corresponde a esse filtro.', 'No items match this filter.')}
                    </div>
                  ) : (
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: '0.55rem' }}>
                      {ownedList.map(({ meta, item }) => {
                        const isSel = selectedUid === item.uid
                        return (
                          <WithEquipmentTooltip key={item.uid} item={item} extraStats={meta.extraStats}>
                            <div
                              onClick={() => setSelectedUid(item.uid)}
                              style={{
                                display: 'flex',
                                gap: 8,
                                padding: '0.45rem 0.55rem',
                                borderRadius: 8,
                                cursor: 'pointer',
                                background: isSel ? 'rgba(212,175,55,0.12)' : 'rgba(255,255,255,0.02)',
                                border: `1px solid ${isSel ? '#f0cc55' : `${gradeBorderColor(item.grade)}55`}`,
                              }}
                            >
                              <EquipmentIcon item={item} size={38} />
                              <div style={{ flex: 1, minWidth: 0 }}>
                                <div style={{ fontSize: '0.77rem', fontWeight: 600, color: '#e6e8f0', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                  {getItemDisplayName(item, isEn)}
                                </div>
                                <div style={{ fontSize: '0.65rem', color: 'var(--text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                  <span style={{ color: gradeBorderColor(item.grade), fontWeight: 600 }}>{item.grade}</span> · {getSlotLabel(item.slot, isEn)}
                                </div>
                                {meta.extraStats?.length ? (
                                  <div style={{ fontSize: '0.63rem', color: '#f4c89a', marginTop: 2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                    {meta.extraStats.map((s) => formatExtraSlotStat(s.stat, s.value)).join(', ')}
                                  </div>
                                ) : (
                                  <div style={{ fontSize: '0.63rem', color: 'var(--text-muted)', marginTop: 2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                    {formatItemSummary(item)}
                                  </div>
                                )}
                              </div>
                            </div>
                          </WithEquipmentTooltip>
                        )
                      })}
                    </div>
                  )}
                </div>

                {/* Painel lateral: Configurar a peça UMA ÚNICA VEZ */}
                {selectedOwned && (
                  <div className="tl-panel" style={{ borderColor: gradeBorderColor(selectedOwned.item.grade), position: 'sticky', top: 0 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start', gap: 8, marginBottom: 10 }}>
                      <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                        <EquipmentIcon item={selectedOwned.item} size={44} />
                        <div>
                          <div style={{ fontWeight: 700, fontSize: '0.88rem', color: gradeBorderColor(selectedOwned.item.grade) }}>
                            {getItemDisplayName(selectedOwned.item, isEn)}
                          </div>
                          <div style={{ fontSize: '0.69rem', color: 'var(--text-muted)' }}>
                            {selectedOwned.item.grade} · {SLOT_LABELS_PT[selectedOwned.item.slot]}
                            {selectedOwned.item.setNamePt ? ` · ${selectedOwned.item.setNamePt}` : ''}
                          </div>
                        </div>
                      </div>
                      <button className="tl-btn-ghost" onClick={() => setSelectedUid(null)} style={{ padding: '0.15rem 0.45rem', fontSize: '0.72rem' }}>✕</button>
                    </div>

                    <div style={{ fontSize: '0.72rem', color: 'var(--text-soft)', marginBottom: 10, padding: '0.45rem 0.55rem', borderRadius: 6, background: 'rgba(255,255,255,0.025)' }}>
                      {formatItemSummary(selectedOwned.item)}
                    </div>

                    {/* Status Variáveis oficiais da peça (somente se a peça possui rolls variáveis na tabela do jogo) */}
                    {(selectedOwned.item.randomStatOptions?.length || (selectedOwned.meta.extraStats?.length ?? 0) > 0) && (
                      <div style={{ marginBottom: 12 }}>
                        <div className="tl-eyebrow" style={{ color: '#f0965a', marginBottom: 4 }}>
                          Status Variáveis Oficiais ({selectedOwned.item.randomStatSlots ?? (selectedOwned.item.slot === 'weapon' ? 2 : 3)} espaços · valores fixos Lv.75)
                        </div>
                        <SlotVariableStatsEditor
                          values={selectedOwned.meta.extraStats ?? []}
                          maxRows={selectedOwned.item.randomStatSlots ?? (selectedOwned.item.slot === 'weapon' ? 2 : 3)}
                          options={selectedOwned.item.randomStatOptions}
                          onChange={(next) => void updateOwnedItemMeta(activeChar.id, selectedOwned.item.uid, { extraStats: next })}
                        />
                      </div>
                    )}

                    {/* Nota sobre Núcleo de Habilidade (agora é conjunto da build, não do item) */}
                    {selectedOwned.item.grade === 'Heroico' && (
                      <div style={{ marginBottom: 12, padding: '0.45rem 0.6rem', borderRadius: 6, background: 'rgba(212,175,55,0.07)', border: '1px solid rgba(212,175,55,0.2)', fontSize: '0.7rem', color: 'var(--text-soft)', lineHeight: 1.4 }}>
                        💎 <strong style={{ color: '#f0cc55' }}>Núcleos de Habilidade</strong> ficam no conjunto de habilidades de cada build (em <em>Builds</em> → Arma / Armadura / Acessório) — equipar esta peça Heroica apenas ativa o espaço correspondente.
                      </div>
                    )}

                    {/* Características (Traits) oficiais travadas na tabela do jogo */}
                    {(() => {
                      const tg = getItemTraitGroup(selectedOwned.item)
                      if (!tg) return null
                      return (
                        <div style={{ marginBottom: 12 }}>
                          <div className="tl-eyebrow" style={{ color: '#60a5fa', marginBottom: 4 }}>
                            Características Oficiais (Traits · 4/4)
                          </div>
                          <SlotTraitsEditor
                            traitGroup={tg}
                            traits={selectedOwned.meta.traits ?? []}
                            uniqueTrait={selectedOwned.meta.uniqueTrait}
                            onChangeTraits={(next) => void updateOwnedItemMeta(activeChar.id, selectedOwned.item.uid, { traits: next })}
                            onChangeUniqueTrait={(next) => void updateOwnedItemMeta(activeChar.id, selectedOwned.item.uid, { uniqueTrait: next })}
                          />
                        </div>
                      )
                    })()}

                    {/* Notas de Ressonância / Runas */}
                    <div style={{ marginBottom: 12 }}>
                      <div className="tl-eyebrow" style={{ marginBottom: 4 }}>Notas (Ressonância / Runas)</div>
                      <textarea
                        className="tl-input"
                        rows={2}
                        placeholder="Ex.: Ressonância +2% Crit Dmg, Runas..."
                        value={selectedOwned.meta.notes ?? ''}
                        onChange={(e) => void updateOwnedItemMeta(activeChar.id, selectedOwned.item.uid, { notes: e.target.value })}
                        style={{ width: '100%', fontSize: '0.74rem', resize: 'vertical' }}
                      />
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <button
                        className="tl-btn"
                        style={{ fontSize: '0.74rem', width: '100%' }}
                        onClick={() => void propagatePieceMetaToBuilds(selectedOwned.item.uid)}
                      >
                        🔄 Aplicar estes Rolls nas Builds que usam esta peça
                      </button>
                      <button
                        className="tl-btn-ghost"
                        style={{ fontSize: '0.72rem', color: '#f25f5c', borderColor: 'rgba(242,95,92,0.35)' }}
                        onClick={async () => {
                          await removeOwnedItem(activeChar.id, selectedOwned.item.uid)
                          setSelectedUid(null)
                        }}
                      >
                        Remover do Arsenal
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              /* Aba 2: Builds vinculadas ao Personagem */
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
                {charBuilds.map((b) => {
                  const trueDps = calcBuildDpsV3(b)
                  const cast = calcAverageDPS(b.stats)
                  const crit = effectiveCritChancePct(b.stats)
                  const heavy = effectiveHeavyChancePct(b.stats)
                  const eqCount = Object.keys(b.equippedSlots ?? {}).length
                  return (
                    <div key={b.id} className="tl-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', cursor: 'default' }}>
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <span style={{ fontFamily: 'Noto Serif, serif', fontWeight: 700, color: '#f0cc55', fontSize: '0.94rem' }}>{b.name}</span>
                          {b.weaponCombo && <span className="tl-tag tl-tag-violet">{b.weaponCombo}</span>}
                          <span className="tl-tag">🛡️ {eqCount}/15 peças</span>
                        </div>
                        <div className="font-mono" style={{ display: 'flex', gap: 14, fontSize: '0.74rem', color: 'var(--text-soft)', marginTop: 5, flexWrap: 'wrap' }}>
                          <span>DPS Real <b style={{ color: '#f0cc55' }}>{fmt(trueDps)}</b></span>
                          <span>Cast <b>{fmt(cast)}</b></span>
                          <span>Crit <b style={{ color: '#d4af37' }}>{fmtPct(crit)}</b></span>
                          <span>Heavy <b style={{ color: '#a78bfa' }}>{fmtPct(heavy)}</b></span>
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: 6 }}>
                        {onOpenBuilds && (
                          <button className="tl-btn-ghost" onClick={() => { setActive(b.id); onOpenBuilds() }}>
                            📁 Abrir Paperdoll
                          </button>
                        )}
                        {onOpenComparator && (
                          <button className="tl-btn-ghost" style={{ borderColor: 'rgba(212,175,55,0.4)', color: '#f0cc55' }} onClick={() => onOpenComparator('simulator', b.id)}>
                            🛡️ Simular Upgrades
                          </button>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}

/**
 * EntityStore — repositório unificado de entidades ao vivo (por entityId).
 * Consolida todos os pacotes decodificados (identidade, NPC/Boss, estado,
 * buffs/debuffs ativos, dano, cura, crit/heavy observados e ficha local)
 * em registros por entidade (Personagem Local, Outros Jogadores e Monstros/Chefes).
 */

import type { CharacterSnapshot } from './characterStats'

export type EntityKind = 'local-player' | 'player' | 'monster' | 'unknown'

export interface EntityBuff {
  effectId: number
  name: string
  kind: string
  sourceId: number
  stacks?: number
  remainingMs?: number
  updatedAt: number
}

export interface EntitySkillSummary {
  skillId: number
  damage: number
  hits: number
}

export interface EntityCombatStats {
  damageDealt: number
  damageTaken: number
  healingDone: number
  healingReceived: number
  hitsDealt: number
  critHitsDealt: number
  heavyHitsDealt: number
  hitsTaken: number
  critHitsTaken: number
  heavyHitsTaken: number
  critRateDealtPct: number
  heavyRateDealtPct: number
  critRateTakenPct: number
  heavyRateTakenPct: number
  topSkills: EntitySkillSummary[]
}

export interface EntityRecord {
  entityId: number
  kind: EntityKind
  connectionId: string
  name: string | null
  npcId: number | null
  npcRank: string | null
  npcLevel: number | null
  isLocal: boolean
  isAlive: boolean
  inCombat: boolean
  targetId: number | null
  firstSeenAt: number
  lastSeenAt: number
  activeBuffs: EntityBuff[]
  combat: EntityCombatStats
  hasFullStats: boolean
  statsCount: number
  equippedItemUids: number[]
}

export interface EntitiesSnapshot {
  capturedAt: number
  localEntityId: number | null
  counts: {
    total: number
    players: number
    monsters: number
    unknown: number
  }
  entities: EntityRecord[]
  localStats: CharacterSnapshot | null
}

interface InternalEntity {
  entityId: number
  kind: EntityKind
  connectionId: string
  name: string | null
  npcId: number | null
  npcRank: string | null
  npcLevel: number | null
  isLocal: boolean
  isAlive: boolean
  inCombat: boolean
  targetId: number | null
  firstSeenAt: number
  lastSeenAt: number
  buffs: Map<number, EntityBuff>
  damageDealt: number
  damageTaken: number
  healingDone: number
  healingReceived: number
  hitsDealt: number
  critHitsDealt: number
  heavyHitsDealt: number
  hitsTaken: number
  critHitsTaken: number
  heavyHitsTaken: number
  skills: Map<number, { damage: number; hits: number }>
  equippedItemUids: number[]
}

const MAX_ENTITIES = 600
const MAX_RETURNED_ENTITIES = 200

export class EntityStore {
  private entities = new Map<number, InternalEntity>()
  private localEntityId: number | null = null

  clear(): void {
    this.entities.clear()
    this.localEntityId = null
  }

  retireConnection(connectionId: string): void {
    for (const [id, ent] of this.entities) {
      if (ent.connectionId === connectionId) {
        this.entities.delete(id)
        if (this.localEntityId === id) this.localEntityId = null
      }
    }
  }

  localEntity(): { sourceId: number; connectionId: string; name: string | null } | null {
    if (this.localEntityId === null) return null
    const ent = this.entities.get(this.localEntityId)
    if (!ent) return null
    return { sourceId: ent.entityId, connectionId: ent.connectionId, name: ent.name }
  }

  private ensure(entityId: number, connectionId: string, at: number): InternalEntity | null {
    if (!Number.isSafeInteger(entityId) || entityId <= 0) return null
    let ent = this.entities.get(entityId)
    if (ent) {
      ent.lastSeenAt = Math.max(ent.lastSeenAt, at)
      if (connectionId) ent.connectionId = connectionId
      return ent
    }
    if (this.entities.size >= MAX_ENTITIES) {
      // Descarta a entidade desconhecida mais antiga (nunca descarta o jogador local)
      let oldestId: number | null = null
      let oldestAt = Infinity
      for (const [id, row] of this.entities) {
        if (row.isLocal) continue
        if (row.lastSeenAt < oldestAt) {
          oldestAt = row.lastSeenAt
          oldestId = id
        }
      }
      if (oldestId !== null) this.entities.delete(oldestId)
    }
    ent = {
      entityId,
      kind: 'unknown',
      connectionId,
      name: null,
      npcId: null,
      npcRank: null,
      npcLevel: null,
      isLocal: entityId === this.localEntityId,
      isAlive: true,
      inCombat: false,
      targetId: null,
      firstSeenAt: at,
      lastSeenAt: at,
      buffs: new Map(),
      damageDealt: 0,
      damageTaken: 0,
      healingDone: 0,
      healingReceived: 0,
      hitsDealt: 0,
      critHitsDealt: 0,
      heavyHitsDealt: 0,
      hitsTaken: 0,
      critHitsTaken: 0,
      heavyHitsTaken: 0,
      skills: new Map(),
      equippedItemUids: [],
    }
    this.entities.set(entityId, ent)
    return ent
  }

  markLocalPlayer(entityId: number, connectionId: string, at: number, name?: string | null): void {
    if (this.localEntityId !== null && this.localEntityId !== entityId) {
      const prev = this.entities.get(this.localEntityId)
      if (prev) {
        prev.isLocal = false
        if (prev.kind === 'local-player') prev.kind = 'player'
      }
    }
    this.localEntityId = entityId
    const ent = this.ensure(entityId, connectionId, at)
    if (!ent) return
    ent.isLocal = true
    ent.kind = 'local-player'
    if (name && name.trim()) ent.name = name.trim()
  }

  observePlayerProfile(entityId: number, name: string, connectionId: string, at: number): void {
    const ent = this.ensure(entityId, connectionId, at)
    if (!ent) return
    ent.name = name.trim()
    if (ent.isLocal) ent.kind = 'local-player'
    else if (ent.kind === 'unknown') ent.kind = 'player'
  }

  observeNpc(
    entityId: number,
    npcId: number,
    meta: { name?: string | null; rank?: string | null; level?: number | null },
    connectionId: string,
    at: number,
  ): void {
    const ent = this.ensure(entityId, connectionId, at)
    if (!ent || ent.isLocal) return
    ent.npcId = npcId
    ent.kind = 'monster'
    if (meta.name) ent.name = meta.name
    if (meta.rank) ent.npcRank = meta.rank
    if (typeof meta.level === 'number' && Number.isFinite(meta.level)) ent.npcLevel = meta.level
  }

  observeState(
    entityId: number,
    patch: { targetId?: number | null; isAlive?: boolean; inCombat?: boolean },
    connectionId: string,
    at: number,
  ): void {
    const ent = this.ensure(entityId, connectionId, at)
    if (!ent) return
    if (patch.targetId !== undefined) ent.targetId = patch.targetId
    if (patch.isAlive !== undefined) ent.isAlive = patch.isAlive
    if (patch.inCombat !== undefined) ent.inCombat = patch.inCombat
  }

  observeBuff(
    event: {
      action: 'apply' | 'update' | 'remove'
      effectId: number
      sourceId: number
      targetId: number
      stackCountCandidate?: number
      remainingMsCandidate?: number
    },
    effectMeta: { name?: string; kind?: string },
    connectionId: string,
    at: number,
  ): void {
    const target = this.ensure(event.targetId, connectionId, at)
    if (!target) return
    if (event.sourceId > 0) this.ensure(event.sourceId, connectionId, at)
    if (event.action === 'remove') {
      target.buffs.delete(event.effectId)
      return
    }
    if (target.buffs.size >= 64 && !target.buffs.has(event.effectId)) return
    target.buffs.set(event.effectId, {
      effectId: event.effectId,
      name: effectMeta.name || `Efeito ${event.effectId}`,
      kind: effectMeta.kind || 'unknown',
      sourceId: event.sourceId,
      stacks: event.stackCountCandidate,
      remainingMs: event.remainingMsCandidate,
      updatedAt: at,
    })
  }

  observeDamage(
    event: {
      sourceId: number
      targetId?: number
      skillId: number
      damage: number
      critical?: boolean
      heavy?: boolean
    },
    connectionId: string,
    at: number,
  ): void {
    if (!Number.isFinite(event.damage) || event.damage <= 0) return
    const src = this.ensure(event.sourceId, connectionId, at)
    if (src) {
      src.damageDealt += event.damage
      src.hitsDealt += 1
      if (event.critical) src.critHitsDealt += 1
      if (event.heavy) src.heavyHitsDealt += 1
      const sk = src.skills.get(event.skillId) ?? { damage: 0, hits: 0 }
      sk.damage += event.damage
      sk.hits += 1
      src.skills.set(event.skillId, sk)
    }
    if (event.targetId && event.targetId > 0) {
      const tgt = this.ensure(event.targetId, connectionId, at)
      if (tgt) {
        tgt.damageTaken += event.damage
        tgt.hitsTaken += 1
        if (event.critical) tgt.critHitsTaken += 1
        if (event.heavy) tgt.heavyHitsTaken += 1
      }
    }
  }

  observeHealing(
    event: { sourceId: number; targetId?: number; healing: number },
    connectionId: string,
    at: number,
  ): void {
    if (!Number.isFinite(event.healing) || event.healing <= 0) return
    const src = this.ensure(event.sourceId, connectionId, at)
    if (src) src.healingDone += event.healing
    if (event.targetId && event.targetId > 0) {
      const tgt = this.ensure(event.targetId, connectionId, at)
      if (tgt) tgt.healingReceived += event.healing
    }
  }

  observeEquipment(entityId: number, itemUids: number[], connectionId: string, at: number): void {
    const ent = this.ensure(entityId, connectionId, at)
    if (!ent) return
    const clean = itemUids.filter((u) => Number.isSafeInteger(u) && u > 0).slice(0, 32)
    if (clean.length === 0) return
    ent.equippedItemUids = clean
    if (ent.kind === 'unknown') ent.kind = ent.isLocal ? 'local-player' : 'player'
  }

  equipmentFor(entityId: number | null | undefined): number[] {
    if (!entityId) return []
    return [...(this.entities.get(entityId)?.equippedItemUids ?? [])]
  }

  snapshot(localStats: CharacterSnapshot | null = null): EntitiesSnapshot {
    const counts = { total: 0, players: 0, monsters: 0, unknown: 0 }
    const statsCount = localStats ? Object.keys(localStats.values).length : 0

    const list: EntityRecord[] = []
    for (const ent of this.entities.values()) {
      counts.total += 1
      if (ent.kind === 'local-player' || ent.kind === 'player') counts.players += 1
      else if (ent.kind === 'monster') counts.monsters += 1
      else counts.unknown += 1

      const topSkills: EntitySkillSummary[] = [...ent.skills.entries()]
        .map(([skillId, s]) => ({ skillId, damage: s.damage, hits: s.hits }))
        .sort((a, b) => b.damage - a.damage)
        .slice(0, 6)

      list.push({
        entityId: ent.entityId,
        kind: ent.kind,
        connectionId: ent.connectionId,
        name: ent.name,
        npcId: ent.npcId,
        npcRank: ent.npcRank,
        npcLevel: ent.npcLevel,
        isLocal: ent.isLocal,
        isAlive: ent.isAlive,
        inCombat: ent.inCombat,
        targetId: ent.targetId,
        firstSeenAt: ent.firstSeenAt,
        lastSeenAt: ent.lastSeenAt,
        activeBuffs: [...ent.buffs.values()].sort((a, b) => b.updatedAt - a.updatedAt),
        combat: {
          damageDealt: ent.damageDealt,
          damageTaken: ent.damageTaken,
          healingDone: ent.healingDone,
          healingReceived: ent.healingReceived,
          hitsDealt: ent.hitsDealt,
          critHitsDealt: ent.critHitsDealt,
          heavyHitsDealt: ent.heavyHitsDealt,
          hitsTaken: ent.hitsTaken,
          critHitsTaken: ent.critHitsTaken,
          heavyHitsTaken: ent.heavyHitsTaken,
          critRateDealtPct: ent.hitsDealt > 0 ? (ent.critHitsDealt / ent.hitsDealt) * 100 : 0,
          heavyRateDealtPct: ent.hitsDealt > 0 ? (ent.heavyHitsDealt / ent.hitsDealt) * 100 : 0,
          critRateTakenPct: ent.hitsTaken > 0 ? (ent.critHitsTaken / ent.hitsTaken) * 100 : 0,
          heavyRateTakenPct: ent.hitsTaken > 0 ? (ent.heavyHitsTaken / ent.hitsTaken) * 100 : 0,
          topSkills,
        },
        hasFullStats: ent.isLocal && statsCount > 0,
        statsCount: ent.isLocal ? statsCount : 0,
        equippedItemUids: [...ent.equippedItemUids],
      })
    }

    list.sort((a, b) => {
      if (a.isLocal !== b.isLocal) return a.isLocal ? -1 : 1
      const scoreA = a.combat.damageDealt + a.combat.damageTaken + a.combat.healingDone + a.activeBuffs.length * 1000
      const scoreB = b.combat.damageDealt + b.combat.damageTaken + b.combat.healingDone + b.activeBuffs.length * 1000
      if (scoreB !== scoreA) return scoreB - scoreA
      return b.lastSeenAt - a.lastSeenAt
    })

    return {
      capturedAt: Date.now(),
      localEntityId: this.localEntityId,
      counts,
      entities: list.slice(0, MAX_RETURNED_ENTITIES),
      localStats,
    }
  }
}

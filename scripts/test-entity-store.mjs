import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import ts from 'typescript'

const require = createRequire(import.meta.url)
const root = path.resolve(new URL('..', import.meta.url).pathname.replace(/^\/(?=[A-Za-z]:)/, ''))

function compile(relPath) {
  const abs = path.resolve(root, relPath)
  const module = { exports: {} }
  const code = ts.transpileModule(fs.readFileSync(abs, 'utf8'), {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      esModuleInterop: true,
    },
  }).outputText
  new Function('require', 'module', 'exports', code)(require, module, module.exports)
  return module.exports
}

const { EntityStore } = compile('src/engine/entityStore.ts')

const store = new EntityStore()
store.markLocalPlayer(1001, 'conn-1', 1000, 'AgrMonteiro')
store.observePlayerProfile(2002, 'Aliado', 'conn-1', 1001)
store.observeNpc(9001, 55001, { name: 'Kowazan', rank: 'Boss', level: 55 }, 'conn-1', 1002)

store.observeBuff(
  { action: 'apply', effectId: 777, sourceId: 1001, targetId: 9001, stackCountCandidate: 3 },
  { name: 'Queimadura', kind: 'debuff' },
  'conn-1',
  1003,
)
store.observeDamage(
  { sourceId: 1001, targetId: 9001, skillId: 4201, damage: 15000, critical: true, heavy: true },
  'conn-1',
  1004,
)
store.observeDamage(
  { sourceId: 1001, targetId: 9001, skillId: 4201, damage: 5000, critical: false, heavy: false },
  'conn-1',
  1005,
)
store.observeHealing({ sourceId: 2002, targetId: 1001, healing: 8000 }, 'conn-1', 1006)

const fakeStats = {
  id: 'cap:conn-1',
  captureId: 'cap',
  connectionId: 'conn-1',
  sourceId: 1001,
  playerName: 'AgrMonteiro',
  firstObservedAt: 1000,
  observedAt: 1005,
  values: { '5': { total: 700 }, '7': { total: 260 } },
  origin: 'live',
  observedOnly: true,
}

const snap = store.snapshot(fakeStats)
assert.equal(snap.localEntityId, 1001)
assert.equal(snap.counts.total, 3)
assert.equal(snap.counts.players, 2)
assert.equal(snap.counts.monsters, 1)
assert.equal(snap.entities[0].entityId, 1001, 'Entidade local deve aparecer primeiro')
assert.equal(snap.entities[0].hasFullStats, true)
assert.equal(snap.entities[0].statsCount, 2)
assert.equal(snap.entities[0].combat.damageDealt, 20000)
assert.equal(snap.entities[0].combat.critRateDealtPct, 50)
assert.equal(snap.entities[0].combat.heavyRateDealtPct, 50)

const boss = snap.entities.find((e) => e.entityId === 9001)
assert(boss, 'Boss deve estar presente no snapshot')
assert.equal(boss.kind, 'monster')
assert.equal(boss.name, 'Kowazan')
assert.equal(boss.activeBuffs.length, 1)
assert.equal(boss.activeBuffs[0].name, 'Queimadura')
assert.equal(boss.combat.damageTaken, 20000)
assert.equal(boss.combat.critRateTakenPct, 50)

// Remover buff
store.observeBuff(
  { action: 'remove', effectId: 777, sourceId: 1001, targetId: 9001 },
  {},
  'conn-1',
  1010,
)
assert.equal(store.snapshot().entities.find((e) => e.entityId === 9001).activeBuffs.length, 0)

// Aposentar conexão limpa entidades daquela conexão
store.retireConnection('conn-1')
assert.equal(store.snapshot().counts.total, 0)
assert.equal(store.localEntity(), null)

console.log('OK: EntityStore -> entidade local, jogadores, monstros/bosses, buffs ativos, crit/heavy observados e limpeza de conexão.')

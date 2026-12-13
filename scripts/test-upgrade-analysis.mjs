import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import ts from 'typescript'

const require = createRequire(import.meta.url)
const root = path.resolve(new URL('..', import.meta.url).pathname.replace(/^\/(?=[A-Za-z]:)/, ''))

const moduleCache = new Map()
function compile(relPath) {
  const abs = path.resolve(root, relPath)
  if (moduleCache.has(abs)) return moduleCache.get(abs)
  const module = { exports: {} }
  moduleCache.set(abs, module.exports)
  const code = ts.transpileModule(fs.readFileSync(abs, 'utf8'), {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      esModuleInterop: true,
    },
  }).outputText
  const localRequire = (spec) => {
    if (spec.startsWith('.')) {
      const base = path.resolve(path.dirname(abs), spec)
      for (const candidate of [`${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts')]) {
        if (fs.existsSync(candidate)) return compile(path.relative(root, candidate))
      }
    }
    return require(spec)
  }
  new Function('require', 'module', 'exports', code)(localRequire, module, module.exports)
  moduleCache.set(abs, module.exports)
  return module.exports
}

const { DEFAULT_STATS } = compile('src/engine/types.ts')
const {
  compareStatsForUpgrade,
  effectiveCritChancePct,
  effectiveHeavyChancePct,
  applyStatDeltas,
  compareUpgradeOptions,
} = compile('src/engine/upgradeAnalysis.ts')

const baseStats = {
  ...DEFAULT_STATS,
  minWeaponDmg: 260,
  maxWeaponDmg: 920,
  critHitChance: 2200,
  bossCritChance: 200,
  heavyAttackChance: 900,
  bossHeavyChance: 150,
  critDmgPct: 60,
  skillDmgBoost: 500,
  speciesDmgBoost: 150,
  bonusDmg: 50,
  cdrPct: 40,
  attackSpeedPct: 30,
  targetDefense: 1200,
  targetEndurance: 400,
}

// 1. CDR e Attack Speed devem gerar ganho real no DPS Real mesmo com Dano/Cast igual
const speedUpgrade = { ...baseStats, cdrPct: 60, attackSpeedPct: 50 }
const speedComp = compareStatsForUpgrade(baseStats, speedUpgrade)
assert.equal(speedComp.verdict, 'upgrade', 'Ganho de CDR/Attack Speed deve ser reconhecido como upgrade')
assert(speedComp.trueDpsDeltaPct > 5, `Esperado ganho >5% de DPS real, obtido ${speedComp.trueDpsDeltaPct}`)
assert.equal(Math.round(speedComp.avgDamageDeltaPct * 100), 0, 'Dano por cast não muda com CDR/AS')
assert(speedComp.topGains.some((g) => g.key === 'cdrPct'), 'CDR deve aparecer entre os principais ganhos')

// 2. Trade-off (mais arma, menos heavy) deve listar ganhos e perdas separadamente
const tradeoff = { ...baseStats, maxWeaponDmg: 1050, heavyAttackChance: 700 }
const tradeoffComp = compareStatsForUpgrade(baseStats, tradeoff)
assert(tradeoffComp.topGains.some((g) => g.key === 'maxWeaponDmg'), 'Max Weapon Dmg deve aparecer em topGains')
assert(tradeoffComp.topLosses.some((l) => l.key === 'heavyAttackChance'), 'Heavy Attack Chance deve aparecer em topLosses')

// 3. Equalização de contexto alinha alvo/skill diferentes para comparação justa
const mismatchedContext = { ...baseStats, maxWeaponDmg: 960, targetDefense: 0, targetEndurance: 0 }
const unequalized = compareStatsForUpgrade(baseStats, mismatchedContext, { equalizeContext: false })
const equalized = compareStatsForUpgrade(baseStats, mismatchedContext, { equalizeContext: true })
assert(equalized.equalizedContext, 'equalizedContext deve ser true quando há diferenças')
assert(equalized.contextMismatches.includes('Defesa do Alvo'), 'Deve detectar diferença de defesa do alvo')
assert(unequalized.trueDpsDeltaPct > equalized.trueDpsDeltaPct + 10, 'Sem equalização, defesa 0 infla artificialmente o ganho')

// 4. Crit/Heavy efetivos devem incluir bônus de boss e descontar endurance
const critPct = effectiveCritChancePct(baseStats)
// (2200 + 200 - 400) / (2000 + 1000) = 66.666...%
assert(Math.abs(critPct - (2000 / 3000) * 100) < 0.01, `Crit efetivo incorreto: ${critPct}`)
const heavyPct = effectiveHeavyChancePct(baseStats)
// (900 + 150) / (1050 + 1000) = 51.2195%
assert(Math.abs(heavyPct - (1050 / 2050) * 100) < 0.01, `Heavy efetivo incorreto: ${heavyPct}`)

// 5. Simulador "E se?" (Peça A × Peça B) e clamping de stats
const clamped = applyStatDeltas(baseStats, { critHitChance: -99999, heavyAttackDmgComp: -4.4 })
assert.equal(clamped.critHitChance, 0, 'Crit não deve ficar negativo')
assert.equal(clamped.heavyAttackDmgComp, -4.4, 'Heavy Dmg Compl. pode ser negativo')

const h2h = compareUpgradeOptions(
  baseStats,
  { name: 'Anel Crit/CDR', deltas: { critHitChance: 120, cdrPct: 8 } },
  { name: 'Anel Heavy', deltas: { heavyAttackChance: 120 } },
)
assert.equal(h2h.winner, 'A', 'Opção A (Crit + 8% CDR) deve vencer Opção B (+120 Heavy) em DPS real')
assert(h2h.marginTrueDpsPct > 1, `Esperada margem >1%, obtido ${h2h.marginTrueDpsPct}`)

console.log('OK: upgradeAnalysis -> DPS real com CDR/AS, decomposição de ganhos/trade-offs, equalização de alvo/skill, crit/heavy efetivos com boss e simulador A x B.')

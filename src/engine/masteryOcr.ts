import type {
  CharacterBaseDefensive,
  CharacterBaseOffensive,
  MasteryWeaponProfile,
} from './types'
import { EMPTY_BASE_DEFENSIVE, EMPTY_BASE_OFFENSIVE } from './characterLayers'
import { computeMasteryStatsFromTree, resolveMasteryWeapon } from './masteryCatalog'

export interface ParsedMasteryPrint {
  weaponName: string
  masteryLevel?: number
  generalMasteryLevel?: number
  appliedEffects: Record<string, number>
  specialNodes: string[]
  rawText: string
}

const KNOWN_WEAPONS: Array<{ canonical: string; aliases: string[] }> = [
  { canonical: 'Manoplas',   aliases: ['manoplas', 'manopla', 'gauntlet', 'gauntlets'] },
  { canonical: 'Adagas',     aliases: ['adagas', 'adaga', 'dagger', 'daggers'] },
  { canonical: 'Espadão',    aliases: ['espadao', 'greatsword'] },
  { canonical: 'Espada',     aliases: ['espada e escudo', 'espada', 'sword'] },
  { canonical: 'Arco Longo', aliases: ['arco longo', 'longbow'] },
  { canonical: 'Besta',      aliases: ['besta', 'bestas', 'crossbow', 'crossbows'] },
  { canonical: 'Cajado',     aliases: ['cajado', 'staff'] },
  { canonical: 'Varinha',    aliases: ['varinha', 'wand'] },
  { canonical: 'Lança',      aliases: ['lanca', 'spear'] },
  { canonical: 'Orbe',       aliases: ['orbe', 'orb'] },
]

interface EffectMapRule {
  canonicalLabel: string
  aliases: string[]
  target?:
    | { kind: 'attr'; key: 'STR' | 'DEX' | 'WIS' | 'PER' | 'CON' }
    | { kind: 'off'; key: keyof CharacterBaseOffensive; alsoMax?: boolean }
    | { kind: 'def'; key: keyof CharacterBaseDefensive }
    | { kind: 'allEvasion' }
    | { kind: 'allEndurance' }
    | { kind: 'allCrit' }
    | { kind: 'allHeavy' }
    | { kind: 'baseDmgBoth' }
}

const EFFECT_RULES: EffectMapRule[] = [
  // Atributos
  { canonicalLabel: 'Força',     aliases: ['forca', 'strength'],  target: { kind: 'attr', key: 'STR' } },
  { canonicalLabel: 'Destreza',  aliases: ['destreza', 'dexterity'], target: { kind: 'attr', key: 'DEX' } },
  { canonicalLabel: 'Sabedoria', aliases: ['sabedoria', 'wisdom'], target: { kind: 'attr', key: 'WIS' } },
  { canonicalLabel: 'Percepção', aliases: ['percepcao', 'perception'], target: { kind: 'attr', key: 'PER' } },
  { canonicalLabel: 'Fortaleza', aliases: ['fortaleza', 'fortitude'], target: { kind: 'attr', key: 'CON' } },

  // Dano Base / Máx / Mín
  { canonicalLabel: 'Dano Base',   aliases: ['dano base', 'base damage'], target: { kind: 'baseDmgBoth' } },
  { canonicalLabel: 'Dano Mínimo', aliases: ['dano minimo', 'min damage', 'minimum damage'], target: { kind: 'off', key: 'minWeaponDmg' } },
  { canonicalLabel: 'Dano Máximo', aliases: ['dano maximo', 'max damage', 'maximum damage'], target: { kind: 'off', key: 'maxWeaponDmg' } },

  // Crítico (Boss primeiro para não casar com o genérico)
  { canonicalLabel: 'Chance de Acerto Crítico Corpo a Corpo contra Chefes', aliases: ['acerto critico corpo a corpo contra chefe', 'critico corpo a corpo de chefe', 'boss melee critical'], target: { kind: 'off', key: 'bossCritChance' } },
  { canonicalLabel: 'Chance de Acerto Crítico à Distância contra Chefes',  aliases: ['acerto critico a distancia contra chefe', 'boss ranged critical'], target: { kind: 'off', key: 'bossCritChance' } },
  { canonicalLabel: 'Chance de Acerto Crítico Mágico contra Chefes',       aliases: ['acerto critico magico contra chefe', 'boss magic critical'], target: { kind: 'off', key: 'bossCritChance' } },
  { canonicalLabel: 'Chance de Acerto Crítico Corpo a Corpo', aliases: ['chance de acerto critico corpo a corpo', 'acerto critico corpo a corpo', 'melee critical hit chance'], target: { kind: 'off', key: 'critHitChance' } },
  { canonicalLabel: 'Chance de Acerto Crítico à Distância',  aliases: ['chance de acerto critico a distancia', 'acerto critico a distancia', 'ranged critical hit chance'], target: { kind: 'off', key: 'critHitChance' } },
  { canonicalLabel: 'Chance de Acerto Crítico Mágico',       aliases: ['chance de acerto critico magico', 'acerto critico magico', 'magic critical hit chance'], target: { kind: 'off', key: 'critHitChance' } },
  { canonicalLabel: 'Chance de Acerto Crítico',              aliases: ['chance de acerto critico', 'critical hit chance'], target: { kind: 'allCrit' } },

  // Ataque Pesado (Boss primeiro)
  { canonicalLabel: 'Chance de Ataque Pesado Corpo a Corpo contra Chefes', aliases: ['ataque pesado corpo a corpo contra chefe', 'boss melee heavy'], target: { kind: 'off', key: 'bossHeavyChance' } },
  { canonicalLabel: 'Chance de Ataque Pesado à Distância contra Chefes',  aliases: ['ataque pesado a distancia contra chefe', 'boss ranged heavy'], target: { kind: 'off', key: 'bossHeavyChance' } },
  { canonicalLabel: 'Chance de Ataque Pesado Mágico contra Chefes',       aliases: ['ataque pesado magico contra chefe', 'boss magic heavy'], target: { kind: 'off', key: 'bossHeavyChance' } },
  { canonicalLabel: 'Chance de Ataque Pesado Corpo a Corpo', aliases: ['chance de ataque pesado corpo a corpo', 'ataque pesado corpo a corpo', 'melee heavy attack chance'], target: { kind: 'off', key: 'heavyAttackChance' } },
  { canonicalLabel: 'Chance de Ataque Pesado à Distância',  aliases: ['chance de ataque pesado a distancia', 'ataque pesado a distancia', 'ranged heavy attack chance'], target: { kind: 'off', key: 'heavyAttackChance' } },
  { canonicalLabel: 'Chance de Ataque Pesado Mágico',       aliases: ['chance de ataque pesado magico', 'ataque pesado magico', 'magic heavy attack chance'], target: { kind: 'off', key: 'heavyAttackChance' } },
  { canonicalLabel: 'Chance de Ataque Pesado',              aliases: ['chance de ataque pesado', 'heavy attack chance'], target: { kind: 'allHeavy' } },

  // Dano Crítico / Pesado / Skill / Bônus / Espécie / Velocidade / CDR
  { canonicalLabel: 'Resistência a Dano Crítico',           aliases: ['resistencia a dano critico', 'critical damage resistance'] },
  { canonicalLabel: 'Dano Crítico',                         aliases: ['dano critico', 'critical damage'], target: { kind: 'off', key: 'critDmgPct' } },
  { canonicalLabel: 'Dano de Ataque Pesado',                aliases: ['dano de ataque pesado', 'heavy attack damage'], target: { kind: 'off', key: 'heavyAttackDmgComp' } },
  { canonicalLabel: 'Ampliação de Dano de Habilidade',      aliases: ['ampliacao de dano de habilidade', 'aumento de dano de habilidade', 'skill damage boost'], target: { kind: 'off', key: 'skillDmgBoost' } },
  { canonicalLabel: 'Bônus de Dano',                        aliases: ['bonus de dano', 'bonus damage'], target: { kind: 'off', key: 'bonusDmg' } },
  { canonicalLabel: 'Ampliação de Dano por Espécie',        aliases: ['ampliacao de dano por especie', 'ampliacao de dano contra', 'species damage boost'], target: { kind: 'off', key: 'speciesDmgBoost' } },
  { canonicalLabel: 'Velocidade de Ataque',                 aliases: ['velocidade de ataque', 'attack speed'], target: { kind: 'off', key: 'attackSpeedPct' } },
  { canonicalLabel: 'Velocidade de Recarga',                aliases: ['velocidade de recarga', 'cooldown speed'], target: { kind: 'off', key: 'cdrPct' } },

  // Defensivos
  { canonicalLabel: 'Vida Máxima',                          aliases: ['vida maxima', 'max health'], target: { kind: 'def', key: 'maxHealth' } },
  { canonicalLabel: 'Redução de Dano',                      aliases: ['reducao de dano', 'damage reduction'], target: { kind: 'def', key: 'damageReduction' } },
  { canonicalLabel: 'Resistência a Dano de Habilidade',     aliases: ['resistencia a dano de habilidade', 'skill damage resistance'], target: { kind: 'def', key: 'skillDamageResist' } },
  { canonicalLabel: 'Esquiva de Ataque Pesado Corpo a Corpo', aliases: ['esquiva de ataque pesado corpo a corpo', 'melee heavy attack evasion'], target: { kind: 'def', key: 'heavyEvasion' } },
  { canonicalLabel: 'Esquiva de Ataque Pesado',             aliases: ['esquiva de ataque pesado', 'heavy attack evasion'], target: { kind: 'def', key: 'heavyEvasion' } },
  { canonicalLabel: 'Esquiva Corpo a Corpo',                aliases: ['esquiva corpo a corpo', 'melee evasion'], target: { kind: 'def', key: 'meleeEvasion' } },
  { canonicalLabel: 'Esquiva à Distância',                  aliases: ['esquiva a distancia', 'ranged evasion'], target: { kind: 'def', key: 'rangedEvasion' } },
  { canonicalLabel: 'Esquiva Mágica',                       aliases: ['esquiva magica', 'magic evasion'], target: { kind: 'def', key: 'magicEvasion' } },
  { canonicalLabel: 'Tolerância Corpo a Corpo',             aliases: ['tolerancia corpo a corpo', 'melee endurance'], target: { kind: 'def', key: 'meleeEndurance' } },
  { canonicalLabel: 'Tolerância à Distância',               aliases: ['tolerancia a distancia', 'ranged endurance'], target: { kind: 'def', key: 'rangedEndurance' } },
  { canonicalLabel: 'Tolerância Mágica',                    aliases: ['tolerancia magica', 'magic endurance'], target: { kind: 'def', key: 'magicEndurance' } },

  // Utilitários preservados no mapa (mesmo sem impacto direto no DPS básico)
  { canonicalLabel: 'Ampliação de Dano Corpo a Corpo',      aliases: ['ampliacao de dano corpo a corpo', 'melee damage boost'] },
  { canonicalLabel: 'Ampliação de Dano à Distância',        aliases: ['ampliacao de dano a distancia', 'ranged damage boost'] },
  { canonicalLabel: 'Ampliação de Dano Mágico',             aliases: ['ampliacao de dano magico', 'magic damage boost'] },
  { canonicalLabel: 'Duração da Vantagem',                  aliases: ['duracao da vantagem', 'buff duration'] },
  { canonicalLabel: 'Velocidade de Movimento',              aliases: ['velocidade de movimento', 'movement speed'] },
  { canonicalLabel: 'Defesa Corpo a Corpo',                 aliases: ['defesa corpo a corpo', 'melee defense'] },
  { canonicalLabel: 'Defesa à Distância',                   aliases: ['defesa a distancia', 'ranged defense'] },
  { canonicalLabel: 'Defesa Mágica',                        aliases: ['defesa magica', 'magic defense'] },
  { canonicalLabel: 'Chance de Acerto Corpo a Corpo',       aliases: ['chance de acerto corpo a corpo', 'melee hit chance'] },
  { canonicalLabel: 'Chance de Imobilização',               aliases: ['chance de imobilizacao', 'bind chance'] },
  { canonicalLabel: 'Chance de Fraqueza',                   aliases: ['chance de fraqueza', 'weaken chance'] },
  { canonicalLabel: 'Resistência a Atordoamento',           aliases: ['resistencia a atordoamento', 'stun resistance'] },
  { canonicalLabel: 'Resistência a Colisão',                aliases: ['resistencia a colisao', 'collision resistance'] },
]

function norm(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s%.,+-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function parsePtNumber(raw: string): number | null {
  const cleaned = raw.trim().replace('%', '').replace(/\s+/g, '')
  if (!cleaned) return null
  // Trata "1.724" (milhar) vs "6,6" / "60.8" (decimal)
  let normalized = cleaned
  if (cleaned.includes(',') && cleaned.includes('.')) {
    normalized = cleaned.replace(/\./g, '').replace(',', '.')
  } else if (cleaned.includes(',')) {
    normalized = cleaned.replace(',', '.')
  }
  const n = Number(normalized)
  return Number.isFinite(n) ? n : null
}

function matchEffectRule(labelPart: string): EffectMapRule | null {
  const n = norm(labelPart)
  if (n.length < 4) return null
  for (const rule of EFFECT_RULES) {
    for (const alias of rule.aliases) {
      if (n.includes(alias)) return rule
    }
  }
  return null
}

const IGNORE_NODE_PATTERNS = [
  /^maestria/i,
  /^efeitos aplicados/i,
  /^trocar$/i,
  /^subir de nivel/i,
  /^habilidade de maestria geral/i,
  /^nivel de habilidade/i,
  /^adicionar pontos/i,
  /^remover pontos/i,
  /^maximizar pontos/i,
  /^redefinir pontos/i,
]

/**
 * Faz o parsing do texto OCR extraído do painel esquerdo da tela "Maestria de Armas".
 */
export function parseMasteryOcrText(rawText: string): ParsedMasteryPrint {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0)

  let weaponName = 'Arma'
  let masteryLevel: number | undefined
  let generalMasteryLevel: number | undefined
  const appliedEffects: Record<string, number> = {}
  const specialNodes: string[] = []

  // 1. Detectar arma nas primeiras linhas
  for (const line of lines.slice(0, 8)) {
    const n = norm(line)
    for (const w of KNOWN_WEAPONS) {
      if (w.aliases.some((a) => n === a || n.startsWith(a + ' ') || n.includes(a))) {
        weaponName = w.canonical
        break
      }
    }
    if (weaponName !== 'Arma') break
  }

  // 2. Nível de maestria (ex.: "Maestria 213/220") e Maestria Geral (ex.: "1.724")
  for (const line of lines) {
    const mLvl = line.match(/maestria\s*(\d{1,3})\s*\/\s*\d{2,3}/i)
    if (mLvl) masteryLevel = Number(mLvl[1])

    const mGen = line.match(/maestria\s+geral[^\d]*(\d[\d.,]*)/i)
    if (mGen) {
      const val = Number(mGen[1].replace(/[.,]/g, ''))
      if (Number.isFinite(val) && val > 0) generalMasteryLevel = val
    }
  }

  // 3. Efeitos Aplicados (linhas terminando com número: ex. "Velocidade de Ataque +6,6%", "Defesa Mágica -108")
  let inSpecialSection = false
  for (const line of lines) {
    const nLine = norm(line)
    if (IGNORE_NODE_PATTERNS.some((rx) => rx.test(nLine))) {
      if (/trocar|subir de nivel|habilidade de maestria geral/i.test(nLine)) {
        inSpecialSection = false
      }
      continue
    }

    // Tenta extrair "Texto ... Valor(%)" no final da linha
    const mEff = line.match(/^(.+?)\s+([+-]?\d+(?:[.,]\d+)?%?)$/)
    if (mEff) {
      const rawLabel = mEff[1].replace(/^[^A-Za-zÀ-ÿ]+/, '').trim()
      const val = parsePtNumber(mEff[2])
      if (val !== null && rawLabel.length >= 4) {
        const rule = matchEffectRule(rawLabel)
        const key = rule ? rule.canonicalLabel : rawLabel
        appliedEffects[key] = val
        continue
      }
    }

    // Se já encontramos efeitos ou estamos na zona de passivas especiais (linhas sem número no fim, 2+ letras)
    if (Object.keys(appliedEffects).length > 0 || inSpecialSection) {
      inSpecialSection = true
      const cleanedNode = line
        .replace(/^[^A-Za-zÀ-ÿ]+/, '')
        .replace(/[^A-Za-zÀ-ÿ0-9\s'-]+$/, '')
        .trim()
      const nClean = norm(cleanedNode)
      if (
        cleanedNode.length >= 5 &&
        cleanedNode.length <= 42 &&
        !/\d/.test(cleanedNode) &&
        !KNOWN_WEAPONS.some((w) => w.aliases.includes(nClean)) &&
        !IGNORE_NODE_PATTERNS.some((rx) => rx.test(nClean)) &&
        !specialNodes.includes(cleanedNode)
      ) {
        specialNodes.push(cleanedNode)
      }
    }
  }

  return {
    weaponName,
    masteryLevel,
    generalMasteryLevel,
    appliedEffects,
    specialNodes,
    rawText,
  }
}

/**
 * Converte a lista de armas de um preset de Maestria (Camada 1) nos totais estruturados
 * (attrs, offensive, defensive) compatíveis com o motor de camadas do personagem.
 */
export function aggregateMasteryWeapons(weapons: MasteryWeaponProfile[]): {
  attrs: Record<'STR' | 'DEX' | 'WIS' | 'PER' | 'CON', number>
  offensive: CharacterBaseOffensive
  defensive: CharacterBaseDefensive
} {
  const attrs: Record<'STR' | 'DEX' | 'WIS' | 'PER' | 'CON', number> = { STR: 0, DEX: 0, WIS: 0, PER: 0, CON: 0 }
  const offensive: CharacterBaseOffensive = { ...EMPTY_BASE_OFFENSIVE }
  const defensive: CharacterBaseDefensive = { ...EMPTY_BASE_DEFENSIVE }

  for (const w of weapons) {
    const official = resolveMasteryWeapon(w.weaponKey ?? w.weaponName)
    const hasTreePoints = w.nodeLevels && Object.values(w.nodeLevels).some((v) => v > 0)
    if (official && hasTreePoints) {
      const calc = computeMasteryStatsFromTree(official, w.nodeLevels!)
      for (const k of ['STR', 'DEX', 'WIS', 'PER', 'CON'] as const) attrs[k] += calc.attrs[k]
      for (const k of Object.keys(offensive) as Array<keyof CharacterBaseOffensive>) {
        offensive[k] = Number((offensive[k] + calc.offensive[k]).toFixed(3))
      }
      for (const k of Object.keys(defensive) as Array<keyof CharacterBaseDefensive>) {
        defensive[k] = Number((defensive[k] + calc.defensive[k]).toFixed(3))
      }
      continue
    }

    for (const [label, val] of Object.entries(w.appliedEffects)) {
      if (!Number.isFinite(val) || val === 0) continue
      const rule = matchEffectRule(label)
      if (!rule?.target) continue
      const t = rule.target
      if (t.kind === 'attr') {
        attrs[t.key] += val
      } else if (t.kind === 'baseDmgBoth') {
        offensive.minWeaponDmg = Number((offensive.minWeaponDmg + val).toFixed(2))
        offensive.maxWeaponDmg = Number((offensive.maxWeaponDmg + val).toFixed(2))
      } else if (t.kind === 'off') {
        offensive[t.key] = Number((offensive[t.key] + val).toFixed(2))
      } else if (t.kind === 'def') {
        defensive[t.key] = Number((defensive[t.key] + val).toFixed(2))
      } else if (t.kind === 'allCrit') {
        offensive.critHitChance = Number((offensive.critHitChance + val).toFixed(2))
      } else if (t.kind === 'allHeavy') {
        offensive.heavyAttackChance = Number((offensive.heavyAttackChance + val).toFixed(2))
      } else if (t.kind === 'allEvasion') {
        defensive.meleeEvasion += val
        defensive.rangedEvasion += val
        defensive.magicEvasion += val
      } else if (t.kind === 'allEndurance') {
        defensive.meleeEndurance += val
        defensive.rangedEndurance += val
        defensive.magicEndurance += val
      }
    }
  }

  return { attrs, offensive, defensive }
}

/**
 * Recorta a coluna esquerda do print da tela de Maestria (onde ficam Nome da Arma,
 * Efeitos Aplicados, Passivas Especiais e Maestria Geral), amplia 2x e aumenta contraste
 * para maximizar a precisão do Tesseract.js no browser/Electron.
 */
export async function preprocessMasteryScreenshot(imageBlob: Blob): Promise<string> {
  const bitmap = await createImageBitmap(imageBlob)
  const w = bitmap.width
  const h = bitmap.height

  // Se o usuário mandou tela cheia (aspecto > 1.1), recorta o painel esquerdo (x: 5%..29%, y: 6%..96%).
  // Se já mandou um recorte focado no painel, usa a imagem inteira.
  const isFullScreen = w / Math.max(1, h) > 1.1
  const sx = isFullScreen ? Math.round(w * 0.055) : 0
  const sy = isFullScreen ? Math.round(h * 0.065) : 0
  const sw = isFullScreen ? Math.round(w * 0.235) : w
  const sh = isFullScreen ? Math.round(h * 0.895) : h

  const scale = 2
  const canvas = document.createElement('canvas')
  canvas.width = sw * scale
  canvas.height = sh * scale
  const ctx = canvas.getContext('2d')!
  ctx.imageSmoothingEnabled = true
  ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height)

  // Converte para escala de cinza invertida (texto preto sobre fundo branco) com alto contraste
  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height)
  const data = imgData.data
  for (let i = 0; i < data.length; i += 4) {
    const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]
    const inv = Math.max(0, Math.min(255, Math.round(255 - (lum - 45) * 1.9)))
    data[i] = inv
    data[i + 1] = inv
    data[i + 2] = inv
  }
  ctx.putImageData(imgData, 0, 0)
  bitmap.close()
  return canvas.toDataURL('image/png')
}

/**
 * Executa OCR local (Tesseract.js) em um print de Maestria e retorna os dados estruturados.
 */
export async function readMasteryPrint(
  imageBlob: Blob,
  onProgress?: (pct: number) => void,
): Promise<ParsedMasteryPrint> {
  const dataUrl = await preprocessMasteryScreenshot(imageBlob)
  const { createWorker } = await import('tesseract.js')
  const worker = await createWorker('por', 1, {
    logger: (m) => {
      if (m.status === 'recognizing text' && typeof m.progress === 'number') {
        onProgress?.(Math.round(m.progress * 100))
      }
    },
  })
  try {
    const { data } = await worker.recognize(dataUrl)
    return parseMasteryOcrText(data.text ?? '')
  } finally {
    await worker.terminate()
  }
}

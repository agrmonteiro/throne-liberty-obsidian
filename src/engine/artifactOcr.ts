import { EMPTY_BASE_DEFENSIVE, EMPTY_BASE_OFFENSIVE } from './characterLayers'
import type { CharacterBaseDefensive, CharacterBaseOffensive } from './types'

export interface ParsedArtifactPrint {
  presetName?: string
  setName?: string
  artifactStats: Record<string, number>
  setBonuses: Record<string, number>
  stoneSkills: string[]
  rawLeftText: string
  rawSetText: string
}

interface StatMapRule {
  canonicalLabel: string
  aliases: string[]
  target?:
    | { kind: 'attr'; key: 'STR' | 'DEX' | 'WIS' | 'PER' | 'CON' }
    | { kind: 'off'; key: keyof CharacterBaseOffensive }
    | { kind: 'def'; key: keyof CharacterBaseDefensive }
    | { kind: 'baseDmgBoth' }
    | { kind: 'allEvasion' }
    | { kind: 'allEndurance' }
}

const ARTIFACT_STAT_RULES: StatMapRule[] = [
  { canonicalLabel: 'Força',     aliases: ['forca', 'strength'],  target: { kind: 'attr', key: 'STR' } },
  { canonicalLabel: 'Destreza',  aliases: ['destreza', 'dexterity'], target: { kind: 'attr', key: 'DEX' } },
  { canonicalLabel: 'Sabedoria', aliases: ['sabedoria', 'wisdom'], target: { kind: 'attr', key: 'WIS' } },
  { canonicalLabel: 'Percepção', aliases: ['percepcao', 'perception'], target: { kind: 'attr', key: 'PER' } },
  { canonicalLabel: 'Fortaleza', aliases: ['fortaleza', 'fortitude'], target: { kind: 'attr', key: 'CON' } },

  { canonicalLabel: 'Dano Base',   aliases: ['dano base', 'base damage'], target: { kind: 'baseDmgBoth' } },
  { canonicalLabel: 'Dano Máx.',   aliases: ['dano max', 'dano maximo', 'max damage'], target: { kind: 'off', key: 'maxWeaponDmg' } },
  { canonicalLabel: 'Dano Mín.',   aliases: ['dano min', 'dano minimo', 'min damage'], target: { kind: 'off', key: 'minWeaponDmg' } },

  // Crítico
  { canonicalLabel: 'Chance de Acerto Crítico Corpo a Corpo', aliases: ['acerto critico corpo a corpo', 'melee critical hit chance'], target: { kind: 'off', key: 'critHitChance' } },
  { canonicalLabel: 'Chance de Acerto Crítico à Distância',  aliases: ['acerto critico a distancia', 'ranged critical hit chance'], target: { kind: 'off', key: 'critHitChance' } },
  { canonicalLabel: 'Chance de Acerto Crítico Mágico',       aliases: ['acerto critico magico', 'magic critical hit chance'], target: { kind: 'off', key: 'critHitChance' } },
  { canonicalLabel: 'Chance de Acerto Crítico',              aliases: ['chance de acerto critico', 'critical hit chance'], target: { kind: 'off', key: 'critHitChance' } },
  { canonicalLabel: 'Dano Crítico',                          aliases: ['dano critico', 'critical damage'], target: { kind: 'off', key: 'critDmgPct' } },

  // Ataque Pesado
  { canonicalLabel: 'Chance de Ataque Pesado Corpo a Corpo', aliases: ['ataque pesado corpo a corpo', 'melee heavy attack chance'], target: { kind: 'off', key: 'heavyAttackChance' } },
  { canonicalLabel: 'Chance de Ataque Pesado à Distância',  aliases: ['ataque pesado a distancia', 'ranged heavy attack chance'], target: { kind: 'off', key: 'heavyAttackChance' } },
  { canonicalLabel: 'Chance de Ataque Pesado Mágico',       aliases: ['ataque pesado magico', 'magic heavy attack chance'], target: { kind: 'off', key: 'heavyAttackChance' } },
  { canonicalLabel: 'Chance de Ataque Pesado',              aliases: ['chance de ataque pesado', 'heavy attack chance'], target: { kind: 'off', key: 'heavyAttackChance' } },
  { canonicalLabel: 'Dano de Ataque Pesado',                aliases: ['dano de ataque pesado', 'heavy attack damage'], target: { kind: 'off', key: 'heavyAttackDmgComp' } },

  // Outros ofensivos
  { canonicalLabel: 'Ampliação de Dano de Habilidade',      aliases: ['ampliacao de dano de habilidade', 'skill damage boost'], target: { kind: 'off', key: 'skillDmgBoost' } },
  { canonicalLabel: 'Bônus de Dano',                        aliases: ['bonus de dano', 'bonus damage'], target: { kind: 'off', key: 'bonusDmg' } },
  { canonicalLabel: 'Ampliação de Dano contra Construtos',  aliases: ['ampliacao de dano contra construtos'] },
  { canonicalLabel: 'Ampliação de Dano contra Demônios',    aliases: ['ampliacao de dano contra demonios'] },
  { canonicalLabel: 'Ampliação de Dano contra Humanoides',  aliases: ['ampliacao de dano contra humanoides'] },
  { canonicalLabel: 'Ampliação de Dano contra Mortos-vivos', aliases: ['ampliacao de dano contra mortos'] },
  { canonicalLabel: 'Ampliação de Dano contra Selvagens',   aliases: ['ampliacao de dano contra selvagens'] },
  { canonicalLabel: 'Ampliação de Dano por Espécie',        aliases: ['ampliacao de dano por especie', 'species damage boost'], target: { kind: 'off', key: 'speciesDmgBoost' } },
  { canonicalLabel: 'Velocidade de Ataque',                 aliases: ['velocidade de ataque', 'attack speed'], target: { kind: 'off', key: 'attackSpeedPct' } },
  { canonicalLabel: 'Velocidade de Recarga',                aliases: ['velocidade de recarga', 'cooldown speed'], target: { kind: 'off', key: 'cdrPct' } },

  // Defensivos
  { canonicalLabel: 'Vida Máxima',                          aliases: ['vida maxima', 'max health'], target: { kind: 'def', key: 'maxHealth' } },
  { canonicalLabel: 'Redução de Dano',                      aliases: ['reducao de dano', 'damage reduction'], target: { kind: 'def', key: 'damageReduction' } },
  { canonicalLabel: 'Resistência a Dano de Habilidade',     aliases: ['resistencia a dano de habilidade', 'skill damage resistance'], target: { kind: 'def', key: 'skillDamageResist' } },
  { canonicalLabel: 'Esquiva de Ataque Pesado',             aliases: ['esquiva de ataque pesado', 'heavy attack evasion'], target: { kind: 'def', key: 'heavyEvasion' } },
  { canonicalLabel: 'Esquiva Corpo a Corpo',                aliases: ['esquiva corpo a corpo', 'melee evasion'], target: { kind: 'def', key: 'meleeEvasion' } },
  { canonicalLabel: 'Esquiva à Distância',                  aliases: ['esquiva a distancia', 'ranged evasion'], target: { kind: 'def', key: 'rangedEvasion' } },
  { canonicalLabel: 'Esquiva Mágica',                       aliases: ['esquiva magica', 'magic evasion'], target: { kind: 'def', key: 'magicEvasion' } },
  { canonicalLabel: 'Esquiva',                              aliases: ['esquiva', 'evasion'], target: { kind: 'allEvasion' } },
  { canonicalLabel: 'Tolerância Corpo a Corpo',             aliases: ['tolerancia corpo a corpo', 'melee endurance'], target: { kind: 'def', key: 'meleeEndurance' } },
  { canonicalLabel: 'Tolerância à Distância',               aliases: ['tolerancia a distancia', 'ranged endurance'], target: { kind: 'def', key: 'rangedEndurance' } },
  { canonicalLabel: 'Tolerância Mágica',                    aliases: ['tolerancia magica', 'magic endurance'], target: { kind: 'def', key: 'magicEndurance' } },
  { canonicalLabel: 'Tolerância',                           aliases: ['tolerancia', 'endurance'], target: { kind: 'allEndurance' } },

  // Utilitários preservados
  { canonicalLabel: 'Defesa',                               aliases: ['defesa'] },
  { canonicalLabel: 'Regeneração de Vida',                  aliases: ['regeneracao de vida'] },
  { canonicalLabel: 'Regeneração de Mana',                  aliases: ['regeneracao de mana'] },
  { canonicalLabel: 'Resistência a Atordoamento',           aliases: ['resistencia a atordoamento'] },
  { canonicalLabel: 'Resistência a Silêncio',               aliases: ['resistencia a silencio'] },
  { canonicalLabel: 'Resistência a Fraqueza',               aliases: ['resistencia a fraqueza'] },
  { canonicalLabel: 'Resistência a Dano contra Selvagens',  aliases: ['resistencia a dano contra selvagens'] },
  { canonicalLabel: 'Chance de Sono',                       aliases: ['chance de sono'] },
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
  let normalized = cleaned
  // "1.600" (milhar brasileiro) vs "6,6" (decimal)
  if (/^[+-]?\d{1,3}(\.\d{3})+$/.test(cleaned)) {
    normalized = cleaned.replace(/\./g, '')
  } else if (cleaned.includes(',') && cleaned.includes('.')) {
    normalized = cleaned.replace(/\./g, '').replace(',', '.')
  } else if (cleaned.includes(',')) {
    normalized = cleaned.replace(',', '.')
  }
  const n = Number(normalized)
  return Number.isFinite(n) ? n : null
}

function matchStatRule(labelPart: string): StatMapRule | null {
  const n = norm(labelPart)
  if (n.length < 4) return null
  for (const r of ARTIFACT_STAT_RULES) {
    if (r.aliases.some((a) => n.includes(a))) return r
  }
  return null
}

export function parseArtifactLeftSummaryText(rawText: string): Record<string, number> {
  const out: Record<string, number> = {}
  for (const line of rawText.split(/\r?\n/)) {
    const clean = line.trim()
    if (!clean) continue
    const m = clean.match(/^(.+?)\s+([+-]?\d+(?:[.,]\d+)?%?)$/)
    if (!m) continue
    const rawLabel = m[1].replace(/^[^A-Za-zÀ-ÿ]+/, '').trim()
    const val = parsePtNumber(m[2])
    if (val === null || rawLabel.length < 4) continue
    const rule = matchStatRule(rawLabel)
    const key = rule ? rule.canonicalLabel : rawLabel
    out[key] = val
  }
  return out
}

export function parseArtifactSetBonusText(rawText: string): {
  setName?: string
  setBonuses: Record<string, number>
} {
  let setName: string | undefined
  const setBonuses: Record<string, number> = {}

  for (const rawLine of rawText.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line) continue

    // Cabeçalho do conjunto: ex. "Arauto do Caos (6/6)"
    if (!setName && /\(\s*[246]\s*\/\s*6\s*\)/.test(line)) {
      setName = line.replace(/^[^A-Za-zÀ-ÿ]+/, '').trim()
      continue
    }

    // Linhas de bônus: ex. "• (2) Chance de Acerto Crítico 100", "• (4) Dano Crítico +9%"
    const stripped = line.replace(/^[^A-Za-zÀ-ÿ(]*\(\s*[246]\s*\)\s*/, '').replace(/^[^A-Za-zÀ-ÿ]+/, '').trim()
    const m = stripped.match(/^(.+?)\s+([+-]?\d+(?:[.,]\d+)?%?)$/)
    if (!m) continue
    const rawLabel = m[1].trim()
    const val = parsePtNumber(m[2])
    if (val === null || rawLabel.length < 4) continue
    const rule = matchStatRule(rawLabel)
    const key = rule ? rule.canonicalLabel : rawLabel
    setBonuses[key] = Number(((setBonuses[key] ?? 0) + val).toFixed(2))
  }

  return { setName, setBonuses }
}

/**
 * Soma artifactStats (Setor A) + setBonuses (Setor B) em attrs / offensive / defensive para a Camada 2.
 */
export function aggregateArtifactLayer(
  artifactStats: Record<string, number>,
  setBonuses: Record<string, number>,
  attackType: 'melee' | 'ranged' | 'magic' = 'melee',
): {
  attrs: Record<'STR' | 'DEX' | 'WIS' | 'PER' | 'CON', number>
  offensive: CharacterBaseOffensive
  defensive: CharacterBaseDefensive
} {
  const attrs: Record<'STR' | 'DEX' | 'WIS' | 'PER' | 'CON', number> = { STR: 0, DEX: 0, WIS: 0, PER: 0, CON: 0 }
  const offensive: CharacterBaseOffensive = { ...EMPTY_BASE_OFFENSIVE }
  const defensive: CharacterBaseDefensive = { ...EMPTY_BASE_DEFENSIVE }

  const applyMap = (map: Record<string, number>) => {
    for (const [label, val] of Object.entries(map)) {
      if (!Number.isFinite(val) || val === 0) continue
      const nl = norm(label)
      // Filtra Crítico / Heavy específicos de outra família ofensiva
      if (attackType === 'melee' && (nl.includes('magico') || nl.includes('a distancia')) && (nl.includes('critico') || nl.includes('ataque pesado'))) {
        continue
      }
      if (attackType === 'ranged' && (nl.includes('magico') || nl.includes('corpo a corpo')) && (nl.includes('critico') || nl.includes('ataque pesado'))) {
        continue
      }
      if (attackType === 'magic' && (nl.includes('corpo a corpo') || nl.includes('a distancia')) && (nl.includes('critico') || nl.includes('ataque pesado'))) {
        continue
      }
      const rule = matchStatRule(label)
      if (!rule?.target) continue
      const t = rule.target
      if (t.kind === 'attr') attrs[t.key] += val
      else if (t.kind === 'baseDmgBoth') {
        offensive.minWeaponDmg = Number((offensive.minWeaponDmg + val).toFixed(2))
        offensive.maxWeaponDmg = Number((offensive.maxWeaponDmg + val).toFixed(2))
      } else if (t.kind === 'off') {
        offensive[t.key] = Number((offensive[t.key] + val).toFixed(2))
      } else if (t.kind === 'def') {
        defensive[t.key] = Number((defensive[t.key] + val).toFixed(2))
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

  applyMap(artifactStats)
  applyMap(setBonuses)

  return { attrs, offensive, defensive }
}

async function cropAndInvert(
  bitmap: ImageBitmap,
  x0Pct: number,
  y0Pct: number,
  x1Pct: number,
  y1Pct: number,
): Promise<string> {
  const sx = Math.round(bitmap.width * x0Pct)
  const sy = Math.round(bitmap.height * y0Pct)
  const sw = Math.max(10, Math.round(bitmap.width * (x1Pct - x0Pct)))
  const sh = Math.max(10, Math.round(bitmap.height * (y1Pct - y0Pct)))
  const scale = 2
  const canvas = document.createElement('canvas')
  canvas.width = sw * scale
  canvas.height = sh * scale
  const ctx = canvas.getContext('2d')!
  ctx.imageSmoothingEnabled = true
  ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height)

  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height)
  const d = imgData.data
  for (let i = 0; i < d.length; i += 4) {
    const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]
    const inv = Math.max(0, Math.min(255, Math.round(255 - (lum - 42) * 1.95)))
    d[i] = inv
    d[i + 1] = inv
    d[i + 2] = inv
  }
  ctx.putImageData(imgData, 0, 0)
  return canvas.toDataURL('image/png')
}

/**
 * Leitor de print setorizado da tela "Artefato":
 * - Setor A (x: 4.5%..26.5%, y: 39%..78%): Resumo total dos 6 artefatos equipados
 * - Setor B (x: 26.8%..49.2%, y: 39%..70%): Bônus de Conjunto ativo (2/4/6)
 * - Setor C (x: 19%..33%, y: 34.5%..38.5%): Nome do Preset de Artefato
 */
export async function readArtifactPrint(
  imageBlob: Blob,
  onProgress?: (label: string, pct: number) => void,
): Promise<ParsedArtifactPrint> {
  const bitmap = await createImageBitmap(imageBlob)
  try {
    const leftUrl = await cropAndInvert(bitmap, 0.045, 0.39, 0.265, 0.78)
    const setUrl = await cropAndInvert(bitmap, 0.268, 0.39, 0.492, 0.70)
    const presetUrl = await cropAndInvert(bitmap, 0.19, 0.345, 0.33, 0.385)

    const { createWorker } = await import('tesseract.js')
    const worker = await createWorker('por', 1, {
      logger: (m) => {
        if (m.status === 'recognizing text' && typeof m.progress === 'number') {
          onProgress?.('Lendo Artefatos...', Math.round(m.progress * 100))
        }
      },
    })
    try {
      onProgress?.('Lendo Setor A (Resumo dos 6 Artefatos)...', 15)
      const leftRes = await worker.recognize(leftUrl)
      onProgress?.('Lendo Setor B (Bônus de Conjunto)...', 65)
      const setRes = await worker.recognize(setUrl)
      onProgress?.('Lendo nome do preset...', 90)
      const presetRes = await worker.recognize(presetUrl)

      const rawLeftText = leftRes.data.text ?? ''
      const rawSetText = setRes.data.text ?? ''
      const presetName = (presetRes.data.text ?? '').replace(/[^A-Za-zÀ-ÿ0-9\s_-]/g, '').trim() || undefined

      const artifactStats = parseArtifactLeftSummaryText(rawLeftText)
      const { setName, setBonuses } = parseArtifactSetBonusText(rawSetText)

      return {
        presetName,
        setName,
        artifactStats,
        setBonuses,
        stoneSkills: [],
        rawLeftText,
        rawSetText,
      }
    } finally {
      await worker.terminate()
    }
  } finally {
    bitmap.close()
  }
}

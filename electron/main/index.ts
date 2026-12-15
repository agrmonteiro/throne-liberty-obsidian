import { app, shell, BrowserWindow, ipcMain, dialog, nativeImage } from 'electron'
import { join } from 'path'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import electronUpdaterPkg from 'electron-updater'
const { autoUpdater } = electronUpdaterPkg
import fs from 'fs'
import path from 'path'
import { pathToFileURL } from 'url'
import { spawn, execSync } from 'child_process'
import { createWorker } from 'tesseract.js'
import { listGameWindows, focusGameWindow, captureGameWindow, recognizeGameCapture } from './gameWindow'
import { registerOverlay } from './overlay'
import { checkCaptureEnvironment, openNpcapDownloadPage } from './systemCheck'
import { readCachedHotData, syncHotDataFromRemote } from './hotDataSync'
import {
  getMcpOverviewStatus,
  connectMcpClient,
  disconnectMcpClient,
  testMcpServer,
  autoStartMcpBridgeIfEnabled,
  stopMcpHttpBridge,
  type McpClientId,
} from './mcpManager'

// ─── Data directory (AppData/Roaming/Tier2 Command Lab/data) ──────────────────
const DATA_DIR = path.join(app.getPath('userData'), 'data')

ipcMain.handle('system:check-environment', () => checkCaptureEnvironment())
ipcMain.handle('system:open-npcap-download', () => openNpcapDownloadPage())
ipcMain.handle('mcp:status', () => getMcpOverviewStatus())
ipcMain.handle('mcp:connect', (_e, clientId: McpClientId) => connectMcpClient(clientId))
ipcMain.handle('mcp:disconnect', (_e, clientId: McpClientId) => disconnectMcpClient(clientId))
ipcMain.handle('mcp:test', () => testMcpServer())
ipcMain.handle('hotdata:get', () => readCachedHotData(DATA_DIR))
ipcMain.handle('hotdata:sync', () => syncHotDataFromRemote(DATA_DIR))

ipcMain.handle('combat-lab:list-windows', () => listGameWindows())
ipcMain.handle('combat-lab:capture-window', async (event, sourceId: string) => {
  const owner = BrowserWindow.fromWebContents(event.sender)
  const wasVisible = owner?.isVisible() ?? false
  if (wasVisible) {
    owner!.hide()
    await focusGameWindow(sourceId)
    await new Promise(resolve => setTimeout(resolve, 450))
  }
  try { return await captureGameWindow(sourceId, DATA_DIR) }
  finally {
    if (wasVisible && owner && !owner.isDestroyed()) { owner.show(); owner.focus() }
  }
})
ipcMain.handle('combat-lab:ocr-capture', (_event, imagePath: string, area?: { x: number; y: number; width: number; height: number }) => recognizeGameCapture(imagePath, DATA_DIR, area))
ipcMain.handle('combat-lab:pick-video', async () => {
  const result = await dialog.showOpenDialog({ title: 'Vídeo da build', properties: ['openFile'], filters: [{ name: 'Vídeo', extensions: ['mp4', 'webm', 'mov', 'm4v'] }] })
  if (result.canceled || !result.filePaths[0]) return null
  const filePath = result.filePaths[0]
  return { name: path.basename(filePath), url: pathToFileURL(filePath).href, size: fs.statSync(filePath).size }
})
ipcMain.handle('combat-lab:save-frame', (_event, dataUrl: string, videoName: string, atSec: number) => {
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/png;base64,') || dataUrl.length > 30_000_000) throw new Error('Quadro de vídeo inválido ou muito grande.')
  if (!Number.isFinite(atSec) || atSec < 0 || atSec > 86400) throw new Error('Tempo de vídeo inválido.')
  const png = Buffer.from(dataUrl.slice('data:image/png;base64,'.length), 'base64')
  const image = nativeImage.createFromBuffer(png)
  if (image.isEmpty() || image.getSize().width < 500 || image.getSize().height < 300) throw new Error('Quadro do vídeo está vazio.')
  const dir = path.join(DATA_DIR, 'combat-lab-captures')
  fs.mkdirSync(dir, { recursive: true })
  const imagePath = path.join(dir, `video_${Date.now()}.png`)
  fs.writeFileSync(imagePath, png)
  const { width, height } = image.getSize()
  const rect = { left: 0, top: 0, right: width, bottom: height }
  return { sourceId: 'video', title: `${path.basename(videoName)} · ${atSec.toFixed(1)} s`, videoName: path.basename(videoName), videoAtSec: atSec, imageDataUrl: dataUrl, imagePath, width, height, bounds: { ...rect, pid: 0, process: 'video' }, imageBounds: rect }
})

type OcrWord = {
  text: string
  bbox: { x0: number; y0: number; x1: number; y1: number }
}

type OcrArea = {
  left: number
  top: number
  width: number
  height: number
}

const OCR_BASE_PANEL_OPEN = '[OCR_BASE_PANEL]'
const OCR_BASE_PANEL_CLOSE = '[/OCR_BASE_PANEL]'
const OCR_BOSS_PANEL_OPEN = '[OCR_BOSS_PANEL]'
const OCR_BOSS_PANEL_CLOSE = '[/OCR_BOSS_PANEL]'
const BASE_DATA_AREA: OcrArea = { left: 0.20, top: 0.17, width: 0.39, height: 0.75 }
const BOSS_DATA_AREA: OcrArea = { left: 0.59, top: 0.20, width: 0.35, height: 0.72 }

function normalizeOcrText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
}

function hasBossPanelContext(value: string): boolean {
  const normalized = normalizeOcrText(value)
  return /\b(?:boss|chef(?:e|es)?)\b/.test(normalized)
    && /(chance|acerto|ataque pesado|tolerancia|esquiva|bonus de dano|reducao de dano)/.test(normalized)
}

function appendOcrPanel(text: string, openMarker: string, closeMarker: string, panelText: string): string {
  return panelText.trim() ? `${text}\n${openMarker}\n${panelText}\n${closeMarker}` : text
}

function ocrAreaRectangle(imageWidth: number, imageHeight: number, area: OcrArea): { left: number; top: number; width: number; height: number } {
  return {
    left: Math.round(imageWidth * area.left),
    top: Math.round(imageHeight * area.top),
    width: Math.round(imageWidth * area.width),
    height: Math.round(imageHeight * area.height),
  }
}

function textInsideOcrArea(words: OcrWord[] | null | undefined, imageWidth: number, imageHeight: number, area: OcrArea): string {
  const rectangle = ocrAreaRectangle(imageWidth, imageHeight, area)
  const right = rectangle.left + rectangle.width
  const bottom = rectangle.top + rectangle.height
  return (words ?? [])
    .filter((word) => {
      const centerX = (word.bbox.x0 + word.bbox.x1) / 2
      const centerY = (word.bbox.y0 + word.bbox.y1) / 2
      return centerX >= rectangle.left && centerX <= right && centerY >= rectangle.top && centerY <= bottom
    })
    .sort((left, rightWord) => left.bbox.y0 - rightWord.bbox.y0 || left.bbox.x0 - rightWord.bbox.x0)
    .map((word) => word.text)
    .join(' ')
}

const ATTRIBUTE_PANEL_ROWS = [
  { label: 'Força', position: 0.428 },
  { label: 'Destreza', position: 0.509 },
  { label: 'Sabedoria', position: 0.589 },
  { label: 'Percepção', position: 0.67 },
  { label: 'Fortaleza', position: 0.75 },
]

function collectAttributePanelValues(
  words: OcrWord[] | null | undefined,
  imageWidth: number,
  imageHeight: number,
  values: Map<string, number>,
): void {
  for (const word of words ?? []) {
    const value = Number(word.text.replace(/\D/g, ''))
    const centerY = (word.bbox.y0 + word.bbox.y1) / 2
    const insideValueColumn = word.bbox.x0 >= imageWidth * 0.19 && word.bbox.x1 <= imageWidth * 0.25
    if (!insideValueColumn || !Number.isInteger(value) || value < 1 || value > 300) continue

    const closestRow = ATTRIBUTE_PANEL_ROWS
      .map((row) => ({ row, distance: Math.abs(centerY - imageHeight * row.position) }))
      .sort((left, right) => left.distance - right.distance)[0]
    if (closestRow && closestRow.distance <= imageHeight * 0.045) {
      values.set(closestRow.row.label, value)
    }
  }
}

function parseOcrInteger(value: string): number {
  const compact = value.replace(/[^\d.,]/g, '')
  if (!compact) return 0
  const separator = Math.max(compact.lastIndexOf(','), compact.lastIndexOf('.'))
  if (separator === -1) return Number(compact) || 0

  const before = compact.slice(0, separator).replace(/[.,]/g, '')
  const after = compact.slice(separator + 1).replace(/[.,]/g, '')
  return Number(`${before}${after}`) || 0
}

function collectPrimaryWeaponDamage(words: OcrWord[] | null | undefined): [number, number] | undefined {
  const primaryWord = (words ?? []).find((word) => word.text.normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .startsWith('principal'))
  if (!primaryWord) return undefined

  const primaryCenterY = (primaryWord.bbox.y0 + primaryWord.bbox.y1) / 2
  const lineText = (words ?? [])
    .filter((word) => (
      word.bbox.x0 >= primaryWord.bbox.x0
      && word.bbox.x0 <= primaryWord.bbox.x0 + 600
      && Math.abs(((word.bbox.y0 + word.bbox.y1) / 2) - primaryCenterY) <= 18
    ))
    .sort((left, right) => left.bbox.x0 - right.bbox.x0)
    .map((word) => word.text)
    .join(' ')
  const values = lineText.match(/\d+(?:[.,]\d+)?/g)?.map(parseOcrInteger) ?? []
  if (values.length < 2) return undefined

  const [minDamage, maxDamage] = values.slice(-2)
  return minDamage > 0 && maxDamage >= minDamage ? [minDamage, maxDamage] : undefined
}

// ─── Data migration (Throne & Liberty → Tier2 Command Lab) ────────────────────
function migrateOldDataDir(): { files: string[] } | null {
  const oldDir   = path.join(app.getPath('appData'), 'throne-liberty', 'data')
  const flagFile = path.join(DATA_DIR, '.migrated-from-throne')
  // Flag prevents re-running even if DATA_DIR already existed from beta.7/beta.8
  if (!fs.existsSync(oldDir) || fs.existsSync(flagFile)) return null
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true })
    const migrated: string[] = []
    for (const file of fs.readdirSync(oldDir)) {
      const src  = path.join(oldDir, file)
      const dest = path.join(DATA_DIR, file)
      if (fs.statSync(src).isFile()) {
        fs.copyFileSync(src, dest)
        migrated.push(file)
        console.log(`[migration] Migrated: ${file}`)
      }
    }
    fs.writeFileSync(flagFile, new Date().toISOString(), 'utf-8')
    console.log('[migration] Data migrated from Throne & Liberty → Tier2 Command Lab')
    return { files: migrated }
  } catch (err) {
    console.error('[migration] Migration failed:', err)
    return null
  }
}

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true })
  }
  // Initialize empty files if they don't exist
  const defaults: Record<string, unknown> = {
    'builds.json': {},
    'settings.json': { theme: 'obsidian', port: 8501 },
  }
  for (const [file, defaultVal] of Object.entries(defaults)) {
    const filePath = path.join(DATA_DIR, file)
    if (!fs.existsSync(filePath)) {
      fs.writeFileSync(filePath, JSON.stringify(defaultVal, null, 2), 'utf-8')
    }
  }
}

// ─── Security helpers ─────────────────────────────────────────────────────────

/**
 * Resolve `filePath` and assert it is inside `baseDir`.
 * Throws if the resolved path escapes the base (path traversal guard).
 */
function assertInsideDir(baseDir: string, filePath: string): string {
  const resolvedBase = path.resolve(baseDir)
  const resolvedFile = path.resolve(filePath)
  if (!resolvedFile.startsWith(resolvedBase + path.sep) && resolvedFile !== resolvedBase) {
    throw new Error(`Acesso negado: caminho fora do diretório autorizado.`)
  }
  return resolvedFile
}

/**
 * Read the saved combat-log folder from settings (main-process side, no renderer input).
 */
function getSavedCombatLogFolder(): string | null {
  try {
    const settingsPath = path.join(DATA_DIR, 'settings.json')
    if (!fs.existsSync(settingsPath)) return null
    const settings = JSON.parse(fs.readFileSync(settingsPath, 'utf-8'))
    return typeof settings.combatLogFolder === 'string' ? settings.combatLogFolder : null
  } catch {
    return null
  }
}

/**
 * Sanitize a filename: reject anything with path separators or '..'
 */
function sanitizeDataFilename(filename: string): string {
  if (!filename || /[/\\]|\.\./.test(filename)) {
    throw new Error(`Nome de arquivo inválido: "${filename}"`)
  }
  return filename
}

// ─── IPC Handlers ─────────────────────────────────────────────────────────────

// Read a JSON file from data dir
ipcMain.handle('data:read', (_event, filename: string) => {
  try {
    const safe = sanitizeDataFilename(filename)
    const filePath = path.join(DATA_DIR, safe)
    if (!fs.existsSync(filePath)) return null
    const raw = fs.readFileSync(filePath, 'utf-8')
    return JSON.parse(raw)
  } catch (err) {
    console.error('data:read error', err)
    return null
  }
})

// Write a JSON file to data dir
ipcMain.handle('data:write', (_event, filename: string, data: unknown) => {
  try {
    const safe = sanitizeDataFilename(filename)
    // SEC-03: validate payload structure for known files
    if (safe === 'builds.json') {
      if (typeof data !== 'object' || data === null || Array.isArray(data)) {
        return { ok: false, error: 'Payload inválido para builds.json' }
      }
    }
    const filePath = path.join(DATA_DIR, safe)
    const tmp = filePath + '.tmp'
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf-8')
    fs.renameSync(tmp, filePath)
    return { ok: true }
  } catch (err) {
    console.error('data:write error', err)
    // SEC-04: never expose internal error details to renderer
    return { ok: false, error: 'Erro ao salvar arquivo — tente novamente' }
  }
})

// Import builds from a user-selected JSON file
ipcMain.handle('data:import-file', async () => {
  const result = await dialog.showOpenDialog({
    title: 'Importar Build (JSON)',
    filters: [{ name: 'JSON', extensions: ['json'] }],
    properties: ['openFile'],
  })
  if (result.canceled || result.filePaths.length === 0) return null
  try {
    const raw = fs.readFileSync(result.filePaths[0], 'utf-8')
    return JSON.parse(raw)
  } catch {
    return null
  }
})

ipcMain.handle('builds:ocr-import', async (event) => {
  const win = BrowserWindow.fromWebContents(event.sender)
  const result = await dialog.showOpenDialog(win ?? undefined, {
    title: 'Selecionar prints da build',
    filters: [{ name: 'Imagens', extensions: ['png', 'jpg', 'jpeg', 'webp', 'bmp'] }],
    properties: ['openFile', 'multiSelections'],
  })
  if (result.canceled || result.filePaths.length === 0) return null

  try {
    const total = result.filePaths.length
    let activeIndex = 0
    let activeFileName = ''
    const sendProgress = (status: string, fraction = 0, foundFields: string[] = []) => {
      if (event.sender.isDestroyed()) return
      const normalizedFraction = Math.max(0, Math.min(1, fraction))
      event.sender.send('builds:ocr-progress', {
        current: activeIndex,
        total,
        percent: Math.round(((activeIndex + normalizedFraction) / total) * 100),
        fileName: activeFileName,
        status,
        foundFields,
      })
    }

    sendProgress('Preparando o leitor OCR…')
    const worker = await createWorker('por+eng', 1, {
      cachePath: path.join(DATA_DIR, 'ocr-cache'),
      logger: ({ status, progress }) => {
        console.info(`[ocr] ${status} ${Math.round(progress * 100)}%`)
        sendProgress(status, progress)
      },
    })
    try {
      const results: Array<{ text: string; fileName: string }> = []
      const failures: string[] = []
      for (const [index, imagePath] of result.filePaths.entries()) {
        activeIndex = index
        activeFileName = path.basename(imagePath)
        sendProgress(`Lendo ${activeFileName}…`)
        try {
          const sizeBytes = fs.statSync(imagePath).size
          if (sizeBytes > 20 * 1024 * 1024) {
            failures.push(`${path.basename(imagePath)}: excede o limite de 20 MB`)
            activeIndex = index + 1
            sendProgress(`${activeFileName} ignorado (acima de 20 MB)`)
            continue
          }
          const { data } = await worker.recognize(imagePath, {
            tessedit_pageseg_mode: '6',
          }, { blocks: true })
          let text = data.text
          let weaponDamage = collectPrimaryWeaponDamage(data.words as OcrWord[] | undefined)
          if (!weaponDamage && text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().includes('dano base')) {
            sendProgress(`Refinando dano da arma principal em ${activeFileName}…`)
            const weaponPass = await worker.recognize(imagePath, {
              tessedit_pageseg_mode: '11',
            }, { blocks: true })
            weaponDamage = collectPrimaryWeaponDamage(weaponPass.data.words as OcrWord[] | undefined)
          }
          if (weaponDamage) text += `\nPrincipal Dano Base ${weaponDamage[0]} ~ ${weaponDamage[1]}`
          const imageSize = nativeImage.createFromPath(imagePath).getSize()
          if (imageSize.width > 0 && imageSize.height > 0) {
            const bossAreaText = textInsideOcrArea(data.words as OcrWord[] | undefined, imageSize.width, imageSize.height, BOSS_DATA_AREA)
            const isBossPanel = hasBossPanelContext(bossAreaText)
              || (bossAreaText.length > 0 && hasBossPanelContext(text))
            if (isBossPanel) {
              sendProgress(`Separando painel base e painel de chefe em ${activeFileName}…`)
              const basePass = await worker.recognize(imagePath, {
                tessedit_pageseg_mode: '11',
                rectangle: ocrAreaRectangle(imageSize.width, imageSize.height, BASE_DATA_AREA),
              })
              const bossPass = await worker.recognize(imagePath, {
                tessedit_pageseg_mode: '11',
                rectangle: ocrAreaRectangle(imageSize.width, imageSize.height, BOSS_DATA_AREA),
              })
              text = appendOcrPanel(text, OCR_BASE_PANEL_OPEN, OCR_BASE_PANEL_CLOSE, basePass.data.text)
              text = appendOcrPanel(text, OCR_BOSS_PANEL_OPEN, OCR_BOSS_PANEL_CLOSE, bossPass.data.text)
            }
          }
          const normalizedText = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
          if (normalizedText.includes('pontos de atributo') || normalizedText.includes('destreza')) {
            sendProgress(`Lendo painel de atributos em ${activeFileName}…`)
            const imageSize = nativeImage.createFromPath(imagePath).getSize()
            if (imageSize.width > 0 && imageSize.height > 0) {
              const attributeValues = new Map<string, number>()
              collectAttributePanelValues(data.words as OcrWord[] | undefined, imageSize.width, imageSize.height, attributeValues)
              const panelPass = await worker.recognize(imagePath, {
                tessedit_pageseg_mode: '11',
                rectangle: {
                  left: Math.round(imageSize.width * 0.164),
                  top: Math.round(imageSize.height * 0.224),
                  width: Math.round(imageSize.width * 0.133),
                  height: Math.round(imageSize.height * 0.53),
                },
              }, { blocks: true })
              text = `${text}\n${panelPass.data.text}`
              collectAttributePanelValues(panelPass.data.words as OcrWord[] | undefined, imageSize.width, imageSize.height, attributeValues)

              for (const attribute of ATTRIBUTE_PANEL_ROWS) {
                const valuePass = await worker.recognize(imagePath, {
                  tessedit_pageseg_mode: '7',
                  tessedit_char_whitelist: '0123456789',
                  rectangle: {
                    left: Math.round(imageSize.width * 0.199),
                    top: Math.round(imageSize.height * (attribute.position - 0.02)),
                    width: Math.round(imageSize.width * 0.049),
                    height: Math.round(imageSize.height * 0.046),
                  },
                })
                const value = valuePass.data.text.replace(/\D/g, '')
                if (Number(value) >= 20 && Number(value) <= 300) attributeValues.set(attribute.label, Number(value))
              }
              await worker.setParameters({ tessedit_char_whitelist: '' })
              text += [...attributeValues.entries()]
                .map(([label, value]) => `\n${label} ${value}`)
                .join('')
              sendProgress(
                `Atributos localizados em ${activeFileName}`,
                1,
                [...attributeValues.entries()].map(([label, value]) => `${label}: ${value}`),
              )
            }
          }
          results.push({ text, fileName: path.basename(imagePath) })
        } catch {
          failures.push(`${path.basename(imagePath)}: não foi possível ler a imagem`)
        }
        activeIndex = index + 1
        sendProgress(`${activeFileName} concluído`)
      }
      if (results.length === 0) {
        return { error: 'Nenhum print pôde ser processado.', failures }
      }
      sendProgress('OCR concluído')
      return { results, failures }
    } finally {
      await worker.terminate()
    }
  } catch (error) {
    console.error('[ocr] Falha ao processar screenshot:', error)
    return { error: 'Não foi possível ler o print. Use uma imagem nítida da tela de atributos.' }
  }
})

// Export builds to a user-selected path
ipcMain.handle('data:export-file', async (_event, data: unknown, defaultName: string) => {
  const result = await dialog.showSaveDialog({
    title: 'Exportar Build',
    defaultPath: defaultName,
    filters: [{ name: 'JSON', extensions: ['json'] }],
  })
  if (result.canceled || !result.filePath) return { ok: false }
  try {
    fs.writeFileSync(result.filePath, JSON.stringify(data, null, 2), 'utf-8')
    return { ok: true, path: result.filePath }
  } catch (err) {
    return { ok: false, error: String(err) }
  }
})

// File paths come from the OS dialogs; the renderer only receives XML text.
ipcMain.handle('macro:import-xml', async () => {
  const result = await dialog.showOpenDialog({
    title: 'Importar macro Razer',
    filters: [{ name: 'Macro XML', extensions: ['xml'] }],
    properties: ['openFile'],
  })
  if (result.canceled || !result.filePaths[0]) return null
  const filePath = result.filePaths[0]
  if (fs.statSync(filePath).size > 5_000_000) throw new Error('A macro excede 5 MB.')
  return { name: path.basename(filePath), xml: fs.readFileSync(filePath, 'utf-8') }
})

ipcMain.handle('macro:export-xml', async (_event, xml: string, defaultName: string) => {
  if (typeof xml !== 'string' || xml.length > 5_000_000) return { ok: false, error: 'XML inválido ou muito grande.' }
  const safeName = path.basename(String(defaultName)).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40) || 'Macro'
  const result = await dialog.showSaveDialog({
    title: 'Exportar macro Razer',
    defaultPath: `${safeName}.xml`,
    filters: [{ name: 'Macro XML', extensions: ['xml'] }],
  })
  if (result.canceled || !result.filePath) return { ok: false }
  try {
    fs.writeFileSync(result.filePath, xml, 'utf-8')
    return { ok: true, path: result.filePath }
  } catch (err) {
    return { ok: false, error: String(err) }
  }
})

// Get data directory path (for display)
ipcMain.handle('data:dir', () => DATA_DIR)

// Pick multiple combat log files via OS dialog (multi-selection)
// SEC: paths vêm exclusivamente do dialog do SO — nenhum input do renderer
ipcMain.handle('data:pick-log-files', async () => {
  const result = await dialog.showOpenDialog({
    title: 'Selecionar logs de combate',
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'Combat Logs', extensions: ['log', 'txt'] }],
  })
  if (result.canceled || !result.filePaths.length) return []
  return result.filePaths.map(p => ({
    name: path.basename(p),
    content: fs.readFileSync(p, 'utf-8'),
  }))
})

// ─── Combat Log folder management ────────────────────────────────────────────

// Let user pick a folder (returns the path or null)
ipcMain.handle('combatlog:pick-folder', async (event) => {
  try {
    const win = BrowserWindow.fromWebContents(event.sender)
    const result = await dialog.showOpenDialog(win || undefined as any, {
      title: 'Selecionar pasta de Combat Logs do T&L',
      properties: ['openDirectory'],
    })
    if (result.canceled || result.filePaths.length === 0) return null
    const folder = result.filePaths[0]

    // Persist in settings.json
    const settingsPath = path.join(DATA_DIR, 'settings.json')
    let settings: any = {}
    if (fs.existsSync(settingsPath)) {
      try {
        const raw = fs.readFileSync(settingsPath, 'utf-8')
        settings = JSON.parse(raw)
      } catch (e) { settings = {} }
    }
    
    settings.combatLogFolder = folder
    fs.writeFileSync(settingsPath, JSON.stringify(settings, null, 2), 'utf-8')
    return folder
  } catch (err: any) {
    console.error('combatlog:pick-folder error', err)
    return { error: err.message || String(err) }
  }
})

// Get the saved combat log folder from settings
ipcMain.handle('combatlog:get-folder', () => {
  try {
    const settingsPath = path.join(DATA_DIR, 'settings.json')
    if (!fs.existsSync(settingsPath)) return null
    const settings = JSON.parse(fs.readFileSync(settingsPath, 'utf-8'))
    return settings.combatLogFolder ?? null
  } catch {
    return null
  }
})

// List .txt/.log files in the combat log folder
// NOTE: ignora o folder enviado pelo renderer — usa sempre o salvo em settings.json
ipcMain.handle('combatlog:list-files', (_event, _folder: string) => {
  try {
    const folder = getSavedCombatLogFolder()
    if (!folder || !fs.existsSync(folder)) return []
    const entries = fs.readdirSync(folder, { withFileTypes: true })
    return entries
      .filter(e => e.isFile() && (e.name.endsWith('.txt') || e.name.endsWith('.log')))
      .map(e => {
        const fullPath = path.join(folder, e.name)
        const stat = fs.statSync(fullPath)
        return { name: e.name, path: fullPath, sizeBytes: stat.size, mtime: stat.mtimeMs }
      })
      .sort((a, b) => b.mtime - a.mtime) // newest first
  } catch (err) {
    console.error('combatlog:list-files error', err)
    return []
  }
})

// Read a combat log file — valida que está dentro da pasta autorizada
ipcMain.handle('combatlog:read-file', (_event, filePath: string) => {
  try {
    const folder = getSavedCombatLogFolder()
    if (!folder) return null
    const safe = assertInsideDir(folder, filePath)
    if (!fs.existsSync(safe)) return null
    return fs.readFileSync(safe, 'utf-8')
  } catch (err) {
    console.error('combatlog:read-file error', err)
    return null
  }
})

// Delete a combat log file — valida que está dentro da pasta autorizada
ipcMain.handle('combatlog:delete-file', (_event, filePath: string) => {
  try {
    const folder = getSavedCombatLogFolder()
    if (!folder) return { ok: false, error: 'Pasta de combat log não configurada.' }
    const safe = assertInsideDir(folder, filePath)
    if (!fs.existsSync(safe)) return { ok: false, error: 'Arquivo não encontrado.' }
    if (!fs.statSync(safe).isFile()) return { ok: false, error: 'Caminho não é um arquivo.' }
    fs.unlinkSync(safe)
    return { ok: true }
  } catch (err: any) {
    console.error('combatlog:delete-file error', err)
    // SEC-04: never expose internal error details to renderer
    return { ok: false, error: 'Erro ao deletar arquivo — tente novamente' }
  }
})

// ─── Python scraper import ────────────────────────────────────────────────────
// Calls questlog_scraper_standalone.py from throne_and_liberty_agent project.
// The script prints debug to stderr and JSON result to stdout.

const PYTHON_SCRAPER = path.join(
  path.dirname(path.dirname(path.dirname(app.getPath('exe')))),
  'throne_and_liberty_agent', 'scraper', 'questlog_scraper_standalone.py'
)

// Resolve scraper — bundled exe first, then .py fallbacks
function findPythonScraper(): string | null {
  // 1. Bundled exe in app resources (packaged production)
  const bundledExe = path.join(process.resourcesPath ?? '', 'questlog_scraper.exe')
  if (fs.existsSync(bundledExe)) return bundledExe

  // 2. Dev: sibling resources folder
  const devExe = path.join(process.cwd(), 'resources', 'questlog_scraper.exe')
  if (fs.existsSync(devExe)) return devExe

  // 3. User-configured .py path in settings.json
  try {
    const settingsPath = path.join(DATA_DIR, 'settings.json')
    if (fs.existsSync(settingsPath)) {
      const settings = JSON.parse(fs.readFileSync(settingsPath, 'utf-8'))
      if (settings.scraperPath && fs.existsSync(settings.scraperPath)) return settings.scraperPath
    }
  } catch { /* ignore */ }

  // 4. Env var override
  const envPath = process.env['TL_SCRAPER_PATH']
  if (envPath && fs.existsSync(envPath)) return envPath

  // 5. Auto-detect .py in common locations
  const home = app.getPath('home')
  const pyFile = path.join('throne_and_liberty_agent', 'scraper', 'questlog_scraper_standalone.py')
  for (const base of [
    path.join(home, 'Documents', 'python'),
    path.join(home, 'Documents'),
    path.join(home, 'Desktop'),
    home,
    path.dirname(process.cwd()),
  ]) {
    const p = path.join(base, pyFile)
    if (fs.existsSync(p)) return p
  }

  return null
}

// ─── Scraper setup IPC handlers ───────────────────────────────────────────────

// Get current scraper path (from settings)
ipcMain.handle('scraper:get-path', () => {
  try {
    const settingsPath = path.join(DATA_DIR, 'settings.json')
    if (!fs.existsSync(settingsPath)) return null
    const settings = JSON.parse(fs.readFileSync(settingsPath, 'utf-8'))
    return settings.scraperPath ?? null
  } catch { return null }
})

// Save a scraper path to settings
ipcMain.handle('scraper:set-path', (_event, scraperPath: string) => {
  try {
    if (!scraperPath || !fs.existsSync(scraperPath)) return { ok: false, error: 'Arquivo não encontrado' }
    const settingsPath = path.join(DATA_DIR, 'settings.json')
    let settings: Record<string, unknown> = {}
    if (fs.existsSync(settingsPath)) {
      try { settings = JSON.parse(fs.readFileSync(settingsPath, 'utf-8')) } catch { /* ignore */ }
    }
    settings.scraperPath = scraperPath
    fs.writeFileSync(settingsPath, JSON.stringify(settings, null, 2), 'utf-8')
    return { ok: true }
  } catch {
    return { ok: false, error: 'Erro ao salvar configuração' }
  }
})

// Open file picker to locate the scraper .py
ipcMain.handle('scraper:pick-file', async (event) => {
  const win = BrowserWindow.fromWebContents(event.sender)
  const result = await dialog.showOpenDialog(win ?? ({} as BrowserWindow), {
    title: 'Localizar questlog_scraper_standalone.py',
    filters: [{ name: 'Python Script', extensions: ['py'] }],
    properties: ['openFile'],
  })
  if (result.canceled || !result.filePaths[0]) return null
  const picked = result.filePaths[0]
  // Auto-save
  const settingsPath = path.join(DATA_DIR, 'settings.json')
  let settings: Record<string, unknown> = {}
  try { if (fs.existsSync(settingsPath)) settings = JSON.parse(fs.readFileSync(settingsPath, 'utf-8')) } catch { /* ignore */ }
  settings.scraperPath = picked
  fs.writeFileSync(settingsPath, JSON.stringify(settings, null, 2), 'utf-8')
  return picked
})

// Auto-detect scraper and Python, return status
ipcMain.handle('scraper:detect', () => {
  const scraperPath = findPythonScraper()

  // Check Python
  let pythonOk = false
  let pythonVersion = ''
  for (const bin of ['python', 'python3', 'py']) {
    try {
      pythonVersion = execSync(`${bin} --version`, { timeout: 5000, encoding: 'utf-8' }).trim()
      pythonOk = true
      break
    } catch { /* try next */ }
  }

  return {
    scraperFound: !!scraperPath,
    scraperPath: scraperPath ?? null,
    pythonOk,
    pythonVersion,
  }
})

// Active scraper process + resolve ref — allows cancel from renderer
let activeScraperProc:    ReturnType<typeof spawn> | null = null
let activeScraperResolve: ((val: unknown) => void) | null = null
let activeScraperTimeout: ReturnType<typeof setTimeout> | null = null

const SCRAPER_LOG_FILE = path.join(DATA_DIR, 'scraper.log')

function writeScraperLog(lines: string): void {
  try {
    fs.appendFileSync(SCRAPER_LOG_FILE, lines, 'utf-8')
  } catch { /* ignore — log failure must not crash the import */ }
}

ipcMain.handle('scraper:open-log', () => {
  try {
    if (!fs.existsSync(SCRAPER_LOG_FILE)) {
      fs.writeFileSync(SCRAPER_LOG_FILE, '(sem logs ainda)\n', 'utf-8')
    }
    shell.openPath(SCRAPER_LOG_FILE)
    return { ok: true }
  } catch (err) {
    return { ok: false, error: String(err) }
  }
})

ipcMain.handle('scraper:read-log', () => {
  try {
    if (!fs.existsSync(SCRAPER_LOG_FILE)) return ''
    return fs.readFileSync(SCRAPER_LOG_FILE, 'utf-8').slice(-8000)
  } catch { return '' }
})

ipcMain.handle('questlog:import-python', (_event, url: string): Promise<unknown> => {
  return new Promise((resolve) => {
    // Guard: reject concurrent imports — prevents activeScraperResolve being overwritten
    if (activeScraperProc) {
      resolve({ error: 'Já existe uma importação em andamento — aguarde ou cancele.' })
      return
    }

    activeScraperResolve = resolve

    // SEC-01: validate URL before spawning subprocess — only questlog.gg allowed
    const QUESTLOG_URL_RE = /^https:\/\/questlog\.gg\//
    const trimmedUrl = url?.trim() ?? ''
    if (!trimmedUrl || !QUESTLOG_URL_RE.test(trimmedUrl)) {
      resolve({ error: 'URL inválida — apenas links de https://questlog.gg/ são aceitos' })
      return
    }

    const scriptPath = findPythonScraper()
    if (!scriptPath) {
      resolve({ error: 'Scraper não encontrado — reinstale o Tier2 Command Lab ou verifique a pasta do agente' })
      return
    }

    const sender = _event.sender
    const emitProgress = (stage: 'starting' | 'downloading-browser' | 'extracting' | 'done') => {
      if (!sender.isDestroyed()) sender.send('questlog:progress', { stage })
    }

    emitProgress('starting')

    // Run .exe directly (bundled) or via python interpreter (dev)
    const isExe = scriptPath.endsWith('.exe')
    let cmd: string
    let spawnArgs: string[]
    if (isExe) {
      cmd = scriptPath
      spawnArgs = [trimmedUrl]
    } else {
      // Find working Python binary (avoids Windows Store alias that fails with spawn)
      let pythonBin: string | null = null
      for (const bin of ['python', 'python3', 'py']) {
        try { execSync(`${bin} --version`, { timeout: 3000 }); pythonBin = bin; break } catch { /* try next */ }
      }
      if (!pythonBin) {
        resolve({ error: 'Python não encontrado — instale o Python (python.org) e reinicie o app' })
        return
      }
      cmd = pythonBin
      spawnArgs = [scriptPath, trimmedUrl]
    }

    const logHeader = `\n${'─'.repeat(60)}\n[${new Date().toISOString()}] cmd=${cmd}\nargs=${JSON.stringify(spawnArgs)}\n${'─'.repeat(60)}\n`
    writeScraperLog(logHeader)

    let stdout = ''
    let stderr = ''
    let extractingEmitted = false
    let cancelled = false

    // Auto-timeout: kill process if it doesn't finish within 3 minutes
    const TIMEOUT_MS = 3 * 60 * 1000
    const timeoutHandle = activeScraperTimeout = setTimeout(() => {
      if (!activeScraperResolve) return // already resolved
      console.warn('[scraper] timeout after 3 minutes — killing process')
      const proc2  = activeScraperProc
      const res2   = activeScraperResolve
      activeScraperProc    = null
      activeScraperResolve = null
      try {
        if (process.platform === 'win32' && proc2?.pid) {
          execSync(`taskkill /F /T /PID ${proc2.pid}`, { stdio: 'ignore' })
        } else {
          proc2?.kill('SIGKILL')
        }
      } catch { /* ignore */ }
      writeScraperLog('[TIMEOUT] Processo encerrado após 3 minutos.\n')
      res2({ error: 'Tempo limite excedido (3 min) — o site pode estar lento ou bloqueando o acesso.' })
      if (!sender.isDestroyed()) sender.send('questlog:progress', { stage: 'done' })
    }, TIMEOUT_MS)

    // Strip ANSI escape codes from subprocess output lines
    const stripAnsi = (s: string) => s.replace(/\x1b\[[0-9;]*[a-zA-Z]/g, '').replace(/\r/g, '')

    const emitLog = (raw: string) => {
      const lines = stripAnsi(raw).split('\n')
      for (const line of lines) {
        const trimmed = line.trim()
        if (trimmed && !sender.isDestroyed()) {
          sender.send('questlog:log', { line: trimmed })
        }
      }
    }

    const proc = spawn(cmd, spawnArgs, { env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' } })
    activeScraperProc = proc

    proc.stdout.on('data', (chunk: Buffer) => {
      const text = chunk.toString()
      stdout += text
      writeScraperLog(`[stdout] ${stripAnsi(text)}`)

      // First-run: Chromium download in progress
      if (text.includes('[SETUP]') && text.includes('baixando')) {
        if (!sender.isDestroyed()) sender.send('questlog:progress', { stage: 'downloading-browser' })
        emitLog(text)
        return
      }

      emitLog(text)

      if (!extractingEmitted && stdout.length > 0) {
        extractingEmitted = true
        emitProgress('extracting')
      }
    })

    proc.stderr.on('data', (chunk: Buffer) => {
      const text = chunk.toString()
      stderr += text
      writeScraperLog(`[stderr] ${stripAnsi(text)}`)
      emitLog(text)  // relay stderr live (playwright download progress goes here)
    })

    proc.on('close', (code) => {
      // Already resolved by cancel/timeout handler — ignore
      if (!activeScraperResolve) return
      clearTimeout(timeoutHandle)
      activeScraperProc    = null
      activeScraperResolve = null

      writeScraperLog(`[exit] code=${code}\n`)

      if (cancelled) {
        resolve({ error: 'cancelled' })
        return
      }
      if (code !== 0) {
        console.error('[scraper] stderr:', stderr)
        writeScraperLog(`[ERRO] código ${code}\nstderr:\n${stderr}\n`)
        resolve({ error: `Scraper encerrou sem dados (código ${code}) — verifique o link e tente novamente` })
        return
      }
      const jsonStart = stdout.indexOf('{')
      if (jsonStart === -1) {
        console.error('[scraper] stdout sem JSON:', stdout.slice(0, 200))
        writeScraperLog(`[ERRO] stdout sem JSON:\n${stdout.slice(0, 500)}\n`)
        resolve({ error: 'Scraper retornou dados inválidos — tente novamente ou reporte o erro' })
        return
      }
      try {
        resolve(JSON.parse(stdout.slice(jsonStart)))
      } catch (e) {
        console.error('[scraper] JSON parse error:', e)
        writeScraperLog(`[ERRO] JSON parse: ${e}\nstdout:\n${stdout.slice(0, 500)}\n`)
        resolve({ error: 'Scraper retornou dados inválidos — tente novamente ou reporte o erro' })
      }
    })

    proc.on('error', (err) => {
      if (!activeScraperResolve) return
      clearTimeout(timeoutHandle)
      activeScraperProc    = null
      activeScraperResolve = null
      console.error('[scraper] spawn error:', err)
      writeScraperLog(`[ERRO] spawn: ${err}\n`)
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        resolve({ error: isExe
          ? 'Scraper não encontrado — reinstale o aplicativo'
          : 'Python não encontrado no PATH — verifique a instalação do Python'
        })
      } else {
        resolve({ error: `Scraper encerrou sem dados — verifique o link e tente novamente` })
      }
    })
  })
})

ipcMain.handle('questlog:cancel', () => {
  const proc    = activeScraperProc
  const resolveImport = activeScraperResolve
  if (!proc) return { ok: false }

  // Clear refs before killing so close/timeout events ignore the signal
  activeScraperProc    = null
  activeScraperResolve = null
  if (activeScraperTimeout) { clearTimeout(activeScraperTimeout); activeScraperTimeout = null }

  let killFailed = false
  try {
    if (process.platform === 'win32' && proc.pid) {
      // taskkill /F /T kills the entire process tree on Windows
      execSync(`taskkill /F /T /PID ${proc.pid}`, { stdio: 'ignore' })
    } else {
      proc.kill('SIGKILL')
    }
  } catch (e) {
    // Log the error — process may have already exited, or kill failed (permissions, etc.)
    console.error('[scraper] taskkill failed:', e)
    killFailed = true
  }

  // Resolve the pending IPC promise immediately — don't wait for close event
  resolveImport?.({ error: killFailed ? 'Não foi possível cancelar — o processo pode continuar em background' : 'cancelled' })
  return { ok: !killFailed }
})

// Screenshot parser: detects active specialization nodes from an image
ipcMain.handle('questlog:import-screenshot', (_event, payload: { imagePath: string; weaponMain?: string; weaponOff?: string }): Promise<unknown> => {
  return new Promise((resolve) => {
    const { imagePath, weaponMain, weaponOff } = payload ?? {}

    // SEC: reject path traversal
    if (!imagePath || imagePath.includes('..')) {
      resolve({ error: 'Caminho de imagem inválido' })
      return
    }
    if (!fs.existsSync(imagePath)) {
      resolve({ error: `Arquivo não encontrado: ${imagePath}` })
      return
    }

    // Locate spec_screenshot_parser.py alongside the known scraper locations
    const home = app.getPath('home')
    let parserPath: string | null = null
    for (const base of [
      path.join(home, 'Documents', 'python'),
      path.join(home, 'Documents'),
      'C:\\projetos',
    ]) {
      const candidate = path.join(base, 'throne_and_liberty_agent', 'scraper', 'spec_screenshot_parser.py')
      if (fs.existsSync(candidate)) { parserPath = candidate; break }
    }
    if (!parserPath) {
      resolve({ error: 'spec_screenshot_parser.py não encontrado — verifique o projeto throne_and_liberty_agent' })
      return
    }

    const pythonBin = process.platform === 'win32' ? 'python' : 'python3'
    const args = [parserPath, imagePath]
    if (weaponMain) args.push(weaponMain)
    if (weaponOff) args.push(weaponOff)

    let stdout = ''
    const proc = spawn(pythonBin, args, { env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' } })
    proc.stdout.on('data', (c: Buffer) => { stdout += c.toString() })
    proc.on('close', (code) => {
      if (code !== 0) { resolve({ error: `Parser encerrou com código ${code}` }); return }
      const jsonStart = stdout.indexOf('{')
      if (jsonStart === -1) { resolve({ error: 'Parser não retornou dados JSON' }); return }
      try {
        resolve(JSON.parse(stdout.slice(jsonStart)))
      } catch {
        resolve({ error: 'Resposta JSON inválida do parser' })
      }
    })
    proc.on('error', (err) => resolve({ error: `Erro ao executar parser: ${err.message}` }))
  })
})

// Reinstall playwright + chromium (called from Settings when scraper deps are missing)
ipcMain.handle('scraper:reinstall-playwright', (): Promise<{ ok: boolean; output?: string; error?: string }> => {
  return new Promise((resolve) => {
    let pythonBin: string | null = null
    for (const bin of ['python', 'python3', 'py']) {
      try { execSync(`${bin} --version`, { timeout: 5000 }); pythonBin = bin; break } catch { /* try next */ }
    }
    if (!pythonBin) {
      resolve({ ok: false, error: 'Python não encontrado — instale o Python antes de continuar.' })
      return
    }
    const out: string[] = []
    const pip = spawn(pythonBin, ['-m', 'pip', 'install', 'playwright', '--upgrade'], { env: { ...process.env } })
    pip.stdout.on('data', (c: Buffer) => out.push(c.toString()))
    pip.stderr.on('data', (c: Buffer) => out.push(c.toString()))
    pip.on('error', (err) => resolve({ ok: false, error: err.message, output: out.join('') }))
    pip.on('close', (code) => {
      if (code !== 0) { resolve({ ok: false, error: `pip install falhou (código ${code})`, output: out.join('') }); return }
      const pw = spawn(pythonBin!, ['-m', 'playwright', 'install', 'chromium'], { env: { ...process.env } })
      pw.stdout.on('data', (c: Buffer) => out.push(c.toString()))
      pw.stderr.on('data', (c: Buffer) => out.push(c.toString()))
      pw.on('error', (err) => resolve({ ok: false, error: err.message, output: out.join('') }))
      pw.on('close', (code2) => {
        if (code2 !== 0) { resolve({ ok: false, error: `playwright install falhou (código ${code2})`, output: out.join('') }); return }
        resolve({ ok: true, output: out.join('') })
      })
    })
  })
})

// ─── Auto-updater ─────────────────────────────────────────────────────────────

function setupAutoUpdater(win: BrowserWindow): void {
  autoUpdater.autoDownload = true
  autoUpdater.autoInstallOnAppQuit = true

  // ── Stall watchdog: se o progresso não avançar em 60s, notifica o renderer ──
  let stallTimer: ReturnType<typeof setTimeout> | null = null
  const STALL_MS = 60_000

  function resetStallTimer() {
    if (stallTimer) clearTimeout(stallTimer)
    stallTimer = setTimeout(() => {
      console.warn('[updater] download stalled — no progress for 60s')
      win.webContents.send('update:stalled')
    }, STALL_MS)
  }

  function clearStallTimer() {
    if (stallTimer) { clearTimeout(stallTimer); stallTimer = null }
  }

  autoUpdater.on('update-available', (info) => {
    win.webContents.send('update:available', { version: info.version })
    resetStallTimer()
  })

  autoUpdater.on('update-not-available', () => {
    win.webContents.send('update:not-available')
  })

  autoUpdater.on('download-progress', (progress) => {
    win.webContents.send('update:progress', { percent: Math.round(progress.percent) })
    resetStallTimer()
  })

  autoUpdater.on('update-downloaded', (info) => {
    clearStallTimer()
    win.webContents.send('update:downloaded', { version: info.version })
    // Instalação automática: reinicia o app após 5s (aviso já exibido no renderer)
    setTimeout(() => {
      try { autoUpdater.quitAndInstall(true, true) } catch (err) { console.error('[updater] auto-install failed:', err) }
    }, 5000)
  })

  autoUpdater.on('error', (err) => {
    clearStallTimer()
    console.error('[updater] error:', err)
    win.webContents.send('update:error', { message: err?.message ?? String(err) })
  })

  // Verifica update 5 segundos após iniciar (deixa o app renderizar primeiro)
  // Timeout de 30s: se o check não responder, notifica erro ao renderer
  function runCheck() {
    const checkTimeout = setTimeout(() => {
      console.warn('[updater] checkForUpdates timed out after 30s')
      win.webContents.send('update:error', { message: 'timeout' })
    }, 30_000)

    autoUpdater.checkForUpdates()
      .then(() => clearTimeout(checkTimeout))
      .catch((err) => {
        clearTimeout(checkTimeout)
        console.error('[updater] checkForUpdates failed:', err)
        win.webContents.send('update:error', { message: err?.message ?? String(err) })
      })
  }

  setTimeout(runCheck, 5000)
}

ipcMain.on('update:install', () => {
  autoUpdater.quitAndInstall()
})

ipcMain.on('update:check', () => {
  const win = BrowserWindow.getAllWindows()[0]
  if (!win) return

  const checkTimeout = setTimeout(() => {
    console.warn('[updater] manual checkForUpdates timed out after 30s')
    win.webContents.send('update:error', { message: 'timeout' })
  }, 30_000)

  try {
    const p = autoUpdater.checkForUpdates()
    if (p && typeof (p as any).then === 'function') {
      ;(p as any)
        .then(() => clearTimeout(checkTimeout))
        .catch((err: Error) => {
          clearTimeout(checkTimeout)
          console.error('[updater] manual checkForUpdates failed:', err)
          win.webContents.send('update:error', { message: err?.message ?? String(err) })
        })
    } else {
      clearTimeout(checkTimeout)
    }
  } catch (err: any) {
    clearTimeout(checkTimeout)
    console.error('[updater] manual checkForUpdates threw:', err)
    win.webContents.send('update:error', { message: err?.message ?? String(err) })
  }
})

// ─── Error report ─────────────────────────────────────────────────────────────

// Webhook embarcado em build-time via define no electron.vite.config.ts
declare const __DISCORD_WEBHOOK__: string

ipcMain.handle('report:send', async (_event, userNote: string) => {
  const webhookUrl = __DISCORD_WEBHOOK__
  if (!webhookUrl) return { ok: false, error: 'Webhook não configurado no build.' }

  try {
    const version  = app.getVersion()
    const platform = process.platform
    const arch     = process.arch
    const osVer    = process.getSystemVersion?.() ?? 'desconhecido'

    // Últimas 4 KB do log do scraper (se existir)
    let logSnippet = '(sem log disponível)'
    try {
      if (fs.existsSync(SCRAPER_LOG_FILE)) {
        const raw = fs.readFileSync(SCRAPER_LOG_FILE, 'utf-8')
        const tail = raw.slice(-4000)
        logSnippet = tail.length < raw.length ? `…(truncado)\n${tail}` : tail
      }
    } catch { /* ignora */ }

    const noteField = userNote?.trim()
      ? { name: '💬 Descrição do usuário', value: userNote.trim().slice(0, 1024), inline: false }
      : null

    const embed = {
      title: `🐛 Relatório de Erro — v${version}`,
      color: 0xe53e3e,
      timestamp: new Date().toISOString(),
      fields: [
        { name: 'Versão', value: `v${version}`, inline: true },
        { name: 'Plataforma', value: `${platform} / ${arch}`, inline: true },
        { name: 'Sistema', value: osVer, inline: true },
        ...(noteField ? [noteField] : []),
        {
          name: '📄 Log do scraper (últimas 4 KB)',
          value: `\`\`\`\n${logSnippet.slice(0, 1000)}\n\`\`\``,
          inline: false,
        },
      ],
      footer: { text: 'Tier2 Command Lab — bug report automático' },
    }

    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ embeds: [embed] }),
    })

    if (!res.ok) {
      const body = await res.text().catch(() => '')
      console.error('[report] Discord webhook error:', res.status, body)
      return { ok: false, error: `Discord retornou ${res.status}` }
    }

    console.log('[report] Relatório enviado com sucesso.')
    return { ok: true }
  } catch (err: any) {
    console.error('[report] Falha ao enviar relatório:', err)
    return { ok: false, error: err?.message ?? String(err) }
  }
})

// ─── Window ────────────────────────────────────────────────────────────────────

ipcMain.handle(
  'feedback:send',
  async (
    _event,
    payload: {
      category: 'bug' | 'feature' | 'build' | 'other'
      message: string
      playerName?: string
      activePage?: string
      includeLogs?: boolean
    },
  ) => {
    const webhookUrl = __DISCORD_WEBHOOK__
    if (!webhookUrl) return { ok: false, error: 'Webhook do Discord não configurado neste build.' }
    const text = (payload?.message ?? '').trim()
    if (text.length < 4) return { ok: false, error: 'Escreva pelo menos 4 caracteres.' }

    const metaByCat: Record<string, { title: string; color: number; label: string }> = {
      bug:     { title: '🐛 Bug Reportado',            color: 0xe53e3e, label: 'Bug' },
      feature: { title: '💡 Nova Ideia / Sugestão',    color: 0xd4af37, label: 'Sugestão' },
      build:   { title: '⚖️ Ajuste de Build / Engine', color: 0x7c5cfc, label: 'Build / Engine' },
      other:   { title: '💬 Feedback Geral',           color: 0x38bdf8, label: 'Outro' },
    }
    const meta = metaByCat[payload.category] ?? metaByCat.other
    const version = app.getVersion()
    const osVer = process.getSystemVersion?.() ?? 'desconhecido'

    const fields: Array<{ name: string; value: string; inline: boolean }> = [
      { name: 'Categoria', value: meta.label, inline: true },
      { name: 'Versão', value: `v${version}`, inline: true },
      { name: 'Jogador', value: (payload.playerName || '').trim() || 'Anônimo', inline: true },
    ]
    if (payload.activePage) {
      fields.push({ name: 'Tela aberta', value: payload.activePage, inline: true })
    }
    fields.push({ name: 'Sistema', value: `${process.platform} (${osVer})`, inline: true })
    fields.push({ name: '📝 Mensagem', value: text.slice(0, 1024), inline: false })

    if (payload.includeLogs) {
      try {
        if (fs.existsSync(SCRAPER_LOG_FILE)) {
          const tail = fs.readFileSync(SCRAPER_LOG_FILE, 'utf-8').slice(-950)
          if (tail.trim()) {
            fields.push({ name: '📄 Log técnico', value: `\`\`\`\n${tail}\n\`\`\``, inline: false })
          }
        }
      } catch { /* ignora */ }
    }

    try {
      const res = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          embeds: [{
            title: `${meta.title} — Command Lab v${version}`,
            color: meta.color,
            timestamp: new Date().toISOString(),
            fields,
            footer: { text: 'Tier2 Command Lab — Central de Feedback' },
          }],
        }),
      })
      if (!res.ok) {
        const body = await res.text().catch(() => '')
        console.error('[feedback] Discord webhook error:', res.status, body)
        return { ok: false, error: `Discord retornou ${res.status}` }
      }
      return { ok: true }
    } catch (err: any) {
      console.error('[feedback] Falha ao enviar feedback:', err)
      return { ok: false, error: err?.message ?? String(err) }
    }
  },
)

ipcMain.handle('feedback:open-github', async () => {
  await shell.openExternal('https://github.com/agrmonteiro/tier2-command-lab-releases/issues/new')
  return { ok: true }
})

function createWindow(): BrowserWindow {
  const mainWindow = new BrowserWindow({
    width:           1280,
    height:          800,
    minWidth:        960,
    minHeight:       600,
    show:            false,
    autoHideMenuBar: true,
    backgroundColor: '#0b0c0e',
    icon:            join(__dirname, '../../build/icon.ico'),
    titleBarStyle:   'hidden',
    titleBarOverlay: {
      color:        '#0b0c0e',
      symbolColor:  '#d4af37',
      height:       32,
    },
    webPreferences: {
      preload:           join(__dirname, '../preload/index.cjs'),
      sandbox:           false,
      contextIsolation:  true,
      nodeIntegration:   false,
    },
  })

  // Fallback: if ready-to-show never fires (GPU crash / driver issue), show after 10s
  const showFallback = setTimeout(() => {
    if (!mainWindow.isVisible()) mainWindow.show()
  }, 10_000)

  mainWindow.on('ready-to-show', () => {
    clearTimeout(showFallback)
    mainWindow.show()
  })

  mainWindow.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    console.log('[Main] Loading Dev URL:', process.env['ELECTRON_RENDERER_URL'])
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    const indexPath = join(__dirname, '../renderer/index.html')
    console.log('[Main] Loading Production Path:', indexPath)
    if (!fs.existsSync(indexPath)) {
      console.error('[Main] CRITICAL: index.html not found at', indexPath)
    }
    mainWindow.loadFile(indexPath).catch(err => {
      console.error('[Main] Failed to load index.html:', err)
    })
  }

  return mainWindow
}

// ─── App lifecycle ─────────────────────────────────────────────────────────────

// Workaround for GPU/driver issues on some Windows machines (blank window / no UI)
app.commandLine.appendSwitch('disable-gpu-sandbox')
app.commandLine.appendSwitch('disable-software-rasterizer')

const singleInstance = app.requestSingleInstanceLock()
if (!singleInstance) app.quit()
else app.on('second-instance', () => {
  const mainWindow = BrowserWindow.getAllWindows().find(window => !window.webContents.getURL().includes('overlay='))
  if (!mainWindow) return
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.focus()
})

if (singleInstance) app.whenReady().then(() => {
  // Manter estável — alterar o appId quebra a cadeia de atualizações no Windows
  electronApp.setAppUserModelId('com.thronebuilds.obsidian')
  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })
  const migrationResult = migrateOldDataDir()
  ensureDataDir()
  const mainWindow = createWindow()
  registerOverlay(mainWindow)
  autoStartMcpBridgeIfEnabled()
  if (migrationResult) {
    mainWindow.webContents.once('did-finish-load', () => {
      mainWindow.webContents.send('migration:done', migrationResult)
    })
  }
  if (!is.dev) setupAutoUpdater(mainWindow)
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('before-quit', () => {
  stopMcpHttpBridge()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

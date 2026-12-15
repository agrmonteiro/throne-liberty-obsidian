/// <reference types="vite/client" />

type DataWriteResult = { ok: true } | { ok: false; error?: string }

type CombatLogFile = {
  name: string
  path: string
  sizeBytes: number
  mtime: number
}

type ScraperDetection = {
  scraperFound: boolean
  scraperPath: string | null
  pythonOk: boolean
  pythonVersion: string
}

type EnvironmentCheckResult = {
  pythonEmbeddedOk: boolean
  pythonPath: string | null
  npcapInstalled: boolean
  npcapLoopbackOk: boolean
  npcapVersion: string | null
  ready: boolean
  readyDirectOnly: boolean
  checkedAt: number
}

type McpClientId = 'claude-desktop' | 'antigravity' | 'cursor' | 'windsurf' | 'vscode' | 'claude-code' | 'ollama'

type McpClientStatus = {
  id: McpClientId
  name: string
  description: string
  installed: boolean
  connected: boolean
  configPath: string
  extraInfo?: string
  ollamaModels?: string[]
  httpUrl?: string
}

type McpOverviewStatus = {
  bundleReady: boolean
  bundlePath: string
  httpBridgeRunning: boolean
  httpBridgeUrl: string
  clients: McpClientStatus[]
  snippetJson: string
}

type McpTestResult = {
  ok: boolean
  toolsCount: number
  elapsedMs: number
  error?: string
}

type OcrImportResult = {
  results?: Array<{ text: string; fileName: string }>
  failures?: string[]
  error?: string
}

type OcrProgress = {
  current: number
  total: number
  percent: number
  fileName: string
  status: string
  foundFields?: string[]
}

interface DataAPI {
  read: (filename: string) => Promise<any>
  write: (filename: string, data: unknown) => Promise<DataWriteResult>
  importFile: () => Promise<any>
  ocrImportBuild: () => Promise<OcrImportResult | null>
  combatLabListWindows: () => Promise<Array<{ sourceId: string; title: string }>>
  combatLabCapture: (sourceId: string) => Promise<GameCaptureResult>
  combatLabOcr: (imagePath: string, area?: { x: number; y: number; width: number; height: number }) => Promise<{ text: string; confidence: number }>
  combatLabPickVideo: () => Promise<{ name: string; url: string; size: number } | null>
  combatLabSaveFrame: (dataUrl: string, videoName: string, atSec: number) => Promise<GameCaptureResult>
  onOcrProgress: (cb: (payload: OcrProgress) => void) => void
  offOcrProgress: () => void
  exportFile: (data: unknown, defaultName: string) => Promise<{ ok: boolean; path?: string; error?: string }>
  importRazerMacro: () => Promise<{ name: string; xml: string } | null>
  exportRazerMacro: (xml: string, defaultName: string) => Promise<{ ok: boolean; path?: string; error?: string }>
  dir: () => Promise<string>
  pickLogFiles: () => Promise<Array<{ name: string; content: string }>>
  questlogImportPython: (url: string) => Promise<any>
  questlogCancel: () => Promise<{ ok: boolean }>
  onProgress: (cb: (payload: { stage: 'starting' | 'downloading-browser' | 'extracting' | 'done' }) => void) => void
  offProgress: () => void
  onLog: (cb: (payload: { line: string }) => void) => void
  offLog: () => void
  combatlogPickFolder: () => Promise<string | null | { error: string }>
  combatlogGetFolder: () => Promise<string | null>
  combatlogListFiles: (folder: string) => Promise<CombatLogFile[]>
  combatlogReadFile: (filePath: string) => Promise<string | null>
  combatlogDeleteFile: (filePath: string) => Promise<DataWriteResult>
  onMigration: (cb: (payload: { files: string[] }) => void) => void
  sendReport: (note: string) => Promise<DataWriteResult>
  sendFeedback: (payload: {
    category: 'bug' | 'feature' | 'build' | 'other'
    message: string
    playerName?: string
    activePage?: string
    includeLogs?: boolean
  }) => Promise<DataWriteResult>
  openFeedbackGithub: () => Promise<DataWriteResult>
  scraperGetPath: () => Promise<string | null>
  scraperSetPath: (path: string) => Promise<DataWriteResult>
  scraperPickFile: () => Promise<string | null>
  scraperDetect: () => Promise<ScraperDetection>
  scraperOpenLog: () => Promise<DataWriteResult>
  scraperReadLog: () => Promise<string>
  scraperReinstallPlaywright: () => Promise<{ ok: boolean; output?: string; error?: string }>
  checkEnvironment: () => Promise<EnvironmentCheckResult>
  openNpcapDownload: () => Promise<{ ok: boolean }>
  mcpStatus: () => Promise<McpOverviewStatus>
  mcpConnect: (clientId: McpClientId) => Promise<{ ok: boolean; error?: string }>
  mcpDisconnect: (clientId: McpClientId) => Promise<{ ok: boolean; error?: string }>
  mcpTest: () => Promise<McpTestResult>
  getHotData: () => Promise<Record<string, unknown> | null>
  syncHotData: () => Promise<{ ok: boolean; updated: boolean; version: string | null; note?: string; bundle: Record<string, unknown> | null; error?: string }>
}

type GameCaptureResult = {
  sourceId: string
  title: string
  videoName?: string
  videoAtSec?: number
  imageDataUrl: string
  imagePath: string
  width: number
  height: number
  bounds: { left: number; top: number; right: number; bottom: number; pid: number; process: string }
  imageBounds: { left: number; top: number; right: number; bottom: number }
}

interface UpdateAPI {
  onAvailable:    (cb: (p: { version: string }) => void) => () => void
  onNotAvailable: (cb: () => void) => () => void
  onProgress:     (cb: (p: { percent: number }) => void) => () => void
  onDownloaded:   (cb: (p: { version: string }) => void) => () => void
  onError:        (cb: (p: { message: string }) => void) => () => void
  onStalled:      (cb: () => void) => () => void
  install:        () => void
  checkNow:       () => void
}

interface Window {
  overlayAPI: import('./engine/overlayMeter').OverlayAPI
  updateAPI?: UpdateAPI
  dataAPI: DataAPI
}

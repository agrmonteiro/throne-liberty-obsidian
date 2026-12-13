import { app } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { spawn, type ChildProcess } from 'node:child_process'

export type McpClientId =
  | 'claude-desktop'
  | 'antigravity'
  | 'cursor'
  | 'windsurf'
  | 'vscode'
  | 'claude-code'
  | 'ollama'

export interface McpClientStatus {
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

export interface McpOverviewStatus {
  bundleReady: boolean
  bundlePath: string
  httpBridgeRunning: boolean
  httpBridgeUrl: string
  clients: McpClientStatus[]
  snippetJson: string
}

export interface McpTestResult {
  ok: boolean
  toolsCount: number
  elapsedMs: number
  error?: string
}

const SERVER_KEY = 'tier2-command-lab'
const HTTP_PORT = 3847
const HTTP_URL = `http://127.0.0.1:${HTTP_PORT}/mcp`

let httpBridgeChild: ChildProcess | null = null
let httpBridgeRunning = false

export function resolveMcpBundlePath(): string {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'mcp', 'server.mjs')
    : path.join(app.getAppPath(), 'resources', 'mcp', 'server.mjs')
}

function buildStdioServerEntry(includeType = false): Record<string, unknown> {
  const bundlePath = resolveMcpBundlePath()
  const dataDir = path.join(app.getPath('userData'), 'data')
  const useElectronAsNode = app.isPackaged
  const entry: Record<string, unknown> = {
    command: useElectronAsNode ? process.execPath : 'node',
    args: [bundlePath],
    env: useElectronAsNode
      ? { ELECTRON_RUN_AS_NODE: '1', TIER2_DATA_DIR: dataDir }
      : { TIER2_DATA_DIR: dataDir },
  }
  if (includeType) entry.type = 'stdio'
  return entry
}

interface JsonClientSpec {
  id: Exclude<McpClientId, 'ollama'>
  name: string
  description: string
  configPath: string
  detectPaths: string[]
  rootKey: 'mcpServers' | 'servers'
  includeType?: boolean
}

function getJsonClientSpecs(): JsonClientSpec[] {
  const home = os.homedir()
  const appData = process.env.APPDATA || path.join(home, 'AppData', 'Roaming')
  const localAppData = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local')

  return [
    {
      id: 'claude-desktop',
      name: 'Claude Desktop',
      description: 'App oficial da Anthropic para Windows',
      configPath: path.join(appData, 'Claude', 'claude_desktop_config.json'),
      detectPaths: [path.join(appData, 'Claude'), path.join(localAppData, 'AnthropicClaude')],
      rootKey: 'mcpServers',
    },
    {
      id: 'antigravity',
      name: 'Antigravity',
      description: 'Assistente Google Antigravity',
      configPath: path.join(home, '.gemini', 'antigravity', 'mcp_config.json'),
      detectPaths: [path.join(home, '.gemini', 'antigravity')],
      rootKey: 'mcpServers',
    },
    {
      id: 'cursor',
      name: 'Cursor',
      description: 'Editor com IA integrada',
      configPath: path.join(home, '.cursor', 'mcp.json'),
      detectPaths: [path.join(home, '.cursor'), path.join(localAppData, 'Programs', 'cursor')],
      rootKey: 'mcpServers',
    },
    {
      id: 'windsurf',
      name: 'Windsurf',
      description: 'Editor Codeium Windsurf',
      configPath: path.join(home, '.codeium', 'windsurf', 'mcp_config.json'),
      detectPaths: [path.join(home, '.codeium', 'windsurf')],
      rootKey: 'mcpServers',
    },
    {
      id: 'vscode',
      name: 'VS Code (Copilot)',
      description: 'GitHub Copilot Agent / MCP no VS Code',
      configPath: path.join(appData, 'Code', 'User', 'mcp.json'),
      detectPaths: [path.join(appData, 'Code'), path.join(localAppData, 'Programs', 'Microsoft VS Code')],
      rootKey: 'servers',
      includeType: true,
    },
    {
      id: 'claude-code',
      name: 'Claude Code',
      description: 'CLI oficial da Anthropic',
      configPath: path.join(home, '.claude.json'),
      detectPaths: [path.join(home, '.claude'), path.join(home, '.claude.json')],
      rootKey: 'mcpServers',
    },
  ]
}

function readJsonSafe(filePath: string): Record<string, any> {
  try {
    if (!fs.existsSync(filePath)) return {}
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8'))
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

function writeJsonWithBackup(filePath: string, data: Record<string, unknown>): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  if (fs.existsSync(filePath)) {
    try {
      fs.copyFileSync(filePath, `${filePath}.bak`)
    } catch { /* backup best-effort */ }
  }
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf-8')
}

async function probeOllama(): Promise<{ running: boolean; models: string[] }> {
  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 1500)
    const res = await fetch('http://127.0.0.1:11434/api/tags', { signal: controller.signal })
    clearTimeout(timer)
    if (!res.ok) return { running: false, models: [] }
    const data = await res.json() as { models?: Array<{ name?: string }> }
    const models = (data.models ?? []).map(m => m.name).filter((n): n is string => Boolean(n))
    return { running: true, models }
  } catch {
    return { running: false, models: [] }
  }
}

function settingsFilePath(): string {
  return path.join(app.getPath('userData'), 'data', 'settings.json')
}

function readOllamaBridgePref(): boolean {
  const s = readJsonSafe(settingsFilePath())
  return Boolean(s.mcpOllamaBridgeEnabled)
}

function saveOllamaBridgePref(enabled: boolean): void {
  const p = settingsFilePath()
  const s = readJsonSafe(p)
  s.mcpOllamaBridgeEnabled = enabled
  fs.mkdirSync(path.dirname(p), { recursive: true })
  fs.writeFileSync(p, JSON.stringify(s, null, 2), 'utf-8')
}

export function startMcpHttpBridge(): { ok: boolean; url: string; error?: string } {
  const bundlePath = resolveMcpBundlePath()
  if (!fs.existsSync(bundlePath)) {
    return { ok: false, url: HTTP_URL, error: `Servidor MCP não encontrado em ${bundlePath}` }
  }
  if (httpBridgeChild && httpBridgeRunning) {
    return { ok: true, url: HTTP_URL }
  }
  const dataDir = path.join(app.getPath('userData'), 'data')
  const useElectronAsNode = app.isPackaged
  const cmd = useElectronAsNode ? process.execPath : 'node'
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    TIER2_DATA_DIR: dataDir,
    ...(useElectronAsNode ? { ELECTRON_RUN_AS_NODE: '1' } : {}),
  }
  const child = spawn(cmd, [bundlePath, '--http', String(HTTP_PORT)], {
    windowsHide: true,
    env,
    stdio: ['ignore', 'ignore', 'pipe'],
  })
  httpBridgeChild = child
  httpBridgeRunning = true
  child.on('exit', () => {
    if (httpBridgeChild === child) {
      httpBridgeChild = null
      httpBridgeRunning = false
    }
  })
  child.on('error', () => {
    if (httpBridgeChild === child) {
      httpBridgeChild = null
      httpBridgeRunning = false
    }
  })
  saveOllamaBridgePref(true)
  return { ok: true, url: HTTP_URL }
}

export function stopMcpHttpBridge(): { ok: boolean } {
  if (httpBridgeChild) {
    try { httpBridgeChild.kill() } catch { /* ignore */ }
    httpBridgeChild = null
  }
  httpBridgeRunning = false
  saveOllamaBridgePref(false)
  return { ok: true }
}

export function autoStartMcpBridgeIfEnabled(): void {
  if (readOllamaBridgePref()) {
    startMcpHttpBridge()
  }
}

export async function getMcpOverviewStatus(): Promise<McpOverviewStatus> {
  const bundlePath = resolveMcpBundlePath()
  const bundleReady = fs.existsSync(bundlePath)
  const specs = getJsonClientSpecs()

  const clients: McpClientStatus[] = specs.map(spec => {
    const installed = spec.detectPaths.some(p => fs.existsSync(p))
    const config = readJsonSafe(spec.configPath)
    const map = config[spec.rootKey]
    const connected = Boolean(map && typeof map === 'object' && map[SERVER_KEY])
    return {
      id: spec.id,
      name: spec.name,
      description: spec.description,
      installed,
      connected,
      configPath: spec.configPath,
    }
  })

  const ollamaProbe = await probeOllama()
  const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local')
  const ollamaInstalled = ollamaProbe.running
    || fs.existsSync(path.join(localAppData, 'Programs', 'Ollama', 'ollama.exe'))
    || fs.existsSync(path.join(os.homedir(), '.ollama'))

  clients.push({
    id: 'ollama',
    name: 'Ollama (Modelos Locais)',
    description: 'Ponte MCP HTTP local para Ollama, Open WebUI, AnythingLLM e Continue',
    installed: ollamaInstalled,
    connected: httpBridgeRunning,
    configPath: HTTP_URL,
    httpUrl: HTTP_URL,
    ollamaModels: ollamaProbe.models,
    extraInfo: ollamaProbe.running
      ? `Ollama rodando · ${ollamaProbe.models.length} modelo(s) disponível(is)`
      : ollamaInstalled
        ? 'Ollama instalado (inicie o Ollama para usar modelos locais)'
        : 'Ollama não detectado em 127.0.0.1:11434',
  })

  const snippetJson = JSON.stringify({
    mcpServers: {
      [SERVER_KEY]: buildStdioServerEntry(false),
    },
  }, null, 2)

  return {
    bundleReady,
    bundlePath,
    httpBridgeRunning,
    httpBridgeUrl: HTTP_URL,
    clients,
    snippetJson,
  }
}

export async function connectMcpClient(clientId: McpClientId): Promise<{ ok: boolean; error?: string }> {
  if (clientId === 'ollama') {
    const res = startMcpHttpBridge()
    return res.ok ? { ok: true } : { ok: false, error: res.error }
  }
  const spec = getJsonClientSpecs().find(s => s.id === clientId)
  if (!spec) return { ok: false, error: `Cliente desconhecido: ${clientId}` }
  try {
    const config = readJsonSafe(spec.configPath)
    if (!config[spec.rootKey] || typeof config[spec.rootKey] !== 'object') {
      config[spec.rootKey] = {}
    }
    config[spec.rootKey][SERVER_KEY] = buildStdioServerEntry(Boolean(spec.includeType))
    writeJsonWithBackup(spec.configPath, config)
    return { ok: true }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
}

export async function disconnectMcpClient(clientId: McpClientId): Promise<{ ok: boolean; error?: string }> {
  if (clientId === 'ollama') {
    stopMcpHttpBridge()
    return { ok: true }
  }
  const spec = getJsonClientSpecs().find(s => s.id === clientId)
  if (!spec) return { ok: false, error: `Cliente desconhecido: ${clientId}` }
  try {
    const config = readJsonSafe(spec.configPath)
    if (config[spec.rootKey] && typeof config[spec.rootKey] === 'object') {
      delete config[spec.rootKey][SERVER_KEY]
      writeJsonWithBackup(spec.configPath, config)
    }
    return { ok: true }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
}

export async function testMcpServer(): Promise<McpTestResult> {
  const started = Date.now()
  const bundlePath = resolveMcpBundlePath()
  if (!fs.existsSync(bundlePath)) {
    return { ok: false, toolsCount: 0, elapsedMs: 0, error: 'Bundle MCP não encontrado.' }
  }
  return new Promise(resolve => {
    const useElectronAsNode = app.isPackaged
    const cmd = useElectronAsNode ? process.execPath : 'node'
    const child = spawn(cmd, [bundlePath], {
      windowsHide: true,
      env: {
        ...process.env,
        TIER2_DATA_DIR: path.join(app.getPath('userData'), 'data'),
        ...(useElectronAsNode ? { ELECTRON_RUN_AS_NODE: '1' } : {}),
      },
      stdio: ['pipe', 'pipe', 'pipe'],
    })
    let buf = ''
    let done = false
    const finish = (result: McpTestResult) => {
      if (done) return
      done = true
      clearTimeout(timer)
      try { child.kill() } catch { /* ignore */ }
      resolve(result)
    }
    const timer = setTimeout(() => finish({ ok: false, toolsCount: 0, elapsedMs: Date.now() - started, error: 'Timeout ao testar MCP.' }), 6000)

    child.stdout?.on('data', chunk => {
      buf += chunk.toString('utf-8')
      const lines = buf.split('\n')
      buf = lines.pop() ?? ''
      for (const line of lines) {
        if (!line.trim()) continue
        try {
          const msg = JSON.parse(line)
          if (msg.id === 2 && msg.result?.tools) {
            finish({ ok: true, toolsCount: msg.result.tools.length, elapsedMs: Date.now() - started })
          }
        } catch { /* ignore */ }
      }
    })
    child.on('error', err => finish({ ok: false, toolsCount: 0, elapsedMs: Date.now() - started, error: err.message }))

    const initMsg = JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'tier2-self-test', version: '1.0.0' } },
    })
    const notifMsg = JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })
    const listMsg = JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} })
    child.stdin?.write(`${initMsg}\n${notifMsg}\n${listMsg}\n`)
  })
}

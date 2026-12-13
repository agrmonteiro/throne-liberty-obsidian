import { app, shell } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

export interface EnvironmentCheckResult {
  pythonEmbeddedOk: boolean
  pythonPath: string | null
  npcapInstalled: boolean
  npcapLoopbackOk: boolean
  npcapVersion: string | null
  ready: boolean
  readyDirectOnly: boolean
  checkedAt: number
}

export function resolveEmbeddedPython(): string | null {
  const embedded = app.isPackaged
    ? path.join(process.resourcesPath, 'python-runtime', 'python.exe')
    : path.join(app.getAppPath(), 'resources', 'python-runtime', 'python.exe')
  return fs.existsSync(embedded) ? embedded : null
}

async function queryNpcapLoopbackRegistry(): Promise<boolean | null> {
  if (process.platform !== 'win32') return false
  try {
    const { stdout } = await execFileAsync(
      'reg.exe',
      ['query', 'HKLM\\SYSTEM\\CurrentControlSet\\Services\\npcap\\Parameters', '/v', 'LoopbackAdapter'],
      { timeout: 3000, windowsHide: true },
    )
    return /\\Device\\|\{[0-9a-fA-F-]+\}/i.test(stdout)
  } catch {
    return null
  }
}

async function probeNpcapWithPython(pythonExe: string): Promise<{ loopback: boolean; version: string | null } | null> {
  const script = [
    'import ctypes as C, json, os, pathlib',
    'folder = pathlib.Path(os.environ["WINDIR"]) / "System32" / "Npcap"',
    'os.add_dll_directory(str(folder))',
    'api = C.CDLL(str(folder / "wpcap.dll"))',
    'api.pcap_lib_version.restype = C.c_char_p',
    'ver = (api.pcap_lib_version() or b"").decode(errors="replace")',
    'class If(C.Structure): pass',
    'If._fields_ = [("next", C.POINTER(If)), ("name", C.c_char_p), ("desc", C.c_char_p), ("addr", C.c_void_p), ("flags", C.c_uint)]',
    'api.pcap_findalldevs.argtypes = [C.POINTER(C.POINTER(If)), C.c_char_p]',
    'api.pcap_findalldevs.restype = C.c_int',
    'api.pcap_freealldevs.argtypes = [C.POINTER(If)]',
    'head = C.POINTER(If)(); err = C.create_string_buffer(256)',
    'rc = api.pcap_findalldevs(C.byref(head), err)',
    'has_lb = False',
    'if rc == 0:',
    '  p = head',
    '  while p:',
    '    if b"Loopback" in (p.contents.name or b""): has_lb = True; break',
    '    p = p.contents.next',
    '  api.pcap_freealldevs(head)',
    'print(json.dumps({"loopback": has_lb, "version": ver}))',
  ].join('\n')
  try {
    const { stdout } = await execFileAsync(pythonExe, ['-c', script], {
      timeout: 4000,
      windowsHide: true,
    })
    const parsed = JSON.parse(stdout.trim())
    return {
      loopback: Boolean(parsed.loopback),
      version: typeof parsed.version === 'string' && parsed.version ? parsed.version : null,
    }
  } catch {
    return null
  }
}

export async function checkCaptureEnvironment(): Promise<EnvironmentCheckResult> {
  const pythonPath = resolveEmbeddedPython()
  const pythonEmbeddedOk = Boolean(pythonPath)

  const windir = process.env.WINDIR ?? 'C:\\Windows'
  const wpcapPath = path.join(windir, 'System32', 'Npcap', 'wpcap.dll')
  const npcapInstalled = process.platform === 'win32' && fs.existsSync(wpcapPath)

  let npcapLoopbackOk = false
  let npcapVersion: string | null = null

  if (npcapInstalled) {
    const regResult = await queryNpcapLoopbackRegistry()
    if (regResult === true) {
      npcapLoopbackOk = true
    }
    if (pythonPath) {
      const probe = await probeNpcapWithPython(pythonPath)
      if (probe) {
        npcapLoopbackOk = probe.loopback || npcapLoopbackOk
        npcapVersion = probe.version
      }
    }
  }

  return {
    pythonEmbeddedOk,
    pythonPath,
    npcapInstalled,
    npcapLoopbackOk,
    npcapVersion,
    ready: pythonEmbeddedOk && npcapInstalled && npcapLoopbackOk,
    readyDirectOnly: pythonEmbeddedOk && npcapInstalled && !npcapLoopbackOk,
    checkedAt: Date.now(),
  }
}

export async function openNpcapDownloadPage(): Promise<{ ok: boolean }> {
  await shell.openExternal('https://npcap.com/#download')
  return { ok: true }
}

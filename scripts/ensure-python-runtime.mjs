import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const PYTHON_VERSION = '3.14.0'
const RUNTIME_DIR = path.join(ROOT, 'resources', 'python-runtime')
const PYTHON_EXE = path.join(RUNTIME_DIR, 'python.exe')
const DOWNLOAD_URL = `https://www.python.org/ftp/python/${PYTHON_VERSION}/python-${PYTHON_VERSION}-embed-amd64.zip`

if (fs.existsSync(PYTHON_EXE)) {
  console.log(`[python-runtime] OK: ${PYTHON_EXE}`)
  process.exit(0)
}

if (process.platform !== 'win32') {
  console.warn('[python-runtime] Runtime embarcado Windows ignorado fora do Windows.')
  process.exit(0)
}

console.log(`[python-runtime] Baixando Python ${PYTHON_VERSION} Embeddable x64 (PSF)...`)
fs.mkdirSync(RUNTIME_DIR, { recursive: true })
const tempZip = path.join(RUNTIME_DIR, `python-${PYTHON_VERSION}-embed-amd64.zip`)

const response = await fetch(DOWNLOAD_URL)
if (!response.ok) {
  throw new Error(`Falha ao baixar ${DOWNLOAD_URL}: HTTP ${response.status}`)
}
const buffer = Buffer.from(await response.arrayBuffer())
fs.writeFileSync(tempZip, buffer)

execFileSync(
  'powershell.exe',
  ['-NoProfile', '-Command', `Expand-Archive -Path '${tempZip}' -DestinationPath '${RUNTIME_DIR}' -Force`],
  { stdio: 'inherit' },
)
fs.unlinkSync(tempZip)

if (!fs.existsSync(PYTHON_EXE)) {
  throw new Error(`python.exe não encontrado após extração em ${RUNTIME_DIR}`)
}

console.log(`[python-runtime] Instalado com sucesso em ${RUNTIME_DIR}`)

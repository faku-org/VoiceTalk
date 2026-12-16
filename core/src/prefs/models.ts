import { spawn } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { DEFAULT_STT, type SttModelId } from './schema.ts'

// Models the app needs on disk. Both live in the Hugging Face cache layout
// (`models--<org>--<repo>/snapshots/<rev>/<file>`), which is where the voice
// sidecar and llama.cpp's `-hf` flag already put them.
export interface ModelSpec {
  id: 'stt' | 'lfm'
  name: string
  repo: string
  /** File that must exist in a snapshot. Null = any file counts. */
  file: string | null
  /** How the model gets installed when it is missing. */
  install: 'automatic' | 'manual'
  /** Shell command for the manual case. */
  command: string | null
}

/** The STT entry follows the selected model (mirrors the voice sidecar catalog). */
export const STT_SPECS: Record<SttModelId, ModelSpec> = {
  phonon: {
    id: 'stt',
    name: 'Reconocimiento de voz (Phonon-2.5, 156 MB, CPU)',
    repo: 'FermionResearch/Phonon-2.5',
    file: null,
    install: 'automatic',
    command: null,
  },
  canary: {
    id: 'stt',
    name: 'Reconocimiento de voz (Canary 180M Flash int8, CPU)',
    repo: 'csukuangfj/sherpa-onnx-nemo-canary-180m-flash-en-es-de-fr-int8',
    file: null,
    install: 'automatic',
    command: null,
  },
  fluid: {
    id: 'stt',
    name: 'Reconocimiento de voz (Fluid Speech Pro, GPU)',
    repo: 'FluidVoice-Labs/fluid-speech-pro',
    file: null,
    install: 'automatic',
    command: null,
  },
}

const LFM_SPEC: ModelSpec = {
  id: 'lfm',
  name: 'Modelo de decisiones (LFM3 1.7B, GGUF)',
  repo: 'LiquidAI/LFM3-1.7B-GGUF',
  file: 'LFM3-1.7B-Q4_K_M.gguf',
  install: 'manual',
  command: 'hf download LiquidAI/LFM3-1.7B-GGUF LFM3-1.7B-Q4_K_M.gguf',
}

export function modelSpecs(stt: SttModelId = DEFAULT_STT): ModelSpec[] {
  return [STT_SPECS[stt], LFM_SPEC]
}

export interface ModelStatus {
  id: ModelSpec['id']
  name: string
  repo: string
  present: boolean
  install: ModelSpec['install']
  command: string | null
  downloading: boolean
  downloadError: string | null
}

export interface ModelDownloadState {
  downloading: boolean
  error: string | null
}

const downloads = new Map<string, ModelDownloadState>()

function downloadState(id: string): ModelDownloadState {
  let state = downloads.get(id)
  if (!state) {
    state = { downloading: false, error: null }
    downloads.set(id, state)
  }
  return state
}

/** Binary of huggingface_hub's CLI: bare `hf`, or the voice project's venv when running from the repo. */
export function hfBinary(
  env: Record<string, string | undefined> = process.env,
  platform: string = process.platform,
): { cmd: string; prefix: string[] } {
  const configured = env.VT_HF?.trim()
  if (configured) return { cmd: configured, prefix: [] }
  const venv = resolve(
    process.cwd(),
    'voice',
    '.venv',
    platform === 'win32' ? 'Scripts/hf.exe' : 'bin/hf',
  )
  if (existsSync(venv)) return { cmd: venv, prefix: [] }
  return { cmd: 'hf', prefix: [] }
}

function parseRepo(repo: string): string | null {
  const clean = repo.trim()
  return /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/.test(clean) ? clean : null
}

/** Starts an asynchronous `hf download`; progress is reflected by `modelStatuses` / the state map. */
export function startModelDownload(spec: {
  id: string
  repo: string
  file: string | null
}): ModelDownloadState {
  const state = downloadState(spec.id)
  if (state.downloading) return state
  const repo = parseRepo(spec.repo)
  if (!repo) {
    state.error = 'Repositorio de Hugging Face inválido.'
    return state
  }
  state.downloading = true
  state.error = null
  const { cmd } = hfBinary()
  const args = ['download', repo, ...(spec.file ? [spec.file] : [])]
  let stderr = ''
  try {
    const child = spawn(cmd, args, {
      stdio: ['ignore', 'ignore', 'pipe'],
      windowsHide: true,
    })
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr = (stderr + chunk.toString()).slice(-1200)
    })
    child.on('error', (err) => {
      state.downloading = false
      state.error = `No se pudo ejecutar hf: ${err.message}`
    })
    child.on('close', (code) => {
      state.downloading = false
      if (code !== 0) {
        const line = stderr
          .trim()
          .split(/[\r\n]+/)
          .pop()
        state.error = line || `La descarga terminó con código ${code}.`
      }
    })
  } catch (err) {
    state.downloading = false
    state.error = err instanceof Error ? err.message : String(err)
  }
  return state
}

export function downloadModelById(
  id: string,
  stt: SttModelId = DEFAULT_STT,
): ModelDownloadState | null {
  const spec = modelSpecs(stt).find((m) => m.id === id)
  if (!spec) return null
  return startModelDownload({
    id: `${spec.id}:${spec.repo}`,
    repo: spec.repo,
    file: spec.file,
  })
}

export function resolveHubDir(
  env: Record<string, string | undefined> = process.env,
): string {
  const direct = env.HF_HUB_CACHE?.trim()
  if (direct) return direct
  const home = env.HF_HOME?.trim()
  if (home) return join(home, 'hub')
  return join(homedir(), '.cache', 'huggingface', 'hub')
}

export function isPresent(spec: ModelSpec, hubDir: string): boolean {
  const snapshots = join(
    hubDir,
    `models--${spec.repo.replace('/', '--')}`,
    'snapshots',
  )
  if (!existsSync(snapshots)) return false
  try {
    return readdirSync(snapshots).some((rev) =>
      spec.file
        ? existsSync(join(snapshots, rev, spec.file))
        : readdirSync(join(snapshots, rev)).length > 0,
    )
  } catch {
    return false
  }
}

export function modelStatuses(
  hubDir: string = resolveHubDir(),
  stt: SttModelId = DEFAULT_STT,
): ModelStatus[] {
  return modelSpecs(stt).map((spec) => {
    const state =
      downloads.get(`${spec.id}:${spec.repo}`) ?? downloads.get(spec.id)
    return {
      id: spec.id,
      name: spec.name,
      repo: spec.repo,
      present: isPresent(spec, hubDir),
      install: spec.install,
      command: spec.command,
      downloading: state?.downloading ?? false,
      downloadError: state?.error ?? null,
    }
  })
}

/** Specs for the default STT selection. */
export const MODELS: readonly ModelSpec[] = modelSpecs()

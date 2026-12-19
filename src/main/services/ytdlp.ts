// yt-dlp integration: playback fallback and downloads.
// The app ships yt-dlp and ffmpeg in Resources/bin. yt-dlp is copied to the
// user's data folder on first run so it can update itself (`yt-dlp -U`).
// yt-dlp needs a JavaScript runtime for YouTube's challenges; we point it at
// Deno if installed, otherwise at Electron's own Node runtime.
import { spawn } from 'node:child_process'
import { existsSync, copyFileSync, chmodSync, mkdirSync, statSync } from 'node:fs'
import { join, delimiter } from 'node:path'
import type { StreamSource } from '@shared/types'
import { log } from '../log'

interface ToolConfig {
  resourcesBin?: string
  dataDir?: string
  nodeRuntime?: string
  proxy?: string
}

let cfg: ToolConfig = {}
let ytdlpPath: string | null | undefined
let ffmpegPath: string | null | undefined

const EXE = process.platform === 'win32' ? '.exe' : ''
const SEARCH_PATHS = process.platform === 'win32' ? [] : ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin']

export function configureTools(c: ToolConfig): void {
  cfg = { ...cfg, ...c }
  ytdlpPath = undefined
  ffmpegPath = undefined
}

function findOnPath(name: string): string | null {
  const dirs = [...(process.env.PATH ?? '').split(delimiter), ...SEARCH_PATHS]
  for (const d of dirs) {
    const p = join(d, name + EXE)
    if (d && existsSync(p)) return p
  }
  return null
}

export function getYtdlp(): string | null {
  if (ytdlpPath !== undefined) return ytdlpPath
  ytdlpPath = null
  const bundled = cfg.resourcesBin ? join(cfg.resourcesBin, 'yt-dlp' + EXE) : null
  if (bundled && existsSync(bundled) && cfg.dataDir) {
    // Writable copy, so `yt-dlp -U` works.
    const dir = join(cfg.dataDir, 'bin')
    const target = join(dir, 'yt-dlp' + EXE)
    try {
      mkdirSync(dir, { recursive: true })
      if (!existsSync(target) || statSync(target).size === 0) {
        copyFileSync(bundled, target)
        chmodSync(target, 0o755)
      }
      ytdlpPath = target
    } catch (e) {
      log.warn('could not copy yt-dlp', e)
      ytdlpPath = bundled
    }
  } else if (bundled && existsSync(bundled)) {
    ytdlpPath = bundled
  }
  ytdlpPath ??= findOnPath('yt-dlp')
  return ytdlpPath
}

export function getFfmpeg(): string | null {
  if (ffmpegPath !== undefined) return ffmpegPath
  const bundled = cfg.resourcesBin ? join(cfg.resourcesBin, 'ffmpeg' + EXE) : null
  ffmpegPath = bundled && existsSync(bundled) ? bundled : findOnPath('ffmpeg')
  return ffmpegPath
}

function runtimeArgs(): { args: string[]; env: NodeJS.ProcessEnv } {
  const env: NodeJS.ProcessEnv = { ...process.env }
  const deno = findOnPath('deno')
  if (deno) return { args: ['--js-runtimes', `deno:${deno}`], env }
  if (cfg.nodeRuntime) {
    env.ELECTRON_RUN_AS_NODE = '1'
    return { args: ['--js-runtimes', `node:${cfg.nodeRuntime}`], env }
  }
  const node = findOnPath('node')
  if (node) return { args: ['--js-runtimes', `node:${node}`], env }
  return { args: [], env }
}

function baseArgs(): { args: string[]; env: NodeJS.ProcessEnv } {
  const rt = runtimeArgs()
  const args = ['--no-warnings', '--no-playlist', '--ignore-config', ...rt.args]
  if (cfg.proxy) args.push('--proxy', cfg.proxy)
  const ff = getFfmpeg()
  if (ff) args.push('--ffmpeg-location', ff)
  return { args, env: rt.env }
}

function run(args: string[], timeoutMs = 60000): Promise<string> {
  const bin = getYtdlp()
  if (!bin) return Promise.reject(new Error('yt-dlp is not installed'))
  const base = baseArgs()
  return new Promise((resolve, reject) => {
    const p = spawn(bin, [...base.args, ...args], { env: base.env })
    let out = ''
    let err = ''
    const t = setTimeout(() => {
      p.kill('SIGKILL')
      reject(new Error('yt-dlp timed out'))
    }, timeoutMs)
    p.stdout.on('data', (d) => (out += d))
    p.stderr.on('data', (d) => (err += d))
    p.on('error', (e) => {
      clearTimeout(t)
      reject(e)
    })
    p.on('close', (code) => {
      clearTimeout(t)
      if (code === 0) resolve(out)
      else reject(new Error(err.trim().split('\n').pop() || `yt-dlp exited with ${code}`))
    })
  })
}

interface YtdlpFormat {
  format_id: string
  url?: string
  manifest_url?: string
  protocol?: string
  vcodec?: string
  acodec?: string
  height?: number
  abr?: number
  tbr?: number
  ext?: string
}

export async function ytdlpStream(id: string, audioOnly: boolean): Promise<StreamSource> {
  const json = JSON.parse(await run(['-J', `https://www.youtube.com/watch?v=${id}`], 90000)) as {
    is_live?: boolean
    formats?: YtdlpFormat[]
  }
  const formats = json.formats ?? []
  const has = (c?: string) => !!c && c !== 'none'

  if (audioOnly) {
    const audio = formats
      .filter((f) => has(f.acodec) && !has(f.vcodec) && f.url && f.protocol?.startsWith('http'))
      .sort((a, b) => (b.abr ?? 0) - (a.abr ?? 0))
    const m4a = audio.find((f) => f.ext === 'm4a') ?? audio[0]
    if (m4a?.url) return { kind: 'progressive', url: m4a.url, client: 'ytdlp' }
  }

  const hls = formats
    .filter((f) => f.protocol?.includes('m3u8') && f.manifest_url && has(f.vcodec))
    .sort((a, b) => (b.height ?? 0) - (a.height ?? 0))
  const progressive = formats
    .filter((f) => has(f.acodec) && has(f.vcodec) && f.url && f.protocol?.startsWith('http'))
    .sort((a, b) => (b.height ?? 0) - (a.height ?? 0))

  if (hls[0] && (json.is_live || (hls[0].height ?? 0) > (progressive[0]?.height ?? 0))) {
    return { kind: 'hls', url: hls[0].manifest_url!, client: 'ytdlp' }
  }
  if (progressive[0]?.url) return { kind: 'progressive', url: progressive[0].url, client: 'ytdlp' }
  throw new Error('yt-dlp found no playable format')
}

export async function ytdlpVersion(): Promise<string | null> {
  try {
    return (await run(['--version'], 15000)).trim()
  } catch {
    return null
  }
}

export async function updateYtdlp(): Promise<string> {
  const bin = getYtdlp()
  if (!bin) throw new Error('yt-dlp is not installed')
  return new Promise((resolve, reject) => {
    const p = spawn(bin, ['-U'])
    let out = ''
    p.stdout.on('data', (d) => (out += d))
    p.stderr.on('data', (d) => (out += d))
    p.on('error', reject)
    p.on('close', () => resolve(out.trim().split('\n').pop() ?? 'done'))
  })
}

// ---------------- downloads ----------------

export interface DownloadJob {
  id: string
  videoId: string
  format: 'video' | 'audio'
  quality: string
  dir: string
  onProgress: (p: { progress: number; speed?: string; eta?: string }) => void
  onDone: (file: string) => void
  onError: (msg: string) => void
}

const running = new Map<string, ReturnType<typeof spawn>>()

export function startDownload(job: DownloadJob): void {
  const bin = getYtdlp()
  if (!bin) {
    job.onError('yt-dlp is not installed')
    return
  }
  const ff = !!getFfmpeg()
  const q = job.quality === 'best' ? '' : `[height<=${parseInt(job.quality, 10)}]`
  const base = baseArgs()
  const args = [...base.args]
  if (job.format === 'audio') {
    args.push('-f', 'ba[ext=m4a]/ba')
    if (ff) args.push('-x', '--audio-format', 'm4a', '--embed-thumbnail', '--embed-metadata')
  } else if (ff) {
    args.push(
      '-f',
      `bv*${q}[vcodec^=avc1]+ba[ext=m4a]/bv*${q}+ba/b${q}/b`,
      '--merge-output-format',
      'mp4',
      '--embed-thumbnail',
      '--embed-metadata',
      '--embed-chapters'
    )
  } else {
    args.push('-f', `b${q}/b`)
  }
  args.push(
    '-o',
    join(job.dir, '%(title).150B [%(id)s].%(ext)s'),
    '--newline',
    '--progress',
    '--progress-template',
    'download:OTPROG %(progress._percent_str)s|%(progress._speed_str)s|%(progress._eta_str)s',
    '--print',
    'after_move:OTFILE %(filepath)s',
    `https://www.youtube.com/watch?v=${job.videoId}`
  )
  mkdirSync(job.dir, { recursive: true })
  const p = spawn(bin, args, { env: base.env })
  running.set(job.id, p)
  let file = ''
  let lastErr = ''
  // Video + audio download as two parts; scale progress so the bar doesn't jump back.
  let part = 0
  let lastPct = 0
  const handle = (line: string): void => {
    const prog = line.match(/OTPROG\s*([\d.]+)%\|([^|]*)\|(.*)/)
    if (prog) {
      const pct = parseFloat(prog[1])
      if (pct + 5 < lastPct) part++
      lastPct = pct
      const parts = job.format === 'video' && ff ? 2 : 1
      const overall = Math.min(99, ((Math.min(part, parts - 1) + pct / 100) / parts) * 100)
      job.onProgress({ progress: overall, speed: prog[2].trim(), eta: prog[3].trim() })
      return
    }
    const f = line.match(/OTFILE (.+)/)
    if (f) file = f[1].trim()
    else if (/ERROR/.test(line)) lastErr = line.replace(/^.*ERROR:\s*/, '')
  }
  let buf = ''
  const onData = (d: Buffer): void => {
    buf += d.toString()
    const lines = buf.split(/\r?\n|\r/)
    buf = lines.pop() ?? ''
    lines.forEach(handle)
  }
  p.stdout.on('data', onData)
  p.stderr.on('data', onData)
  p.on('error', (e) => job.onError(e.message))
  p.on('close', (code, signal) => {
    running.delete(job.id)
    if (buf) handle(buf)
    if (signal) return // cancelled
    if (code === 0) job.onDone(file)
    else job.onError(lastErr || `yt-dlp exited with code ${code}`)
  })
}

export function cancelDownload(id: string): void {
  running.get(id)?.kill('SIGTERM')
  running.delete(id)
}

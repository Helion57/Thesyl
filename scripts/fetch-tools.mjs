// Downloads the helper tools that ship inside the app: yt-dlp (always) and a static ffmpeg (best effort).
// Runs on the Mac before `electron-builder`. Safe to re-run: skips tools that are already present.
import { createWriteStream, existsSync, mkdirSync, chmodSync, statSync, renameSync, rmSync } from 'node:fs'
import { pipeline } from 'node:stream/promises'
import { Readable } from 'node:stream'
import { createGunzip } from 'node:zlib'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { arch, platform } from 'node:process'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const bin = join(root, 'resources', 'bin')
mkdirSync(bin, { recursive: true })
const force = process.argv.includes('--force')

async function download(url, dest, { gunzip = false } = {}) {
  const tmp = dest + '.part'
  const res = await fetch(url, { redirect: 'follow' })
  if (!res.ok || !res.body) throw new Error(`${url} -> HTTP ${res.status}`)
  const body = Readable.fromWeb(res.body)
  if (gunzip) await pipeline(body, createGunzip(), createWriteStream(tmp))
  else await pipeline(body, createWriteStream(tmp))
  if (statSync(tmp).size < 100_000) throw new Error(`${url} looks too small`)
  renameSync(tmp, dest)
  chmodSync(dest, 0o755)
}

function have(p) {
  return !force && existsSync(p) && statSync(p).size > 100_000
}

const isWin = platform === 'win32'
const isLinux = platform === 'linux'
const exe = isWin ? '.exe' : ''
const ytdlpAsset = isWin ? 'yt-dlp.exe' : isLinux ? (arch === 'arm64' ? 'yt-dlp_linux_aarch64' : 'yt-dlp_linux') : 'yt-dlp_macos'
const ytdlp = join(bin, 'yt-dlp' + exe)
if (have(ytdlp)) console.log('yt-dlp: already present')
else {
  console.log(`yt-dlp: downloading ${ytdlpAsset}...`)
  await download('https://github.com/yt-dlp/yt-dlp/releases/latest/download/' + ytdlpAsset, ytdlp)
  console.log('yt-dlp: done')
}

const ffmpeg = join(bin, 'ffmpeg' + exe)
if (have(ffmpeg)) console.log('ffmpeg: already present')
else {
  const a = arch === 'arm64' ? 'arm64' : 'x64'
  try {
    console.log(`ffmpeg: downloading static build for ${a}...`)
    await download(`https://github.com/eugeneware/ffmpeg-static/releases/download/b6.0/ffmpeg-${isWin ? 'win32' : isLinux ? 'linux' : 'darwin'}-${a}.gz`, ffmpeg, { gunzip: true })
    console.log('ffmpeg: done')
  } catch (e) {
    rmSync(ffmpeg + '.part', { force: true })
    console.warn(`ffmpeg: skipped (${e.message}). The app will use a Homebrew ffmpeg if one is installed.`)
  }
}

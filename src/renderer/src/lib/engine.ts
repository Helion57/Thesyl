// Thin wrapper around Shaka Player that knows how to play Thesyl's StreamSources.
import shaka from 'shaka-player/dist/shaka-player.compiled.js'
import type { StreamSource } from '@shared/types'

shaka.polyfill.installAll()

export interface QualityOption {
  height: number
  label: string
  /** what YouTube calls this size, e.g. 1440 */
  nominal: number
  id: number
}

const decode = (b: BufferSource): string => new TextDecoder().decode(b)

/**
 * YouTube's HLS playlists need a few corrections before Shaka can play them:
 * every segment is named ".ts" even when it is raw AAC or MP4, and auto-dubbed tracks are
 * listed before the original one.
 */
function fixHlsPlaylist(text: string): string {
  if (text.includes('#EXT-X-STREAM-INF')) {
    const lines = text.split('\n')
    const isAudio = (l: string): boolean => l.startsWith('#EXT-X-MEDIA') && l.includes('TYPE=AUDIO')
    const isOriginal = (l: string): boolean => /NAME="[^"]*original/i.test(l)
    const hasOriginal = lines.some((l) => isAudio(l) && isOriginal(l))
    // One codec per resolution, for the same reason as in streams.ts.
    const size = (l: string): string => l.match(/RESOLUTION=(\d+x\d+)/)?.[1] ?? ''
    const isVariant = (l: string): boolean => l.startsWith('#EXT-X-STREAM-INF')
    const vp9 = new Set(lines.filter((l) => isVariant(l) && /vp0?9/.test(l)).map(size))
    const out: string[] = []
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i]
      if (isAudio(l) && hasOriginal && !isOriginal(l)) continue
      if (isVariant(l) && /avc1/.test(l) && vp9.has(size(l))) {
        i++ // its URL is on the next line
        continue
      }
      out.push(l)
    }
    return out.join('\n')
  }
  // playlists with an init segment hold MP4 (VP9 video)
  if (text.includes('#EXT-X-MAP')) return text.replace(/^(https:\S*\/seg)\.ts$/gm, '$1.mp4')
  // 233 and 234 are YouTube's audio-only HLS formats
  return text.replace(/^(https:\S*\/itag\/23[34]\/\S*\/seg)\.ts$/gm, '$1.aac')
}

/** YouTube's name for a size: 2560x1280 is "1440p", a 1080x1920 Short is "1080p". */
function nominal(width: number, height: number): number {
  if (!width || !height) return height
  const p = height > width ? width : Math.max(height, (width * 9) / 16)
  return [144, 240, 360, 480, 720, 1080, 1440, 2160, 4320].find((s) => Math.abs(s - p) / s < 0.04) ?? Math.round(p)
}

export class Engine {
  player: any
  video: HTMLVideoElement
  private textUrls: string[] = []
  private lifted = false
  onError: (msg: string, fatal: boolean) => void = () => {}

  constructor(video: HTMLVideoElement) {
    this.video = video
    this.player = new shaka.Player()
    this.player.configure({
      streaming: {
        bufferingGoal: 60,
        rebufferingGoal: 1.5,
        bufferBehind: 30,
        retryParameters: { maxAttempts: 4, baseDelay: 500, backoffFactor: 2, timeout: 20000 }
      },
      abr: { enabled: true, defaultBandwidthEstimate: 8_000_000, switchInterval: 4 },
      manifest: { retryParameters: { maxAttempts: 3 } },
      // Let MediaCapabilities pick codecs this computer decodes smoothly (VP9/AV1 unlock 1440p and 4K).
      preferredDecodingAttributes: ['smooth', 'powerEfficient']
    })
    const net = this.player.getNetworkingEngine()
    net.registerResponseFilter((_type: number, res: any) => {
      if (!/googlevideo\.com\/api\/manifest\/hls/.test(res.uri ?? '')) return
      const text = decode(res.data)
      if (text.startsWith('#EXTM3U')) res.data = new TextEncoder().encode(fixHlsPlaylist(text)).buffer
    })
    // undo the rename before the request leaves
    net.registerRequestFilter((_type: number, req: any) => {
      req.uris = req.uris.map((u: string) => u.replace(/(googlevideo\.com\/videoplayback\/.*\/seg)\.(?:aac|mp4)$/, '$1.ts'))
    })
    this.player.addEventListener('error', (e: any) => {
      const err = e.detail
      this.onError(`Playback error ${err?.code ?? ''} (${err?.category ?? ''})`, err?.severity === 2)
    })
  }

  async attach(): Promise<void> {
    await this.player.attach(this.video)
  }

  async load(src: StreamSource | { kind: 'file'; url: string }, start = 0, maxHeight = 0): Promise<void> {
    this.clearText()
    this.player.configure({ abr: { enabled: true, restrictions: { maxHeight: maxHeight || Infinity } } })
    if (src.kind === 'dash') {
      const uri = `data:application/dash+xml;base64,${btoa(unescape(encodeURIComponent(src.manifest)))}`
      await this.player.load(uri, start || null, 'application/dash+xml')
    } else if (src.kind === 'hls') {
      await this.player.load(src.url, start || null, 'application/x-mpegurl')
    } else {
      await this.player.load(src.url, start || null, 'video/mp4')
    }
  }

  qualities(): QualityOption[] {
    const tracks: any[] = this.player.getVariantTracks()
    const byHeight = new Map<number, any>()
    for (const t of tracks) {
      if (!t.height) continue
      const cur = byHeight.get(t.height)
      if (!cur || (t.bandwidth ?? 0) > (cur.bandwidth ?? 0)) byHeight.set(t.height, t)
    }
    const sorted = [...byHeight.values()].sort((a, b) => b.height - a.height)
    const fps = (i: number): string => (sorted[i].frameRate > 30 ? String(Math.round(sorted[i].frameRate)) : '')
    return sorted
      .map((t) => ({
        height: t.height,
        id: t.id,
        nominal: nominal(t.width, t.height)
      }))
      .map((q, i) => ({ ...q, label: `${q.nominal}p${fps(i)}${q.nominal >= 2160 ? ' 4K' : q.nominal >= 720 ? ' HD' : ''}` }))
  }

  currentHeight(): number {
    const active = (this.player.getVariantTracks() as any[]).find((t) => t.active)
    return active?.height ?? this.video.videoHeight ?? 0
  }

  isAuto(): boolean {
    return !!this.player.getConfiguration().abr.enabled
  }

  setQuality(height: number | 'auto'): void {
    if (height === 'auto') {
      this.player.configure({ abr: { enabled: true, restrictions: { maxHeight: Infinity } } })
      return
    }
    this.player.configure({ abr: { enabled: false } })
    const tracks: any[] = this.player.getVariantTracks().filter((t: any) => t.height === height)
    tracks.sort((a, b) => (b.bandwidth ?? 0) - (a.bandwidth ?? 0))
    if (tracks[0]) this.player.selectVariantTrack(tracks[0], true)
  }

  async showCaptions(vtt: string, lang: string, label: string): Promise<void> {
    this.clearText()
    const url = URL.createObjectURL(new Blob([vtt], { type: 'text/vtt' }))
    this.textUrls.push(url)
    // Native text tracks keep things simple and are styled with ::cue.
    const track = document.createElement('track')
    track.kind = 'subtitles'
    track.label = label
    track.srclang = lang
    track.src = url
    track.default = true
    track.dataset.ot = '1'
    this.video.appendChild(track)
    track.addEventListener('load', () => {
      for (const t of Array.from(this.video.textTracks)) t.mode = t.label === label ? 'showing' : 'disabled'
      this.liftCaptions(this.lifted)
    })
    track.track.mode = 'showing'
  }

  /** Move captions up while the controls are visible. */
  liftCaptions(up: boolean): void {
    this.lifted = up
    for (const t of Array.from(this.video.textTracks)) {
      for (const c of Array.from(t.cues ?? []) as VTTCue[]) {
        c.snapToLines = true
        c.line = up ? -4 : -2
      }
    }
  }

  clearText(): void {
    this.video.querySelectorAll('track[data-ot]').forEach((t) => t.remove())
    for (const u of this.textUrls) URL.revokeObjectURL(u)
    this.textUrls = []
  }

  async unload(): Promise<void> {
    this.clearText()
    await this.player.unload()
  }

  async destroy(): Promise<void> {
    this.clearText()
    await this.player.destroy()
  }
}

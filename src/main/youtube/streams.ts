// Resolves a playable stream for a video, trying several sources in order.
// YouTube regularly breaks one client or another, so we keep a chain of
// fallbacks and remember which one worked last.
import { Constants } from 'youtubei.js'
import type { StreamSource } from '@shared/types'
import { yt } from './client'
import { mintPoToken } from './potoken'
import { netFetch } from '../net'
import { log } from '../log'
import { ytdlpStream } from '../services/ytdlp'

type Client = 'VISIONOS' | 'ANDROID_VR' | 'MWEB' | 'WEB_EMBEDDED' | 'IOS' | 'TV' | 'WEB'

const NEEDS_PO_TOKEN = new Set<Client>(['MWEB', 'WEB'])
// As of December 2026 only VISIONOS hands out direct URLs that keep working past
// the first chunk without a token; the others are kept as fallbacks.
// YouTube restricts some anonymous sessions to the first chunk even there; the
// HLS version it offers the same session (VISIONOS_HLS) still plays in full.
const DEFAULT_ORDER: (Client | 'VISIONOS_HLS' | 'ytdlp' | 'invidious')[] = ['VISIONOS', 'VISIONOS_HLS', 'ANDROID_VR', 'MWEB', 'WEB_EMBEDDED', 'IOS', 'ytdlp', 'invidious']

/** googlevideo checks that the User-Agent matches the client that asked for the URL. */
export function userAgentForStreamClient(c: string | null): string | undefined {
  const C = Constants.CLIENTS as Record<string, { USER_AGENT?: string }>
  switch (c) {
    case 'VISIONOS':
      return C.VISIONOS?.USER_AGENT
    case 'ANDROID_VR':
      return C.ANDROID_VR?.USER_AGENT
    case 'IOS':
      return C.IOS?.USER_AGENT
    case 'ANDROID':
      return C.ANDROID?.USER_AGENT
    default:
      return undefined
  }
}

/** Every built-in source, for the connection check and the smoke test. */
export const BUILTIN_SOURCES: string[] = DEFAULT_ORDER.filter((c) => c !== 'invidious')
/** `avoid` list that leaves only one source. */
export const onlySource = (c: string): string[] => DEFAULT_ORDER.filter((x) => x !== c)

let lastGood: string | null = null
let invidious = ''
let preferred = 'auto'

export function configureStreams(opts: { invidious?: string; preferred?: string }): void {
  if (opts.invidious !== undefined) invidious = opts.invidious.replace(/\/+$/, '')
  if (opts.preferred !== undefined) preferred = opts.preferred
}

// Caption track URLs, captured while resolving streams/details.
const captionUrls = new Map<string, Map<string, string>>()
export function rememberCaptions(videoId: string, tracks: { id: string; url: string }[], overwrite = false): void {
  if (!tracks.length) return
  const m = captionUrls.get(videoId) ?? new Map<string, string>()
  for (const t of tracks) if (overwrite || !m.has(t.id)) m.set(t.id, t.url)
  captionUrls.set(videoId, m)
  if (captionUrls.size > 50) captionUrls.delete(captionUrls.keys().next().value!)
}
export function captionUrl(videoId: string, trackId: string): string | undefined {
  return captionUrls.get(videoId)?.get(trackId)
}

function orderFor(avoid: string[]): string[] {
  let order: string[] = [...DEFAULT_ORDER]
  if (preferred !== 'auto') order = [preferred, ...order.filter((c) => c !== preferred)]
  else if (lastGood) order = [lastGood, ...order.filter((c) => c !== lastGood)]
  if (!invidious) order = order.filter((c) => c !== 'invidious')
  return order.filter((c) => !avoid.includes(c))
}

/**
 * Fetch 1 KB from `offset`. YouTube lets every client read the start of a file
 * but refuses the rest to clients it distrusts, so callers probe the middle.
 */
async function probe(url: string, client: string, offset: number): Promise<boolean> {
  try {
    const ua = userAgentForStreamClient(client)
    const res = await netFetch(url + (url.includes('?') ? '&' : '?') + `range=${offset}-${offset + 1023}`, {
      headers: {
        ...(ua ? { 'user-agent': ua } : {}),
        origin: 'https://www.youtube.com',
        referer: 'https://www.youtube.com/'
      }
    })
    // drain the tiny body
    await res.arrayBuffer().catch(() => undefined)
    return res.ok
  } catch {
    return false
  }
}

async function fromInnertube(id: string, client: Client, audioOnly: boolean): Promise<StreamSource> {
  const y = await yt()
  let po: string | undefined
  if (NEEDS_PO_TOKEN.has(client)) {
    po = await mintPoToken(y, id)
  }
  const info = await y.getBasicInfo(id, { client, po_token: po })
  const ps = info.playability_status
  if (ps && ps.status !== 'OK') {
    throw new Error(`${ps.status}: ${ps.reason ?? 'not playable'}`)
  }
  const sd = info.streaming_data
  if (!sd) throw new Error('no streaming data')

  const caps = info.captions?.caption_tracks ?? []
  rememberCaptions(
    id,
    caps.map((c) => ({ id: c.vss_id, url: c.base_url })),
    client === 'VISIONOS' // its caption links work where the web client's come back empty
  )

  if (info.basic_info.is_live || info.basic_info.is_post_live_dvr) {
    if (sd.hls_manifest_url) return { kind: 'hls', url: sd.hls_manifest_url, client }
    throw new Error('no HLS manifest for live stream')
  }

  const usable = (sd.adaptive_formats ?? []).filter((f) => f.url || f.signature_cipher)
  if (!usable.length) {
    if (sd.hls_manifest_url) return { kind: 'hls', url: sd.hls_manifest_url, client }
    throw new Error('only SABR formats were offered')
  }

  // Check one stream URL before committing to this client.
  const sample = info.chooseFormat(audioOnly ? { type: 'audio', quality: 'best' } : { type: 'video', quality: 'best' })
  const testUrl = new URL(await sample.decipher(y.session.player))
  if (po) testUrl.searchParams.set('pot', po)
  const middle = Math.floor((sample.content_length ?? 0) / 2)
  if (!(await probe(testUrl.toString(), client, middle))) throw new Error('YouTube refused the stream (403)')

  // One codec per resolution: with both VP9 and H.264 on offer Shaka drops
  // whole resolutions (1080p went missing) instead of choosing between them.
  const vp9 = new Set(usable.filter((f) => /vp0?9/.test(f.mime_type)).map((f) => f.height))
  const manifest = await info.toDash({
    url_transformer: (url: URL) => {
      if (po) url.searchParams.set('pot', po)
      return url
    },
    format_filter: (f: any) =>
      !!f.is_drc ||
      (f.has_audio && f.audio_track && f.is_original === false) ||
      (audioOnly && f.has_video) ||
      // AV1 decodes in software on most Macs and burns battery: prefer VP9/H.264
      (typeof f.mime_type === 'string' && f.mime_type.includes('av01')) ||
      (typeof f.mime_type === 'string' && f.mime_type.includes('avc1') && vp9.has(f.height))
  })
  return { kind: 'dash', manifest, client, poToken: !!po }
}

async function fromHls(id: string): Promise<StreamSource> {
  const info = await (await yt()).getBasicInfo(id, { client: 'VISIONOS' })
  const ps = info.playability_status
  if (ps && ps.status !== 'OK') throw new Error(`${ps.status}: ${ps.reason ?? 'not playable'}`)
  const url = info.streaming_data?.hls_manifest_url
  if (!url) throw new Error('no HLS version offered')
  return { kind: 'hls', url, client: 'VISIONOS_HLS' }
}

async function fromInvidious(id: string): Promise<StreamSource> {
  const res = await netFetch(`${invidious}/api/manifest/dash/id/${id}?local=true`)
  if (!res.ok) throw new Error(`Invidious returned ${res.status}`)
  let manifest = await res.text()
  // relative proxied URLs -> absolute
  manifest = manifest.replace(/<BaseURL>\//g, `<BaseURL>${invidious}/`)
  return { kind: 'dash', manifest, client: 'invidious' }
}

export async function resolveStream(id: string, opts: { audioOnly?: boolean; avoid?: string[]; remember?: boolean }): Promise<StreamSource> {
  const errors: string[] = []
  for (const source of orderFor(opts.avoid ?? [])) {
    const started = Date.now()
    try {
      let result: StreamSource
      if (source === 'ytdlp') result = await ytdlpStream(id, !!opts.audioOnly)
      else if (source === 'VISIONOS_HLS') result = await fromHls(id)
      else if (source === 'invidious') result = await fromInvidious(id)
      else result = await fromInnertube(id, source as Client, !!opts.audioOnly)
      // Only remember fast, full-quality sources. yt-dlp is slow and low-res, so
      // one bad video must not make it the default for everything after it.
      if (opts.remember !== false && source !== 'ytdlp' && source !== 'invidious') lastGood = source
      log.info(`stream ${id} via ${source} in ${Date.now() - started}ms`)
      return result
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      errors.push(`${source}: ${msg}`)
      log.warn(`stream ${id} via ${source} failed: ${msg}`)
      // These mean the video itself can't be played; no point trying others.
      if (/LOGIN_REQUIRED.*(private|age)|UNPLAYABLE.*(removed|terminated|not available in your country)/i.test(msg)) break
      if (lastGood === source) lastGood = null
    }
  }
  const hint = errors.some((e) => /not a bot/i.test(e))
    ? 'YouTube is asking this connection to prove it is not a bot. That is common on VPNs: wait a while, or try without the VPN.\n'
    : ''
  throw new Error(`Couldn't play this video.\n${hint}${errors.join('\n')}`)
}

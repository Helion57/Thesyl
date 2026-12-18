// Hover previews: a muted-by-default-nowhere, low-resolution clip that plays inside a card with sound.
// Rules that keep it polite to YouTube (the VPN already trips bot checks) and to your ears:
//  - one preview at a time, only while the window is focused, never for live streams
//  - at least 1.2 s between two new previews; repeats hit the stream cache and cost nothing
//  - two failures in a row pause previews for five minutes
//  - volume fades in and out; while a video is playing in the player, previews stay silent
import { Engine } from './engine'
import { api } from './api'
import { useSettings } from '@/stores/settings'
import { usePlayer } from '@/stores/player'

export type PreviewState = 'idle' | 'loading' | 'playing'

interface Active {
  id: string
  seq: number
  el: HTMLVideoElement
  engine: Engine | null
  fade: ReturnType<typeof setInterval> | null
  loopFrom: number
}

let active: Active | null = null
let seq = 0
let lastStart = 0
let failures = 0
let pausedUntil = 0
const prefetched = new Map<string, number>()
let prefetchBusyUntil = 0

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/** Warm the details of a card the pointer rests on, so a click opens fast. The stream is left to the preview: one lookup, not two. */
export function hoverIntent(id: string): void {
  const now = Date.now()
  if ((prefetched.get(id) ?? 0) > now - 5 * 60_000 || now < prefetchBusyUntil) return
  prefetched.set(id, now)
  prefetchBusyUntil = now + 1200
  if (prefetched.size > 200) prefetched.delete(prefetched.keys().next().value!)
  api.prefetch(id).catch(() => undefined)
}

function fadeTo(a: Active, target: number, ms: number, done?: () => void): void {
  if (a.fade) clearInterval(a.fade)
  const from = a.el.volume
  const t0 = performance.now()
  a.fade = setInterval(() => {
    const k = Math.min(1, (performance.now() - t0) / ms)
    // squared curve feels linear to the ear
    a.el.volume = Math.max(0, Math.min(1, from + (target - from) * k))
    if (k >= 1) {
      clearInterval(a.fade!)
      a.fade = null
      done?.()
    }
  }, 16)
}

function teardown(a: Active): void {
  if (a.fade) clearInterval(a.fade)
  const eng = a.engine
  a.engine = null
  eng?.destroy().catch(() => undefined)
  a.el.pause()
  a.el.removeAttribute('src')
  a.el.load()
}

export function stopPreview(): void {
  const a = active
  if (!a) return
  active = null
  seq++
  if (a.engine && !a.el.paused && a.el.volume > 0.02) fadeTo(a, 0, 180, () => teardown(a))
  else teardown(a)
}

export async function startPreview(
  id: string,
  el: HTMLVideoElement,
  opts: { durationSec?: number; onState: (s: PreviewState) => void; onTime?: (frac: number) => void }
): Promise<void> {
  const settings = useSettings()
  const player = usePlayer()
  stopPreview()
  const mine = ++seq
  if (!settings.s.hoverPreview || Date.now() < pausedUntil || document.hidden || !document.hasFocus()) return
  const a: Active = { id, seq: mine, el, engine: null, fade: null, loopFrom: 0 }
  active = a
  const alive = (): boolean => active === a && seq === mine
  opts.onState('loading')
  try {
    const wait = lastStart + 1200 - Date.now()
    if (wait > 0) await sleep(wait)
    if (!alive()) return
    lastStart = Date.now()

    const src = await api.stream(id, { preview: true })
    if (!alive()) return
    const dur = opts.durationSec ?? 0
    const start = dur > 40 ? Math.min(Math.max(6, dur * 0.25), 120, dur - 20) : 0
    a.loopFrom = start

    const eng = new Engine(el)
    a.engine = eng
    await eng.attach()
    eng.player.configure({ streaming: { bufferingGoal: 10, rebufferingGoal: 0.4, bufferBehind: 4 } })
    await eng.load(src, start, 360)
    if (!alive()) return

    el.loop = false
    el.volume = 0
    el.muted = false
    el.addEventListener('timeupdate', () => {
      if (!alive()) return
      const span = Math.min(30, (dur || 60) - a.loopFrom)
      const t = el.currentTime - a.loopFrom
      opts.onTime?.(Math.max(0, Math.min(1, t / span)))
      if (t > span) el.currentTime = a.loopFrom // loop the clip instead of streaming on and on
    })
    await el.play().catch(async () => {
      el.muted = true // autoplay with sound refused: still show the picture
      await el.play()
    })
    if (!alive()) return
    failures = 0
    opts.onState('playing')
    // silent while something is already playing in the player
    const target = player.playing || el.muted ? 0 : Math.pow(settings.s.previewVolume, 2)
    fadeTo(a, target, 450)
  } catch (e) {
    if (!alive()) return
    console.warn('[preview] failed:', e instanceof Error ? e.message : e)
    failures++
    if (failures >= 2) pausedUntil = Date.now() + 5 * 60_000
    opts.onState('idle')
    stopPreview()
  }
}

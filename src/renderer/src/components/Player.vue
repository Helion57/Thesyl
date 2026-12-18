<script setup lang="ts">
// The one video player of the app. It lives in App.vue and is teleported into
// the watch page or the mini player, so playback never restarts when you browse.
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { useRouter } from 'vue-router'
import type { SponsorSegment, StreamSource } from '@shared/types'
import { SPONSOR_CATEGORIES } from '@shared/types'
import Icon from './Icon.vue'
import { Engine, type QualityOption } from '@/lib/engine'
import { api, plain } from '@/lib/api'
import { clock } from '@/lib/format'
import { usePlayer } from '@/stores/player'
import { useSettings } from '@/stores/settings'
import { useLibrary } from '@/stores/library'
import { useUi } from '@/stores/ui'

const props = defineProps<{ mini: boolean }>()

const player = usePlayer()
const settings = useSettings()
const lib = useLibrary()
const ui = useUi()
const router = useRouter()

const root = ref<HTMLElement | null>(null)
const video = ref<HTMLVideoElement | null>(null)
const bar = ref<HTMLElement | null>(null)
const engine = shallowRef<Engine | null>(null)

const paused = ref(true)
const buffering = ref(false)
const ended = ref(false)
const time = ref(0)
const duration = ref(0)
const bufferedEnd = ref(0)
const volume = ref(settings.s.volume)
const muted = ref(settings.s.muted)
const rate = ref(settings.s.playbackRate)
const error = ref<string | null>(null)
const source = shallowRef<StreamSource | null>(null)
const qualities = ref<QualityOption[]>([])
const currentHeight = ref(0)
const currentNominal = computed(() => qualities.value.find((q) => q.height === currentHeight.value)?.nominal ?? currentHeight.value)
const qualityAuto = ref(true)
const segments = ref<SponsorSegment[]>([])
const skipped = new Set<string>()
const manualSeg = ref<SponsorSegment | null>(null)
const controls = ref(true)
const hoverX = ref<number | null>(null)
const scrubbing = ref(false)
const menuOpen = ref<null | 'main' | 'speed' | 'quality' | 'captions' | 'stats'>(null)
const flash = ref<{ icon: string; n: number } | null>(null)
const countdown = ref(0)
const captionTrack = ref<string | null>(null)
const pip = ref(false)
const fullscreen = ref(false)
const liveEdge = ref(true)
const frameReady = ref(false)
let avoid: string[] = []
let hideTimer: ReturnType<typeof setTimeout> | null = null
let countdownTimer: ReturnType<typeof setInterval> | null = null
let lastSave = 0
let movingUntil = 0
let loadSeq = 0
let hadVideo = false
let prefetchedNext = ''

const details = computed(() => player.details)
const isLive = computed(() => !!details.value?.isLive || source.value?.kind === 'hls' && !Number.isFinite(duration.value))
const chapters = computed(() => details.value?.chapters ?? [])
const currentChapter = computed(() => {
  const c = chapters.value
  let cur = null
  for (const ch of c) if (ch.start <= time.value + 0.25) cur = ch
  return cur
})
const nextUp = computed(() => player.nextVideo())
const prevUp = computed(() => player.prevVideo())
const hoverTime = computed(() => (hoverX.value == null || !bar.value ? 0 : (hoverX.value / bar.value.clientWidth) * (duration.value || 0)))
const hoverChapter = computed(() => {
  let cur = null
  for (const ch of chapters.value) if (ch.start <= hoverTime.value) cur = ch
  return cur
})
const sbColor = (cat: string): string => SPONSOR_CATEGORIES.find((c) => c.id === cat)?.color ?? '#00d400'
const sbLabel = (cat: string): string => SPONSOR_CATEGORIES.find((c) => c.id === cat)?.label ?? cat

const heatPath = computed(() => {
  const h = details.value?.heatmap ?? []
  if (h.length < 10) return ''
  const w = 1000
  const step = w / (h.length - 1)
  let d = `M0,100 `
  h.forEach((v, i) => (d += `L${(i * step).toFixed(1)},${(100 - v * 90).toFixed(1)} `))
  return d + `L${w},100 Z`
})

const storyboard = computed(() => {
  const sb = details.value?.storyboard
  if (!sb || hoverX.value == null || !duration.value) return null
  const perSheet = sb.columns * sb.rows
  const count = sb.count || perSheet
  let idx = sb.interval > 0 ? Math.floor((hoverTime.value * 1000) / sb.interval) : Math.floor((hoverTime.value / duration.value) * count)
  idx = Math.max(0, Math.min(count - 1, idx))
  const sheet = Math.floor(idx / perSheet)
  const within = idx % perSheet
  const scale = 160 / sb.thumbWidth
  return {
    width: '160px',
    height: `${sb.thumbHeight * scale}px`,
    backgroundImage: `url("${sb.template.replace('$M', String(sheet))}")`,
    backgroundSize: `${sb.columns * 160}px ${sb.rows * sb.thumbHeight * scale}px`,
    backgroundPosition: `-${(within % sb.columns) * 160}px -${Math.floor(within / sb.columns) * sb.thumbHeight * scale}px`
  }
})

const poster = computed(() => (player.videoId ? (player.summary?.thumbnail || `https://i.ytimg.com/vi/${player.videoId}/hqdefault.jpg`) : ''))

// ------------------------------------------------------------ loading

async function loadStream(): Promise<void> {
  const id = player.videoId
  const v = video.value
  const eng = engine.value
  if (!id || !v || !eng) return
  const seq = ++loadSeq
  // Drop the previous video's last frame so a stale layer can never show through.
  frameReady.value = false
  if (hadVideo) await eng.unload().catch(() => undefined)
  if (seq !== loadSeq) return
  hadVideo = true
  error.value = null
  ended.value = false
  buffering.value = true
  segments.value = []
  skipped.clear()
  manualSeg.value = null
  captionTrack.value = null
  stopCountdown()
  try {
    let src: StreamSource | { kind: 'file'; url: string }
    if (player.localFile?.file) {
      const path = player.localFile.file.split('/').map(encodeURIComponent).join('/')
      src = { kind: 'file', url: `ot-media://local${path}` }
      source.value = null
    } else {
      const s = await api.stream(id, { audioOnly: player.audioOnly, avoid })
      if (seq !== loadSeq) return
      source.value = s
      src = s
    }
    const maxH = settings.s.quality === 'auto' ? 0 : parseInt(settings.s.quality, 10)
    let start = player.startAt
    if (!start && !player.localFile) {
      // resume where you left off, unless nearly finished
      const hist = lib.progress[id]
      if (hist && hist > 0.02 && hist < 0.92 && details.value?.durationSec) start = hist * details.value.durationSec
    }
    await eng.load(src, start, maxH)
    if (seq !== loadSeq) return
    qualityAuto.value = settings.s.quality === 'auto'
    v.playbackRate = rate.value
    v.volume = volume.value
    v.muted = muted.value
    refreshQualities()
    await v.play().catch(() => undefined)
  } catch (e) {
    if (seq !== loadSeq) return
    // We got a source but it wouldn't load: move on to the next one.
    if (source.value && !player.localFile && !avoid.includes(source.value.client) && avoid.length < 4) {
      avoid.push(source.value.client)
      source.value = null
      return loadStream()
    }
    buffering.value = false
    error.value = e instanceof Error ? e.message : String(e)
  }
}

function retryOtherSource(): void {
  if (source.value) avoid.push(source.value.client)
  loadStream()
}

function refreshQualities(): void {
  const eng = engine.value
  if (!eng) return
  qualities.value = eng.qualities()
  currentHeight.value = eng.currentHeight()
}

async function loadSegments(): Promise<void> {
  const id = player.videoId
  if (!id || !settings.s.sponsorblock || player.localFile) return
  const cats = Object.entries(settings.s.sponsorCategories)
    .filter(([, a]) => a !== 'off')
    .map(([c]) => c)
  try {
    const segs = await api.sponsorSegments(id, cats)
    if (player.videoId === id) segments.value = segs
  } catch {
    /* SponsorBlock unreachable: play normally */
  }
}

async function selectCaptions(trackId: string | null): Promise<void> {
  const eng = engine.value
  const d = details.value
  menuOpen.value = null
  if (!eng || !d) return
  if (!trackId) {
    eng.clearText()
    captionTrack.value = null
    player.captionsOn = false
    return
  }
  const t = d.captions.find((c) => c.id === trackId)
  if (!t) return
  try {
    const vtt = await api.captions(d.id, trackId)
    await eng.showCaptions(vtt, t.lang, t.label)
    captionTrack.value = trackId
    player.captionsOn = true
    settings.update({ captionsLang: t.lang })
  } catch (e) {
    ui.toast(`Couldn't load captions: ${e instanceof Error ? e.message : e}`)
  }
}

function toggleCaptions(): void {
  if (!details.value?.captions.length) return ui.toast('No captions for this video')
  selectCaptions(captionTrack.value ? null : preferredCaptions())
}

function preferredCaptions(): string | null {
  const d = details.value
  if (!d?.captions.length) return null
  const pref = settings.s.captionsLang
  const pick =
    d.captions.find((c) => c.lang === pref && !c.auto) ??
    d.captions.find((c) => c.lang === pref) ??
    d.captions.find((c) => c.lang.split('-')[0] === settings.s.language && !c.auto) ??
    d.captions.find((c) => c.lang.split('-')[0] === settings.s.language) ??
    d.captions.find((c) => !c.auto) ??
    d.captions[0]
  return pick.id
}

// ------------------------------------------------------------ controls

function toggle(): void {
  const v = video.value
  if (!v) return
  if (v.paused || ended.value) {
    if (ended.value) v.currentTime = 0
    v.play()
    flashIcon('play')
  } else {
    v.pause()
    flashIcon('pause')
  }
}

function flashIcon(icon: string): void {
  flash.value = { icon, n: Date.now() }
}

function seek(t: number): void {
  const v = video.value
  if (!v) return
  const max = Number.isFinite(v.duration) ? v.duration : seekEnd()
  v.currentTime = Math.max(0, Math.min(max - 0.1, t))
  ended.value = false
  stopCountdown()
}

function seekEnd(): number {
  const r = engine.value?.player.seekRange?.()
  return r?.end ?? video.value?.duration ?? 0
}

function setVolume(val: number): void {
  const v = video.value
  if (!v) return
  volume.value = Math.max(0, Math.min(1, val))
  v.volume = volume.value
  if (volume.value > 0 && v.muted) v.muted = muted.value = false
}

function toggleMute(): void {
  const v = video.value
  if (!v) return
  v.muted = !v.muted
  muted.value = v.muted
}

function setRate(r: number): void {
  rate.value = r
  if (video.value) video.value.playbackRate = r
  settings.update({ playbackRate: r })
  menuOpen.value = null
}

function setQuality(h: number | 'auto'): void {
  engine.value?.setQuality(h)
  qualityAuto.value = h === 'auto'
  menuOpen.value = null
  setTimeout(refreshQualities, 600)
}

async function toggleAudioOnly(): Promise<void> {
  player.audioOnly = !player.audioOnly
  settings.update({ audioOnly: player.audioOnly })
  player.startAt = video.value?.currentTime ?? 0
  menuOpen.value = null
  await loadStream()
}

async function toggleFullscreen(): Promise<void> {
  if (document.fullscreenElement) await document.exitFullscreen()
  else await root.value?.requestFullscreen()
}

async function togglePip(): Promise<void> {
  const v = video.value
  if (!v) return
  if (document.pictureInPictureElement) await document.exitPictureInPicture()
  else await v.requestPictureInPicture().catch((e) => ui.toast(`Picture-in-picture failed: ${e?.message ?? e}`))
}

// The main process asks for PiP when you switch to another app and takes it back when you return.
let autoPip = false
async function autoPictureInPicture(enter: boolean): Promise<void> {
  const v = video.value
  if (!v) return
  try {
    if (enter) {
      if (!settings.s.autoPip || document.pictureInPictureElement || v.paused || v.ended || !player.videoId) return
      await v.requestPictureInPicture()
      autoPip = true
    } else if (autoPip && document.pictureInPictureElement) {
      await document.exitPictureInPicture()
    }
  } catch {
    /* not available right now */
  } finally {
    if (!enter) autoPip = false
  }
}

function toggleTheater(): void {
  settings.update({ theaterMode: !settings.s.theaterMode })
}

function toMini(): void {
  if (props.mini) return expand()
  if (window.history.length > 1) router.back()
  else router.push('/')
}

function expand(): void {
  if (!player.videoId) return
  const query: Record<string, string> = { v: player.videoId }
  if (player.queue?.playlistId) query.list = player.queue.playlistId
  router.push({ name: 'watch', query })
}

function closeMini(): void {
  video.value?.pause()
  player.close() // unmounts this component, which destroys the engine
}

function poke(): void {
  controls.value = true
  if (hideTimer) clearTimeout(hideTimer)
  hideTimer = setTimeout(() => {
    if (!paused.value && !menuOpen.value && !scrubbing.value) controls.value = false
  }, 2600)
}

// progress bar
function barPos(e: MouseEvent): number {
  const r = bar.value!.getBoundingClientRect()
  return Math.max(0, Math.min(r.width, e.clientX - r.left))
}
function onBarMove(e: MouseEvent): void {
  hoverX.value = barPos(e)
}
function onBarDown(e: MouseEvent): void {
  if (!duration.value || !bar.value) return
  scrubbing.value = true
  const w = bar.value.clientWidth
  const apply = (ev: MouseEvent): void => {
    hoverX.value = barPos(ev)
    seek((hoverX.value / w) * duration.value)
  }
  apply(e)
  const up = (): void => {
    scrubbing.value = false
    window.removeEventListener('mousemove', apply)
    window.removeEventListener('mouseup', up)
  }
  window.addEventListener('mousemove', apply)
  window.addEventListener('mouseup', up)
}

// ------------------------------------------------------------ events

function onTime(): void {
  const v = video.value
  if (!v) return
  time.value = v.currentTime
  player.currentTime = v.currentTime
  if (v.buffered.length) {
    for (let i = 0; i < v.buffered.length; i++) {
      if (v.buffered.start(i) <= v.currentTime + 0.5) bufferedEnd.value = v.buffered.end(i)
    }
  }
  if (isLive.value) liveEdge.value = seekEnd() - v.currentTime < 15

  // SponsorBlock
  manualSeg.value = null
  for (const s of segments.value) {
    if (s.actionType !== 'skip' || v.currentTime < s.start || v.currentTime >= s.end - 0.3) continue
    const action = settings.s.sponsorCategories[s.category]
    if (action === 'skip' && !skipped.has(s.uuid)) {
      skipped.add(s.uuid)
      const from = v.currentTime
      v.currentTime = s.end
      ui.toast(`Skipped ${sbLabel(s.category).toLowerCase()}`, { label: 'Undo', run: () => seek(from) }, 5000)
    } else if (action === 'manual') manualSeg.value = s
  }

  // About to finish: warm up what plays next so the switch is instant.
  if (!isLive.value && duration.value > 60 && v.currentTime / duration.value > 0.7 && nextUp.value && prefetchedNext !== nextUp.value.id) {
    prefetchedNext = nextUp.value.id
    api.prefetch(nextUp.value.id, { stream: true }).catch(() => undefined)
  }

  // Save progress every 5 seconds
  const now = Date.now()
  if (now - lastSave > 5000 && player.summary && !isLive.value && v.currentTime > 3) {
    lastSave = now
    api.addHistory(plain(player.summary), Math.floor(v.currentTime))
    if (duration.value) lib.setProgress(player.summary.id, v.currentTime / duration.value)
  }
}

function onDuration(): void {
  const v = video.value
  if (!v) return
  duration.value = Number.isFinite(v.duration) ? v.duration : seekEnd()
  player.duration = duration.value
}

function onEnded(): void {
  ended.value = true
  if (player.summary) {
    api.addHistory(plain(player.summary), Math.floor(duration.value))
    lib.setProgress(player.summary.id, 1)
  }
  if (player.loop && !player.queue) {
    seek(0)
    video.value?.play()
    return
  }
  const next = nextUp.value
  if (!next) return
  if (player.queue) return player.goTo(next)
  countdown.value = 8
  countdownTimer = setInterval(() => {
    countdown.value--
    if (countdown.value <= 0) {
      stopCountdown()
      player.goTo(next)
    }
  }, 1000)
}

function stopCountdown(): void {
  if (countdownTimer) clearInterval(countdownTimer)
  countdownTimer = null
  countdown.value = 0
}

function cancelAutoplay(): void {
  stopCountdown()
  player.autoplayCancelled = true
}

function onKey(e: KeyboardEvent): void {
  if (!player.videoId || e.metaKey || e.altKey) return
  const t = e.target as HTMLElement
  if (/INPUT|TEXTAREA|SELECT/.test(t.tagName) || t.isContentEditable) return
  if (document.querySelector('.overlay')) return
  const v = video.value
  if (!v) return
  const k = e.key
  const handled = (): void => {
    e.preventDefault()
    poke()
  }
  if (e.ctrlKey) {
    if (k === 'ArrowLeft' || k === 'ArrowRight') {
      const c = chapters.value
      if (!c.length) return
      const i = c.findIndex((ch) => ch === currentChapter.value)
      const target = k === 'ArrowRight' ? c[i + 1] : time.value - (c[i]?.start ?? 0) > 3 ? c[i] : c[i - 1]
      if (target) seek(target.start)
      handled()
    }
    return
  }
  switch (k) {
    case ' ':
    case 'k':
    case 'K':
      toggle()
      return handled()
    case 'j':
    case 'J':
      seek(v.currentTime - 10)
      flashIcon('replay')
      return handled()
    case 'l':
    case 'L':
      seek(v.currentTime + 10)
      flashIcon('skip')
      return handled()
    case 'ArrowLeft':
      seek(v.currentTime - 5)
      return handled()
    case 'ArrowRight':
      seek(v.currentTime + 5)
      return handled()
    case 'ArrowUp':
      setVolume(volume.value + 0.05)
      flashIcon('volumeUp')
      return handled()
    case 'ArrowDown':
      setVolume(volume.value - 0.05)
      flashIcon('volumeDown')
      return handled()
    case 'm':
    case 'M':
      toggleMute()
      flashIcon(v.muted ? 'volumeOff' : 'volumeUp')
      return handled()
    case 'f':
    case 'F':
      toggleFullscreen()
      return handled()
    case 't':
    case 'T':
      if (!props.mini) toggleTheater()
      return handled()
    case 'i':
    case 'I':
      toMini()
      return handled()
    case 'c':
    case 'C':
      toggleCaptions()
      return handled()
    case '<':
      setRate(Math.max(0.25, +(rate.value - 0.25).toFixed(2)))
      return handled()
    case '>':
      setRate(Math.min(3, +(rate.value + 0.25).toFixed(2)))
      return handled()
    case ',':
      if (v.paused) seek(v.currentTime - 1 / 30)
      return handled()
    case '.':
      if (v.paused) seek(v.currentTime + 1 / 30)
      return handled()
    case 'N':
      if (e.shiftKey) player.goTo(nextUp.value)
      return handled()
    case 'P':
      if (e.shiftKey) player.goTo(prevUp.value)
      return handled()
    default:
      if (/^[0-9]$/.test(k) && duration.value) {
        seek((parseInt(k, 10) / 10) * duration.value)
        handled()
      }
  }
}

function setupMediaSession(): void {
  const ms = navigator.mediaSession
  if (!ms) return
  const d = details.value
  if (d) {
    ms.metadata = new MediaMetadata({
      title: d.title,
      artist: d.channel.name,
      album: 'Opentube',
      artwork: [{ src: `https://i.ytimg.com/vi/${d.id}/hqdefault.jpg`, sizes: '480x360', type: 'image/jpeg' }]
    })
  }
  try {
    ms.setActionHandler('enterpictureinpicture' as MediaSessionAction, () => void togglePip())
  } catch {
    /* unsupported */
  }
  ms.setActionHandler('play', () => video.value?.play())
  ms.setActionHandler('pause', () => video.value?.pause())
  ms.setActionHandler('seekbackward', () => seek(time.value - 10))
  ms.setActionHandler('seekforward', () => seek(time.value + 10))
  ms.setActionHandler('seekto', (e) => e.seekTime != null && seek(e.seekTime))
  ms.setActionHandler('nexttrack', nextUp.value ? () => player.goTo(nextUp.value) : null)
  ms.setActionHandler('previoustrack', prevUp.value ? () => player.goTo(prevUp.value) : () => seek(0))
}

// ------------------------------------------------------------ lifecycle

onMounted(async () => {
  const v = video.value!
  const eng = new Engine(v)
  eng.onError = (msg, fatal) => {
    if (!fatal) return
    // An expired or rejected stream URL: try the next source automatically, once per source.
    if (source.value && !avoid.includes(source.value.client) && avoid.length < 4) {
      ui.toast('Playback failed, trying another source…')
      player.startAt = v.currentTime
      retryOtherSource()
    } else error.value = msg
  }
  await eng.attach()
  engine.value = eng
  player.audioOnly = settings.s.audioOnly
  if (settings.s.captionsAuto) player.captionsOn = true
  v.addEventListener('play', () => {
    paused.value = false
    player.playing = true
    poke()
  })
  v.addEventListener('pause', () => {
    // The browser pauses a <video> when it changes parent (watch page <-> mini player).
    if (Date.now() < movingUntil && !v.ended) {
      v.play().catch(() => undefined)
      return
    }
    paused.value = true
    player.playing = false
    controls.value = true
  })
  v.addEventListener('waiting', () => (buffering.value = true))
  v.addEventListener('playing', () => {
    buffering.value = false
    frameReady.value = true
  })
  v.addEventListener('loadeddata', () => (frameReady.value = true))
  v.addEventListener('seeked', () => (frameReady.value = true))
  v.addEventListener('canplay', () => (buffering.value = false))
  v.addEventListener('timeupdate', onTime)
  v.addEventListener('durationchange', onDuration)
  v.addEventListener('loadedmetadata', onDuration)
  v.addEventListener('ended', onEnded)
  v.addEventListener('volumechange', () => {
    settings.s.volume = v.volume
    settings.s.muted = v.muted
  })
  v.addEventListener('enterpictureinpicture', () => (pip.value = true))
  v.addEventListener('leavepictureinpicture', () => (pip.value = false))
  eng.player.addEventListener('adaptation', refreshQualities)
  eng.player.addEventListener('variantchanged', refreshQualities)
  document.addEventListener('fullscreenchange', () => (fullscreen.value = !!document.fullscreenElement))
  window.addEventListener('keydown', onKey)
  ;(window as any).__otPip = autoPictureInPicture
  if (player.videoId) loadStream()
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey)
  delete (window as any).__otPip
  engine.value?.destroy()
})

watch(
  () => [player.videoId, player.localFile?.id],
  () => {
    avoid = []
    time.value = 0
    duration.value = 0
    bufferedEnd.value = 0
    if (player.videoId) loadStream()
  }
)

// Keep captions clear of the control bar.
watch(
  () => controls.value || paused.value || !!menuOpen.value,
  (shown) => engine.value?.liftCaptions(shown && !props.mini)
)

watch(details, (d) => {
  if (!d) return
  loadSegments()
  setupMediaSession()
  if (!duration.value && d.durationSec) duration.value = d.durationSec
  // Auto-enable captions when the user had them on.
  if (player.captionsOn && d.captions.length && !captionTrack.value) {
    selectCaptions(preferredCaptions())
  }
})

watch(
  () => player.seekReq,
  (r) => {
    if (!r) return
    seek(r.t)
    video.value?.play()
  }
)

// Moving between the watch page and the mini player re-parents the <video>;
// make sure playback carries on.
watch(
  () => props.mini,
  () => {
    const wasPlaying = !paused.value
    if (wasPlaying) movingUntil = Date.now() + 600
    nextTick(() => {
      if (wasPlaying && video.value?.paused) video.value.play().catch(() => undefined)
      repaintVideo()
    })
  },
  { flush: 'sync' }
)

// Chromium can leave a stale compositor layer behind when a hardware-decoded <video>
// changes parent; toggling its visibility for a frame forces a fresh layer.
function repaintVideo(): void {
  const v = video.value
  if (!v) return
  v.style.visibility = 'hidden'
  requestAnimationFrame(() => requestAnimationFrame(() => (v.style.visibility = '')))
}

// persist volume lazily
let volTimer: ReturnType<typeof setTimeout> | null = null
watch([volume, muted], () => {
  if (volTimer) clearTimeout(volTimer)
  volTimer = setTimeout(() => settings.update({ volume: volume.value, muted: muted.value }), 800)
})

defineExpose({ seek })
</script>

<template>
  <div
    ref="root"
    class="player"
    :class="{ mini, paused, 'show-controls': controls || paused || !!menuOpen, fullscreen, audio: player.audioOnly }"
    @mousemove="poke"
    @mouseleave="!paused && !menuOpen && (controls = false)"
  >
    <video ref="video" :class="{ ready: frameReady }" :poster="frameReady ? undefined : poster" playsinline @click="mini ? expand() : toggle()" @dblclick="!mini && toggleFullscreen()" />

    <div v-if="player.audioOnly && !mini" class="audio-badge"><Icon name="headphones" :size="18" /> Audio only</div>
    <div v-if="(buffering || (player.videoId && !frameReady)) && !error" class="loading"><div class="ring" /></div>

    <Transition name="flash">
      <div v-if="flash" :key="flash.n" class="flash"><Icon :name="flash.icon" :size="36" /></div>
    </Transition>

    <div v-if="error" class="err" :class="{ 'err-mini': mini }">
      <div class="err-box">
        <div class="err-title">This video can't be played right now</div>
        <div v-if="!mini" class="err-msg">{{ error }}</div>
        <div class="err-actions">
          <button class="btn" @click="retryOtherSource">Try another source</button>
          <button class="btn ghost" @click="avoid = []; loadStream()">Retry</button>
        </div>
      </div>
    </div>

    <button v-if="manualSeg && !mini" class="skip-btn" @click="seek(manualSeg.end)">
      Skip {{ sbLabel(manualSeg.category).toLowerCase() }} <Icon name="skip" :size="20" />
    </button>

    <div v-if="countdown > 0 && nextUp && !mini" class="upnext">
      <div class="un-label">Up next in {{ countdown }}</div>
      <div class="un-card">
        <img :src="nextUp.thumbnail" alt="" />
        <div>
          <div class="un-title clamp-2">{{ nextUp.title }}</div>
          <div class="un-ch">{{ nextUp.channel?.name }}</div>
        </div>
      </div>
      <div class="un-actions">
        <button class="btn" @click="cancelAutoplay">Cancel</button>
        <button class="btn primary" @click="stopCountdown(); player.goTo(nextUp)">Play now</button>
      </div>
    </div>

    <!-- mini player overlay -->
    <div v-if="mini" class="mini-overlay">
      <button class="icon-btn m-expand" title="Expand (i)" @click="expand"><Icon name="openNew" :size="20" /></button>
      <button class="icon-btn m-close" title="Close" @click="closeMini"><Icon name="close" :size="22" /></button>
      <div class="m-center">
        <button v-if="prevUp" class="icon-btn" @click="player.goTo(prevUp)"><Icon name="prev" :size="28" /></button>
        <button class="icon-btn big" @click="toggle"><Icon :name="paused ? 'play' : 'pause'" :size="40" /></button>
        <button class="icon-btn" :disabled="!nextUp" @click="player.goTo(nextUp)"><Icon name="next" :size="28" /></button>
      </div>
      <div class="m-bar"><div :style="{ width: (duration ? (time / duration) * 100 : 0) + '%' }" /></div>
    </div>

    <!-- full controls -->
    <div v-else class="chrome" @click.self="menuOpen = null">
      <div v-if="fullscreen && details" class="fs-title">{{ details.title }}</div>
      <div class="bottom">
        <div
          v-if="!isLive"
          ref="bar"
          class="bar"
          :class="{ scrubbing }"
          @mousemove="onBarMove"
          @mouseleave="hoverX = null"
          @mousedown="onBarDown"
        >
          <svg v-if="heatPath && hoverX != null" class="heat" viewBox="0 0 1000 100" preserveAspectRatio="none">
            <path :d="heatPath" />
          </svg>
          <div class="track">
            <div class="buffered" :style="{ width: (duration ? (bufferedEnd / duration) * 100 : 0) + '%' }" />
            <div v-if="hoverX != null" class="hovered" :style="{ width: hoverX + 'px' }" />
            <div class="played" :style="{ width: (duration ? (time / duration) * 100 : 0) + '%' }" />
            <div
              v-for="s in segments.filter((x) => x.actionType === 'skip')"
              :key="s.uuid"
              class="seg"
              :title="sbLabel(s.category)"
              :style="{ left: (s.start / duration) * 100 + '%', width: ((s.end - s.start) / duration) * 100 + '%', background: sbColor(s.category) }"
            />
            <div
              v-for="(c, i) in chapters.slice(1)"
              :key="i"
              class="gap"
              :style="{ left: (duration ? (c.start / duration) * 100 : 0) + '%' }"
            />
          </div>
          <div class="knob" :style="{ left: (duration ? (time / duration) * 100 : 0) + '%' }" />
          <div v-if="hoverX != null && duration" class="preview" :style="{ left: Math.max(80, Math.min((bar?.clientWidth ?? 0) - 80, hoverX)) + 'px' }">
            <div v-if="storyboard" class="sb" :style="storyboard" />
            <div v-if="hoverChapter" class="pv-ch">{{ hoverChapter.title }}</div>
            <div class="pv-time">{{ clock(hoverTime) }}</div>
          </div>
        </div>

        <div class="row">
          <div class="left">
            <button v-if="prevUp" class="cbtn" title="Previous (Shift+P)" @click="player.goTo(prevUp)"><Icon name="prev" :size="28" /></button>
            <button class="cbtn" :title="paused ? 'Play (k)' : 'Pause (k)'" @click="toggle">
              <Icon :name="ended ? 'replay' : paused ? 'play' : 'pause'" :size="32" />
            </button>
            <button v-if="nextUp" class="cbtn" title="Next (Shift+N)" @click="player.goTo(nextUp)"><Icon name="next" :size="28" /></button>
            <div class="vol">
              <button class="cbtn" :title="muted ? 'Unmute (m)' : 'Mute (m)'" @click="toggleMute">
                <Icon :name="muted || volume === 0 ? 'volumeOff' : volume < 0.5 ? 'volumeDown' : 'volumeUp'" :size="26" />
              </button>
              <input
                class="vol-slider"
                type="range"
                min="0"
                max="1"
                step="0.01"
                :value="muted ? 0 : volume"
                :style="{ '--v': (muted ? 0 : volume) * 100 + '%' }"
                @input="setVolume(+($event.target as HTMLInputElement).value)"
              />
            </div>
            <div v-if="isLive" class="live-ind" :class="{ behind: !liveEdge }" @click="seek(seekEnd() - 2)">
              <span class="dot" /> LIVE
            </div>
            <div v-else class="time">
              {{ clock(time) }} <span class="sep">/</span> {{ clock(duration) }}
              <span v-if="currentChapter" class="chapter">• {{ currentChapter.title }}</span>
            </div>
          </div>
          <div class="right">
            <button
              class="cbtn autoplay"
              :title="settings.s.autoplay ? 'Autoplay is on' : 'Autoplay is off'"
              @click="settings.update({ autoplay: !settings.s.autoplay })"
            >
              <span class="ap" :class="{ on: settings.s.autoplay }"><span class="ap-knob"><Icon :name="settings.s.autoplay ? 'play' : 'pause'" :size="12" /></span></span>
            </button>
            <button
              class="cbtn cc"
              :class="{ on: !!captionTrack }"
              :disabled="!details?.captions.length"
              title="Subtitles/closed captions (c)"
              @click="toggleCaptions"
            >
              <Icon name="cc" :size="26" />
            </button>
            <div class="menu-wrap">
              <button class="cbtn gear" :class="{ spin: menuOpen }" title="Settings" @click="menuOpen = menuOpen ? null : 'main'">
                <Icon name="settings" :size="26" />
                <span v-if="currentNominal >= 720" class="hd-badge">{{ currentNominal >= 2160 ? '4K' : 'HD' }}</span>
              </button>
              <div v-if="menuOpen" class="pmenu" @click.stop>
                <template v-if="menuOpen === 'main'">
                  <button class="pm-item" @click="toggleAudioOnly">
                    <Icon name="headphones" :size="22" /><span>Audio only</span>
                    <span class="switch" :class="{ on: player.audioOnly }" />
                  </button>
                  <button class="pm-item" @click="player.loop = !player.loop">
                    <Icon name="repeat" :size="22" /><span>Loop</span>
                    <span class="switch" :class="{ on: player.loop }" />
                  </button>
                  <button class="pm-item" :disabled="!details?.captions.length" @click="menuOpen = 'captions'">
                    <Icon name="cc" :size="22" /><span>Subtitles/CC ({{ details?.captions.length ?? 0 }})</span>
                    <span class="val">{{ captionTrack ? details?.captions.find((c) => c.id === captionTrack)?.label : 'Off' }}</span>
                  </button>
                  <button class="pm-item" @click="menuOpen = 'speed'">
                    <Icon name="speed" :size="22" /><span>Playback speed</span>
                    <span class="val">{{ rate === 1 ? 'Normal' : rate }}</span>
                  </button>
                  <button class="pm-item" :disabled="!qualities.length" @click="menuOpen = 'quality'">
                    <Icon name="tune" :size="22" /><span>Quality</span>
                    <span class="val">{{ qualityAuto ? `Auto (${currentNominal}p)` : `${currentNominal}p` }}</span>
                  </button>
                  <button class="pm-item" @click="menuOpen = 'stats'">
                    <Icon name="info" :size="22" /><span>Stats for nerds</span>
                  </button>
                </template>
                <template v-else-if="menuOpen === 'speed'">
                  <button class="pm-head" @click="menuOpen = 'main'"><Icon name="chevronLeft" :size="22" /> Playback speed</button>
                  <button v-for="r in [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3]" :key="r" class="pm-opt" @click="setRate(r)">
                    <Icon v-if="r === rate" name="check" :size="20" /><span v-else class="spacer" />
                    {{ r === 1 ? 'Normal' : r }}
                  </button>
                </template>
                <template v-else-if="menuOpen === 'quality'">
                  <button class="pm-head" @click="menuOpen = 'main'"><Icon name="chevronLeft" :size="22" /> Quality</button>
                  <button v-for="q in qualities" :key="q.height" class="pm-opt" @click="setQuality(q.height)">
                    <Icon v-if="!qualityAuto && q.height === currentHeight" name="check" :size="20" /><span v-else class="spacer" />
                    {{ q.label }}
                  </button>
                  <button class="pm-opt" @click="setQuality('auto')">
                    <Icon v-if="qualityAuto" name="check" :size="20" /><span v-else class="spacer" /> Auto
                  </button>
                </template>
                <template v-else-if="menuOpen === 'captions'">
                  <button class="pm-head" @click="menuOpen = 'main'"><Icon name="chevronLeft" :size="22" /> Subtitles/CC</button>
                  <button class="pm-opt" @click="selectCaptions(null)">
                    <Icon v-if="!captionTrack" name="check" :size="20" /><span v-else class="spacer" /> Off
                  </button>
                  <button v-for="c in details?.captions ?? []" :key="c.id" class="pm-opt" @click="selectCaptions(c.id)">
                    <Icon v-if="captionTrack === c.id" name="check" :size="20" /><span v-else class="spacer" />
                    {{ c.label }}
                  </button>
                </template>
                <template v-else-if="menuOpen === 'stats'">
                  <button class="pm-head" @click="menuOpen = 'main'"><Icon name="chevronLeft" :size="22" /> Stats for nerds</button>
                  <div class="stats">
                    <div><b>Video ID</b> {{ player.videoId }}</div>
                    <div><b>Source</b> {{ player.localFile ? 'Downloaded file' : `${source?.client} (${source?.kind})` }}</div>
                    <div><b>Resolution</b> {{ video?.videoWidth }}×{{ video?.videoHeight }}</div>
                    <div><b>Buffer</b> {{ Math.max(0, bufferedEnd - time).toFixed(1) }}s</div>
                    <div><b>Estimated bandwidth</b> {{ ((engine?.player.getStats?.().estimatedBandwidth ?? 0) / 1e6).toFixed(1) }} Mbps</div>
                    <div><b>Dropped frames</b> {{ engine?.player.getStats?.().droppedFrames ?? 0 }}</div>
                  </div>
                </template>
              </div>
            </div>
            <button class="cbtn" title="Miniplayer (i)" @click="toMini"><Icon name="miniplayer" :size="24" /></button>
            <button v-if="!fullscreen" class="cbtn" :title="settings.s.theaterMode ? 'Default view (t)' : 'Theater mode (t)'" @click="toggleTheater">
              <Icon name="theater" :size="26" />
            </button>
            <button class="cbtn" title="Picture-in-picture" @click="togglePip"><Icon name="pip" :size="24" /></button>
            <button class="cbtn" :title="fullscreen ? 'Exit full screen (f)' : 'Full screen (f)'" @click="toggleFullscreen">
              <Icon :name="fullscreen ? 'fullscreenExit' : 'fullscreen'" :size="28" />
            </button>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.player {
  position: relative;
  width: 100%;
  height: 100%;
  background: #000;
  overflow: hidden;
  color: #fff;
  user-select: none;
}
.player:not(.show-controls) {
  cursor: none;
}
video {
  width: 100%;
  height: 100%;
  display: block;
  object-fit: contain;
  background: #000;
  opacity: 0;
  transform: translateZ(0);
}
video.ready {
  opacity: 1;
  transition: opacity 0.35s ease;
}
.audio video {
  object-fit: cover;
  filter: brightness(0.5) blur(2px);
}
.audio-badge {
  position: absolute;
  top: 16px;
  left: 16px;
  display: flex;
  gap: 6px;
  align-items: center;
  background: rgba(0, 0, 0, 0.6);
  padding: 6px 10px;
  border-radius: 16px;
  font-size: 13px;
}
.loading {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  pointer-events: none;
}
.ring {
  width: 56px;
  height: 56px;
  border-radius: 50%;
  border: 4px solid rgba(255, 255, 255, 0.25);
  border-top-color: #fff;
  animation: spin 0.9s linear infinite;
}
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
.flash {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 64px;
  height: 64px;
  margin: -32px 0 0 -32px;
  border-radius: 50%;
  background: rgba(0, 0, 0, 0.55);
  display: flex;
  align-items: center;
  justify-content: center;
  pointer-events: none;
  opacity: 0;
}
.flash-enter-active {
  animation: flash 0.6s ease-out;
}
@keyframes flash {
  0% {
    opacity: 1;
    transform: scale(1);
  }
  100% {
    opacity: 0;
    transform: scale(1.6);
  }
}
.err {
  position: absolute;
  inset: 0;
  z-index: 6;
  background: rgba(0, 0, 0, 0.85);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
}
.err-box {
  max-width: 560px;
}
.err-mini {
  z-index: 20;
  padding: 12px;
}
.err-mini .err-title {
  font-size: 14px;
  margin-bottom: 10px;
}
.err-mini .btn {
  height: 30px;
  font-size: 13px;
  padding: 0 12px;
}
.err-title {
  font-size: 20px;
  font-weight: 500;
  margin-bottom: 8px;
}
.err-msg {
  font-size: 13px;
  color: #bbb;
  white-space: pre-wrap;
  max-height: 160px;
  overflow: auto;
  margin-bottom: 16px;
}
.err-actions {
  display: flex;
  gap: 8px;
}
.err .btn {
  color: #fff;
  background: rgba(255, 255, 255, 0.15);
}
.skip-btn {
  position: absolute;
  right: 0;
  bottom: 88px;
  background: rgba(0, 0, 0, 0.75);
  border: 1px solid rgba(255, 255, 255, 0.3);
  border-right: 0;
  padding: 10px 16px;
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 15px;
  font-weight: 500;
}
.upnext {
  position: absolute;
  inset: 0;
  background: rgba(0, 0, 0, 0.8);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 16px;
}
.un-label {
  color: #ccc;
  font-size: 15px;
}
.un-card {
  display: flex;
  gap: 16px;
  max-width: 520px;
  align-items: center;
}
.un-card img {
  width: 220px;
  aspect-ratio: 16/9;
  object-fit: cover;
  border-radius: 8px;
}
.un-title {
  font-size: 18px;
  font-weight: 500;
  line-height: 24px;
}
.un-ch {
  color: #ccc;
  margin-top: 4px;
}
.un-actions {
  display: flex;
  gap: 12px;
}
.upnext .btn {
  color: #fff;
  background: rgba(255, 255, 255, 0.15);
}
.upnext .btn.primary {
  background: #fff;
  color: #000;
}

/* controls */
.chrome {
  position: absolute;
  inset: 0;
  opacity: 0;
  transition: opacity 0.25s;
  pointer-events: none;
}
.show-controls .chrome {
  opacity: 1;
}
.chrome > * {
  pointer-events: auto;
}
.fs-title {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  padding: 24px 24px 48px;
  font-size: 20px;
  background: linear-gradient(rgba(0, 0, 0, 0.6), transparent);
  pointer-events: none;
}
.bottom {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  padding: 60px 12px 0;
  background: linear-gradient(transparent, rgba(0, 0, 0, 0.75));
}
.bar {
  position: relative;
  height: 16px;
  margin: 0 0 2px;
  cursor: pointer;
  display: flex;
  align-items: center;
}
.track {
  position: relative;
  width: 100%;
  height: 3px;
  background: rgba(255, 255, 255, 0.2);
  transition: height 0.1s;
}
.bar:hover .track,
.bar.scrubbing .track {
  height: 5px;
}
.buffered,
.hovered,
.played {
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
}
.buffered {
  background: rgba(255, 255, 255, 0.4);
}
.hovered {
  background: rgba(255, 255, 255, 0.5);
}
.played {
  background: var(--accent);
}
.seg {
  position: absolute;
  top: 0;
  bottom: 0;
  opacity: 0.85;
}
.gap {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 2px;
  margin-left: -1px;
  background: rgba(0, 0, 0, 0.9);
}
.knob {
  position: absolute;
  top: 50%;
  width: 13px;
  height: 13px;
  margin: -6.5px 0 0 -6.5px;
  border-radius: 50%;
  background: var(--accent);
  transform: scale(0);
  transition: transform 0.1s;
}
.bar:hover .knob,
.bar.scrubbing .knob {
  transform: scale(1);
}
.heat {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 9px;
  height: 40px;
  width: 100%;
  pointer-events: none;
}
.heat path {
  fill: rgba(255, 255, 255, 0.25);
}
.preview {
  position: absolute;
  bottom: 24px;
  transform: translateX(-50%);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  pointer-events: none;
}
.sb {
  border: 2px solid #fff;
  border-radius: 8px;
  background-repeat: no-repeat;
  box-shadow: 0 2px 12px rgba(0, 0, 0, 0.5);
}
.pv-ch {
  font-size: 13px;
  font-weight: 500;
  text-shadow: 0 0 4px #000;
  max-width: 220px;
  text-align: center;
}
.pv-time {
  font-size: 13px;
  font-weight: 500;
  text-shadow: 0 0 4px #000;
}
.row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  height: 48px;
}
.left,
.right {
  display: flex;
  align-items: center;
}
.cbtn {
  width: 48px;
  height: 48px;
  display: flex;
  align-items: center;
  justify-content: center;
  opacity: 0.92;
  position: relative;
}
.cbtn:hover {
  opacity: 1;
}
.cbtn:disabled {
  opacity: 0.35;
}
.cc.on::after {
  content: '';
  position: absolute;
  left: 13px;
  right: 13px;
  bottom: 10px;
  height: 3px;
  border-radius: 2px;
  background: var(--accent);
}
.gear :deep(svg) {
  transition: transform 0.25s;
}
.gear.spin :deep(svg) {
  transform: rotate(30deg);
}
.hd-badge {
  position: absolute;
  top: 10px;
  right: 6px;
  background: var(--accent);
  font-size: 8px;
  font-weight: 700;
  padding: 0 2px;
  border-radius: 2px;
  line-height: 11px;
}
.vol {
  display: flex;
  align-items: center;
}
.vol-slider {
  width: 0;
  opacity: 0;
  transition: all 0.2s;
  -webkit-appearance: none;
  appearance: none;
  height: 3px;
  background: linear-gradient(to right, #fff var(--v), rgba(255, 255, 255, 0.3) var(--v));
  border-radius: 2px;
  cursor: pointer;
}
.vol:hover .vol-slider,
.vol-slider:focus {
  width: 64px;
  opacity: 1;
  margin: 0 12px 0 4px;
}
.vol-slider::-webkit-slider-thumb {
  -webkit-appearance: none;
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: #fff;
}
.time {
  font-size: 13px;
  padding: 0 8px;
  white-space: nowrap;
  display: flex;
  align-items: center;
  gap: 4px;
}
.sep {
  opacity: 0.7;
}
.chapter {
  display: flex;
  align-items: center;
  max-width: 300px;
  overflow: hidden;
  white-space: nowrap;
  font-size: 13px;
  opacity: 0.9;
}
.live-ind {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 0 8px;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
}
.live-ind .dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #f00;
}
.live-ind.behind .dot {
  background: #888;
}
.ap {
  width: 36px;
  height: 14px;
  border-radius: 7px;
  background: rgba(255, 255, 255, 0.4);
  position: relative;
  display: block;
}
.ap-knob {
  position: absolute;
  top: -3px;
  left: -2px;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: #ccc;
  color: #000;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: transform 0.2s;
}
.ap.on .ap-knob {
  transform: translateX(18px);
  background: #fff;
}
.menu-wrap {
  position: relative;
}
.pmenu {
  position: absolute;
  right: 0;
  bottom: 56px;
  width: 300px;
  max-height: 60vh;
  overflow-y: auto;
  background: rgba(28, 28, 28, 0.92);
  backdrop-filter: blur(8px);
  border-radius: 12px;
  padding: 8px 0;
  text-shadow: none;
}
.pm-item,
.pm-opt,
.pm-head {
  display: flex;
  align-items: center;
  gap: 14px;
  width: 100%;
  height: 40px;
  padding: 0 16px;
  font-size: 14px;
  text-align: left;
}
.pm-item span:nth-child(2) {
  flex: 1;
}
.pm-item:hover,
.pm-opt:hover {
  background: rgba(255, 255, 255, 0.1);
}
.pm-item:disabled {
  opacity: 0.4;
}
.pm-head {
  border-bottom: 1px solid rgba(255, 255, 255, 0.2);
  margin-bottom: 8px;
  font-weight: 500;
}
.val {
  color: #ccc;
  font-size: 13px;
}
.spacer {
  width: 20px;
  flex: none;
}
.stats {
  padding: 0 16px 8px;
  font-size: 12px;
  line-height: 20px;
  font-family: ui-monospace, Menlo, monospace;
}
.stats b {
  display: inline-block;
  width: 130px;
  font-weight: 500;
  color: #ccc;
}

/* mini */
.mini-overlay {
  position: absolute;
  inset: 0;
  opacity: 0;
  transition: opacity 0.2s;
  background: rgba(0, 0, 0, 0.4);
}
.player.mini:hover .mini-overlay,
.player.mini.paused .mini-overlay {
  opacity: 1;
}
.m-expand {
  position: absolute;
  top: 4px;
  left: 4px;
  color: #fff;
}
.m-close {
  position: absolute;
  top: 4px;
  right: 4px;
  color: #fff;
}
.m-center {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 16px;
  pointer-events: none;
}
.m-center > * {
  pointer-events: auto;
  color: #fff;
}
.icon-btn.big {
  width: 64px;
  height: 64px;
}
.m-bar {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 3px;
  background: rgba(255, 255, 255, 0.3);
}
.m-bar div {
  height: 100%;
  background: var(--accent);
}
.mini-overlay .icon-btn:hover {
  background: rgba(255, 255, 255, 0.15);
}
</style>

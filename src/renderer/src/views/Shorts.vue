<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import type { DislikeInfo, VideoDetails, VideoItem } from '@shared/types'
import Avatar from '@/components/Avatar.vue'
import Comments from '@/components/Comments.vue'
import Icon from '@/components/Icon.vue'
import SubscribeButton from '@/components/SubscribeButton.vue'
import { api, plain } from '@/lib/api'
import { Engine } from '@/lib/engine'
import { compact, viewsText } from '@/lib/format'
import { shortsQueue } from '@/lib/shortsQueue'
import { videoMenu } from '@/lib/videoMenu'
import { useLibrary } from '@/stores/library'
import { useSettings } from '@/stores/settings'
import { useUi } from '@/stores/ui'

const route = useRoute()
const router = useRouter()
const lib = useLibrary()
const settings = useSettings()
const ui = useUi()

const videoEl = ref<HTMLVideoElement | null>(null)
const engine = shallowRef<Engine | null>(null)
const details = shallowRef<VideoDetails | null>(null)
const dislikes = ref<DislikeInfo | null>(null)
const error = ref<string | null>(null)
const buffering = ref(true)
const paused = ref(false)
const progress = ref(0)
const commentsOpen = ref(false)
const muted = ref(settings.s.muted)
const flash = ref<'play' | 'pause' | null>(null)
let extending = false
let loadSeq = 0
let flashTimer = 0

const id = computed(() => String(route.params.id ?? ''))
const index = computed(() => shortsQueue.value.findIndex((v) => v.id === id.value))
const current = computed<VideoItem>(() => {
  const queued = shortsQueue.value[index.value]
  const d = details.value?.id === id.value ? details.value : null
  // Shorts lists carry no channel, so fill it in once the details arrive.
  const channel = queued?.channel?.id ? queued.channel : d ? { id: d.channel.id, name: d.channel.name, avatar: d.channel.avatar } : undefined
  if (queued) return { ...queued, channel }
  return { type: 'video', id: id.value, title: d?.title ?? '', thumbnail: `https://i.ytimg.com/vi/${id.value}/oar2.jpg`, isShort: true, channel }
})
const likeCount = computed(() => {
  const n = dislikes.value?.likes ?? details.value?.likes
  return n ? compact(n) : 'Like'
})
const dislikeCount = computed(() => (settings.s.ryd && dislikes.value ? compact(dislikes.value.dislikes) : 'Dislike'))

function pauseMainPlayer(): void {
  document.querySelectorAll<HTMLVideoElement>('#mini-video video, #watch-player video').forEach((v) => v.pause())
}

async function start(): Promise<void> {
  if (!id.value) {
    if (!shortsQueue.value.length) await extend()
    if (shortsQueue.value[0]) router.replace(`/shorts/${shortsQueue.value[0].id}`)
    else {
      buffering.value = false
      error.value = "Couldn't load Shorts. Check your connection and try again."
    }
    return
  }
  if (index.value < 0) shortsQueue.value = [current.value, ...shortsQueue.value.filter((v) => v.id !== id.value)]
  const seq = ++loadSeq
  details.value = null
  dislikes.value = null
  error.value = null
  buffering.value = true
  progress.value = 0
  commentsOpen.value = false
  pauseMainPlayer()

  api
    .shortsInfo(id.value)
    .then((d) => {
      if (seq !== loadSeq) return
      details.value = d
      document.title = `${d.title} - Opentube`
      const related = d.related.filter((r): r is VideoItem => r.type === 'video' && (!!r.isShort || (r.durationSec ?? 999) <= 180))
      appendQueue(related.map((r) => ({ ...r, isShort: true })))
    })
    .catch(() => {})
  if (settings.s.ryd) api.dislikes(id.value).then((r) => seq === loadSeq && (dislikes.value = r)).catch(() => {})

  const avoid: string[] = []
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const src = await api.stream(id.value, { avoid })
      if (seq !== loadSeq || !engine.value) return
      try {
        await engine.value.load(src, 0, 1080)
        if (seq !== loadSeq) return
        await videoEl.value?.play().catch(() => {})
        api.addHistory(plain(current.value), 0).catch(() => {})
        break
      } catch {
        avoid.push(src.client)
      }
    } catch (e) {
      if (seq === loadSeq) error.value = e instanceof Error ? e.message : String(e)
      break
    }
  }
  if (index.value >= shortsQueue.value.length - 3) extend()
}

function appendQueue(items: VideoItem[]): void {
  const seen = new Set(shortsQueue.value.map((v) => v.id))
  const add = items.filter((v) => !seen.has(v.id))
  if (add.length) shortsQueue.value = [...shortsQueue.value, ...add]
}

async function extend(): Promise<void> {
  if (extending) return
  extending = true
  try {
    const topics = ['shorts', 'funny shorts', 'satisfying', 'cooking shorts', 'science shorts', 'music shorts', 'animals shorts']
    const q = shortsQueue.value.length ? topics[Math.floor(Math.random() * topics.length)] : 'shorts'
    const r = await api.search(q, { type: 'shorts' })
    appendQueue(r.items.filter((i): i is VideoItem => i.type === 'video').map((v) => ({ ...v, isShort: true })))
  } catch {
    /* nothing more to show */
  } finally {
    extending = false
  }
}

function go(delta: number): void {
  const next = shortsQueue.value[index.value + delta]
  if (next) router.replace(`/shorts/${next.id}`)
  else if (delta > 0) extend().then(() => shortsQueue.value[index.value + 1] && go(1))
}

function togglePlay(): void {
  const v = videoEl.value
  if (!v) return
  if (v.paused) v.play().catch(() => {})
  else v.pause()
  flash.value = v.paused ? 'pause' : 'play'
  clearTimeout(flashTimer)
  flashTimer = window.setTimeout(() => (flash.value = null), 600)
}

function toggleMute(): void {
  muted.value = !muted.value
  if (videoEl.value) videoEl.value.muted = muted.value
  settings.update({ muted: muted.value })
}

function seekBar(e: MouseEvent): void {
  const v = videoEl.value
  const el = e.currentTarget as HTMLElement
  if (!v || !v.duration) return
  const r = el.getBoundingClientRect()
  v.currentTime = ((e.clientX - r.left) / r.width) * v.duration
}

let wheelLock = 0
function onWheel(e: WheelEvent): void {
  if (commentsOpen.value && (e.target as HTMLElement).closest('.comments-panel')) return
  if (Math.abs(e.deltaY) < 30 || Date.now() < wheelLock) return
  wheelLock = Date.now() + 700
  go(e.deltaY > 0 ? 1 : -1)
}

function onKey(e: KeyboardEvent): void {
  const t = e.target as HTMLElement
  if (t.closest('input, textarea, [contenteditable]')) return
  if (e.key === 'ArrowDown' || e.key === 'j') (e.preventDefault(), go(1))
  else if (e.key === 'ArrowUp' || e.key === 'k') (e.preventDefault(), go(-1))
  else if (e.key === ' ') (e.preventDefault(), togglePlay())
  else if (e.key === 'm') toggleMute()
  else if (e.key === 'c') commentsOpen.value = !commentsOpen.value
}

function share(): void {
  api.copyText(`https://www.youtube.com/shorts/${id.value}`)
  ui.toast('Link copied to clipboard')
}

function like(): void {
  lib.toggleLike(plain(current.value))
}

onMounted(async () => {
  await nextTick()
  if (!videoEl.value) return
  const v = videoEl.value
  v.volume = settings.s.volume
  v.muted = muted.value
  v.loop = true
  v.addEventListener('waiting', () => (buffering.value = true))
  v.addEventListener('playing', () => ((buffering.value = false), (paused.value = false)))
  v.addEventListener('pause', () => (paused.value = true))
  v.addEventListener('timeupdate', () => (progress.value = v.duration ? v.currentTime / v.duration : 0))
  const e = new Engine(v)
  await e.attach()
  e.onError = (msg, fatal) => fatal && (error.value = msg)
  engine.value = e
  window.addEventListener('keydown', onKey)
  start()
})

onBeforeUnmount(() => {
  loadSeq++
  window.removeEventListener('keydown', onKey)
  engine.value?.destroy()
})

watch(id, () => engine.value && start())
</script>

<template>
  <div class="shorts" @wheel.passive="onWheel">
    <div class="stage" :class="{ 'with-comments': commentsOpen }">
      <div class="reel">
        <div class="frame">
          <img v-if="id" class="poster" :src="`https://i.ytimg.com/vi/${id}/oar2.jpg`" alt="" @error="($event.target as HTMLImageElement).style.display = 'none'" />
          <video ref="videoEl" playsinline @click="togglePlay" />
          <div v-if="buffering && !error" class="spinner on-video" />
          <div v-if="error" class="err">
            <Icon name="info" :size="32" />
            <p>{{ error }}</p>
            <button class="btn" @click="start">Try again</button>
          </div>
          <Transition name="pop"><div v-if="flash" class="flash"><Icon :name="flash" :size="40" /></div></Transition>

          <div class="top">
            <button class="ctl" @click="togglePlay"><Icon :name="paused ? 'play' : 'pause'" /></button>
            <button class="ctl" @click="toggleMute"><Icon :name="muted ? 'volumeOff' : 'volumeUp'" /></button>
          </div>

          <div class="bottom">
            <div class="chan">
              <RouterLink v-if="current.channel?.id" :to="`/channel/${current.channel.id}`" class="chan-link">
                <Avatar :src="details?.channel.avatar ?? current.channel.avatar" :name="current.channel.name" :size="36" />
                <span>{{ current.channel.name }}</span>
              </RouterLink>
              <SubscribeButton
                v-if="current.channel?.id"
                :channel="{ id: current.channel.id, name: current.channel.name, avatar: details?.channel.avatar ?? current.channel.avatar }"
              />
            </div>
            <div class="title clamp-2">{{ details?.title ?? current.title }}</div>
            <div v-if="details?.viewsText || current.views" class="views">{{ viewsText(details?.viewsText ?? current.views) }}</div>
          </div>
          <div class="bar" @click="seekBar"><div class="fill" :style="{ width: progress * 100 + '%' }" /></div>
        </div>

        <div class="actions">
          <button class="act" :class="{ on: lib.liked.has(id) }" @click="like">
            <span class="circle"><Icon :name="lib.liked.has(id) ? 'like' : 'likeOutline'" /></span>
            <span>{{ likeCount }}</span>
          </button>
          <button class="act" disabled>
            <span class="circle"><Icon name="dislikeOutline" /></span>
            <span>{{ dislikeCount }}</span>
          </button>
          <button v-if="!settings.s.hideComments" class="act" :class="{ on: commentsOpen }" @click="commentsOpen = !commentsOpen">
            <span class="circle"><Icon name="comment" /></span>
            <span>{{ details?.commentCount ?? 'Comments' }}</span>
          </button>
          <button class="act" @click="share">
            <span class="circle"><Icon name="share" /></span>
            <span>Share</span>
          </button>
          <button class="act" @click="ui.openMenu($event, videoMenu(current))">
            <span class="circle"><Icon name="moreHoriz" /></span>
          </button>
          <RouterLink class="act" :to="{ name: 'watch', query: { v: id } }" title="Open in the regular player">
            <span class="circle"><Icon name="openNew" /></span>
          </RouterLink>
        </div>
      </div>

      <aside v-if="commentsOpen" class="comments-panel">
        <div class="cp-head">
          <span>Comments</span>
          <button class="icon-btn" @click="commentsOpen = false"><Icon name="close" /></button>
        </div>
        <div class="cp-body"><Comments :key="id" :video-id="id" :count="details?.commentCount" :uploader-id="current.channel?.id" /></div>
      </aside>
    </div>

    <div class="nav">
      <button class="nav-btn" :disabled="index <= 0" title="Previous (Up arrow)" @click="go(-1)"><Icon name="expandLess" /></button>
      <button class="nav-btn" title="Next (Down arrow)" @click="go(1)"><Icon name="expandMore" /></button>
    </div>
  </div>
</template>

<style scoped>
.shorts {
  position: relative;
  height: calc(100vh - var(--topbar-h));
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
}
.stage {
  display: flex;
  gap: 16px;
  height: 100%;
  padding: 16px 0;
  align-items: stretch;
}
.reel {
  display: flex;
  align-items: flex-end;
  gap: 16px;
  height: 100%;
}
.frame {
  position: relative;
  height: 100%;
  aspect-ratio: 9 / 16;
  max-width: calc(100vw - 400px);
  border-radius: 16px;
  overflow: hidden;
  background: #000;
}
.poster,
video {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
}
video {
  cursor: pointer;
}
.on-video {
  position: absolute;
  top: 50%;
  left: 50%;
  margin: -20px 0 0 -20px;
}
.err {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  padding: 24px;
  text-align: center;
  background: rgba(0, 0, 0, 0.75);
  color: #fff;
}
.flash {
  position: absolute;
  top: 50%;
  left: 50%;
  width: 72px;
  height: 72px;
  margin: -36px 0 0 -36px;
  border-radius: 50%;
  background: rgba(0, 0, 0, 0.5);
  color: #fff;
  display: grid;
  place-items: center;
  pointer-events: none;
}
.pop-leave-active {
  transition: all 0.4s;
}
.pop-leave-to {
  opacity: 0;
  transform: scale(1.4);
}
.top {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  display: flex;
  gap: 4px;
  padding: 12px;
  background: linear-gradient(to bottom, rgba(0, 0, 0, 0.5), transparent);
  opacity: 0;
  transition: opacity 0.2s;
}
.frame:hover .top {
  opacity: 1;
}
.ctl {
  width: 40px;
  height: 40px;
  border-radius: 50%;
  color: #fff;
  display: grid;
  place-items: center;
}
.ctl:hover {
  background: rgba(255, 255, 255, 0.15);
}
.bottom {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  padding: 48px 16px 20px;
  color: #fff;
  background: linear-gradient(to top, rgba(0, 0, 0, 0.7), transparent);
  pointer-events: none;
}
.bottom a,
.bottom button {
  pointer-events: auto;
}
.chan {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 10px;
}
.chan-link {
  display: flex;
  align-items: center;
  gap: 8px;
  font-weight: 500;
  font-size: 14px;
}
.chan :deep(.btn) {
  height: 32px;
  font-size: 13px;
}
.title {
  font-size: 15px;
  line-height: 20px;
}
.views {
  font-size: 13px;
  opacity: 0.8;
  margin-top: 4px;
}
.bar {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 4px;
  cursor: pointer;
  background: rgba(255, 255, 255, 0.25);
}
.bar:hover {
  height: 8px;
}
.fill {
  height: 100%;
  background: var(--accent);
}
.actions {
  display: flex;
  flex-direction: column;
  gap: 16px;
  align-items: center;
  padding-bottom: 8px;
}
.act {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  font-weight: 500;
}
.circle {
  width: 48px;
  height: 48px;
  border-radius: 50%;
  background: var(--bg-chip);
  display: grid;
  place-items: center;
}
.act:hover:not(:disabled) .circle {
  background: var(--bg-chip-hover);
}
.act.on .circle {
  background: var(--bg-chip-active);
  color: var(--fg-chip-active);
}
.act:disabled {
  cursor: default;
}
.comments-panel {
  width: 420px;
  border-radius: 16px;
  background: var(--bg-elev);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.cp-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 16px;
  font-size: 20px;
  font-weight: 700;
  border-bottom: 1px solid var(--border);
}
.cp-body {
  flex: 1;
  overflow-y: auto;
  padding: 0 16px;
}
.nav {
  position: absolute;
  right: 24px;
  top: 50%;
  transform: translateY(-50%);
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.nav-btn {
  width: 56px;
  height: 56px;
  border-radius: 50%;
  background: var(--bg-chip);
  display: grid;
  place-items: center;
}
.nav-btn:hover:not(:disabled) {
  background: var(--bg-chip-hover);
}
.nav-btn:disabled {
  opacity: 0.3;
}
</style>

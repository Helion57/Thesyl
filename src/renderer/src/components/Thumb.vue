<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onDeactivated, ref } from 'vue'
import type { VideoItem } from '@shared/types'
import Icon from './Icon.vue'
import { useLibrary } from '@/stores/library'
import { usePlayer } from '@/stores/player'
import { useSettings } from '@/stores/settings'
import { useUi } from '@/stores/ui'
import { brandingFor, dearrowThumb } from '@/lib/branding'
import { plain } from '@/lib/api'
import { hoverIntent, startPreview, stopPreview, type PreviewState } from '@/lib/preview'

const props = withDefaults(
  defineProps<{ video: VideoItem; radius?: number; showActions?: boolean; vertical?: boolean; preview?: boolean; size?: 'mq' | 'hq' }>(),
  { radius: 12, showActions: true, vertical: false, preview: undefined, size: 'hq' }
)

const lib = useLibrary()
const player = usePlayer()
const settings = useSettings()
const ui = useUi()
const failed = ref(false)

// ---- hover preview (with sound) and prefetch
const canPreview = computed(() => (props.preview ?? (props.showActions && !props.vertical)) && !props.video.isLive && !props.video.isUpcoming && !props.video.isShort)
const pv = ref<HTMLVideoElement | null>(null)
const pvOn = ref(false)
const pvState = ref<PreviewState>('idle')
const pvFrac = ref(0)
let intentTimer: ReturnType<typeof setTimeout> | null = null
let previewTimer: ReturnType<typeof setTimeout> | null = null

function enter(): void {
  if (!canPreview.value) return
  intentTimer = setTimeout(() => hoverIntent(props.video.id), 800)
  if (!settings.s.hoverPreview) return
  previewTimer = setTimeout(async () => {
    pvOn.value = true
    await nextTick()
    if (!pv.value) return
    startPreview(props.video.id, pv.value, {
      durationSec: props.video.durationSec,
      onState: (st) => {
        pvState.value = st
        if (st === 'idle') pvOn.value = false
      },
      onTime: (f) => (pvFrac.value = f)
    })
  }, 600)
}
/** A press must not start a preview, but must not tear one down either: see the .pv styles. */
function cancelPending(): void {
  if (intentTimer) clearTimeout(intentTimer)
  if (previewTimer) clearTimeout(previewTimer)
  intentTimer = previewTimer = null
}
function leave(): void {
  cancelPending()
  if (pvOn.value) {
    stopPreview()
    pvOn.value = false
    pvState.value = 'idle'
    pvFrac.value = 0
  }
}
onBeforeUnmount(leave)
// Kept-alive pages (Home, Search...) are deactivated rather than unmounted when you open a video.
onDeactivated(leave)

const progress = computed(() => lib.progress[props.video.id] ?? 0)
const src = computed(() => {
  if (settings.s.dearrow) {
    const b = brandingFor(props.video.id)
    if (b?.thumbnailTime != null) return dearrowThumb(props.video.id, b.thumbnailTime)
  }
  if (failed.value) return `https://i.ytimg.com/vi/${props.video.id}/mqdefault.jpg`
  if (props.vertical) return props.video.thumbnail
  // Right size for the slot: small slots (sidebar, queues) get the 320px image, cards the 480px one.
  const name = props.size === 'mq' ? 'mqdefault' : 'hqdefault'
  return props.video.thumbnail.replace(/\/(hq|mq|sd)default\.jpg.*$/, `/${name}.jpg`) || props.video.thumbnail
})

function queue(e: MouseEvent): void {
  e.preventDefault()
  e.stopPropagation()
  player.addToQueue(plain(props.video))
  ui.toast('Added to queue')
}
function later(e: MouseEvent): void {
  e.preventDefault()
  e.stopPropagation()
  lib.toggleWatchLater(plain(props.video))
}
</script>

<template>
  <div class="thumb" :class="{ vertical, previewing: pvState === 'playing', loading: pvState === 'loading' }" :style="{ borderRadius: radius + 'px' }" @mouseenter="enter" @mouseleave="leave" @wheel.passive="leave" @mousedown="cancelPending" @click="leave">
    <img :src="src" loading="lazy" decoding="async" alt="" @error="failed = true" />
    <video v-if="pvOn" ref="pv" class="pv" playsinline disablepictureinpicture />
    <div v-if="pvState === 'playing'" class="pv-tag" aria-hidden="true"><i /><i /><i /><span>Preview</span></div>
    <div v-if="pvState === 'playing'" class="pv-bar"><div :style="{ width: pvFrac * 100 + '%' }" /></div>
    <div v-if="video.isLive" class="badge live">
      <Icon name="live" :size="14" />
      LIVE
    </div>
    <div v-else-if="video.isUpcoming" class="badge">UPCOMING</div>
    <div v-else-if="video.duration && !vertical" class="badge">{{ video.duration }}</div>
    <div v-if="progress > 0.01 && !video.isLive" class="progress">
      <div :style="{ width: Math.max(4, progress * 100) + '%' }" />
    </div>
    <div v-if="showActions && !vertical" class="hover-actions">
      <button :title="lib.watchLater.has(video.id) ? 'Remove from Watch later' : 'Watch later'" @click="later">
        <Icon :name="lib.watchLater.has(video.id) ? 'check' : 'watchLater'" :size="20" />
      </button>
      <button title="Add to queue" @click="queue"><Icon name="queue" :size="20" /></button>
    </div>
  </div>
</template>

<style scoped>
.thumb {
  position: relative;
  width: 100%;
  aspect-ratio: 16 / 9;
  overflow: hidden;
  background: var(--skeleton);
}
.thumb.vertical {
  aspect-ratio: 9 / 16;
}
img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.badge {
  position: absolute;
  right: 6px;
  bottom: 6px;
  background: rgba(0, 0, 0, 0.8);
  color: #fff;
  font-size: 12px;
  font-weight: 500;
  padding: 2px 4px;
  border-radius: 4px;
  display: flex;
  align-items: center;
  gap: 2px;
  letter-spacing: 0.3px;
}
.badge.live {
  background: #cc0000;
}
.progress {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 4px;
  background: rgba(255, 255, 255, 0.4);
}
.progress div {
  height: 100%;
  background: var(--accent);
}
.hover-actions {
  position: absolute;
  top: 6px;
  right: 6px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  opacity: 0;
  transition: opacity 0.15s;
}
.thumb:hover .hover-actions {
  opacity: 1;
}
.hover-actions button {
  width: 32px;
  height: 32px;
  border-radius: 4px;
  background: rgba(0, 0, 0, 0.8);
  color: #fff;
  display: flex;
  align-items: center;
  justify-content: center;
}
/* Preview layers never take the pointer. If the element you press on is removed before you let
   go, the browser drops the click and the video never opens. */
.pv,
.pv-tag,
.pv-bar {
  pointer-events: none;
}
.pv {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  background: #000;
  opacity: 0;
  transition: opacity 0.35s ease;
}
.previewing .pv {
  opacity: 1;
}
.thumb.loading::after {
  content: '';
  position: absolute;
  inset: 0;
  background: linear-gradient(100deg, transparent 30%, rgba(255, 255, 255, 0.14) 50%, transparent 70%);
  background-size: 250% 100%;
  animation: shimmer 1.1s linear infinite;
  pointer-events: none;
}
@keyframes shimmer {
  from {
    background-position: 150% 0;
  }
  to {
    background-position: -100% 0;
  }
}
.previewing .badge,
.previewing .hover-actions {
  z-index: 2;
}
.previewing .badge {
  opacity: 0;
  transition: opacity 0.2s;
}
.pv-tag {
  position: absolute;
  left: 6px;
  bottom: 8px;
  z-index: 2;
  display: flex;
  align-items: flex-end;
  gap: 2px;
  height: 20px;
  padding: 3px 7px 3px 6px;
  border-radius: 10px;
  background: rgba(0, 0, 0, 0.7);
  color: #fff;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.3px;
  animation: pop-in 0.3s var(--spring);
}
.pv-tag i {
  width: 2px;
  background: #fff;
  border-radius: 1px;
  animation: eq 0.9s ease-in-out infinite;
}
.pv-tag i:nth-child(1) { height: 5px; animation-delay: 0s; }
.pv-tag i:nth-child(2) { height: 9px; animation-delay: 0.2s; }
.pv-tag i:nth-child(3) { height: 6px; animation-delay: 0.4s; }
.pv-tag span {
  margin-left: 4px;
  align-self: center;
}
@keyframes eq {
  50% {
    transform: scaleY(0.35);
    transform-origin: bottom;
  }
}
.pv-bar {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 3px;
  z-index: 2;
  background: rgba(255, 255, 255, 0.25);
}
.pv-bar div {
  height: 100%;
  background: var(--accent);
  transition: width 0.25s linear;
}
</style>

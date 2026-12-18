<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import type { VideoDetails } from '@shared/types'
import { richText, clock } from '@/lib/format'
import { usePlayer } from '@/stores/player'

const props = defineProps<{ d: VideoDetails }>()
const expanded = ref(false)
const player = usePlayer()
const router = useRouter()
const html = computed(() => richText(props.d.description || 'No description has been added to this video.'))
const views = computed(() => {
  if (props.d.isLive) return props.d.viewsText
  if (props.d.views != null) return expanded.value ? `${props.d.views.toLocaleString()} views` : props.d.viewsText
  return props.d.viewsText
})
const date = computed(() => (expanded.value ? props.d.publishDate : props.d.published) ?? '')
const tags = computed(() => props.d.keywords.filter((k) => k.startsWith('#')).slice(0, 3))

function click(e: MouseEvent): void {
  const a = (e.target as HTMLElement).closest('a') as HTMLAnchorElement | null
  if (!a) {
    if (!expanded.value) expanded.value = true
    return
  }
  if (a.dataset.t) {
    e.preventDefault()
    player.seekTo(parseInt(a.dataset.t, 10))
    document.getElementById('main-scroll')?.scrollTo({ top: 0, behavior: 'smooth' })
  } else if (a.dataset.q) {
    e.preventDefault()
    router.push({ name: 'search', query: { search_query: a.dataset.q } })
  }
}
</script>

<template>
  <div class="desc" :class="{ expanded }" @click="click">
    <div class="top">
      <b>{{ views }}</b>
      <b>{{ date }}</b>
      <a v-for="t in tags" :key="t" href="#" :data-q="t" class="link tag">{{ t }}</a>
    </div>
    <div class="body" :class="{ 'clamp-3': !expanded }" v-html="html" />
    <template v-if="expanded">
      <div v-if="d.chapters.length" class="chapters">
        <div class="ct">Chapters</div>
        <div class="crow">
          <a v-for="c in d.chapters" :key="c.start" href="#" :data-t="Math.floor(c.start)" class="chap">
            <img v-if="c.thumbnail" :src="c.thumbnail" alt="" />
            <span class="cname clamp-2">{{ c.title }}</span>
            <span class="ctime">{{ clock(c.start) }}</span>
          </a>
        </div>
      </div>
      <div v-if="d.musicTracks.length" class="music">
        <div class="ct">Music</div>
        <div v-for="(m, i) in d.musicTracks" :key="i" class="track">
          <b>{{ m.song }}</b> <span class="muted">{{ m.artist }}</span>
        </div>
      </div>
      <div v-if="d.category" class="muted small">Category: {{ d.category }}</div>
    </template>
    <button class="more" @click.stop="expanded = !expanded">{{ expanded ? 'Show less' : '...more' }}</button>
  </div>
</template>

<style scoped>
.desc {
  background: var(--bg-desc);
  border-radius: 12px;
  padding: 12px;
  font-size: 14px;
  line-height: 20px;
  cursor: pointer;
  margin-top: 12px;
  position: relative;
}
.desc:not(.expanded):hover {
  background: var(--bg-chip-hover);
}
.desc.expanded {
  cursor: default;
}
.top {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  font-weight: 500;
}
.tag {
  color: var(--fg-2);
}
.body {
  white-space: pre-wrap;
  word-break: break-word;
}
.body :deep(.link) {
  color: #3ea6ff;
}
.more {
  font-weight: 600;
  margin-top: 4px;
}
.desc:not(.expanded) .more {
  position: absolute;
  right: 12px;
  bottom: 12px;
  background: linear-gradient(to right, transparent, var(--bg-desc) 20%);
  padding-left: 32px;
}
.chapters,
.music {
  margin: 24px 0 8px;
}
.ct {
  font-size: 18px;
  font-weight: 700;
  margin-bottom: 12px;
}
.crow {
  display: flex;
  gap: 8px;
  overflow-x: auto;
  padding-bottom: 8px;
}
.chap {
  flex: none;
  width: 168px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  border-radius: 8px;
  padding: 6px;
}
.chap:hover {
  background: var(--bg-hover);
}
.chap img {
  width: 100%;
  aspect-ratio: 16/9;
  object-fit: cover;
  border-radius: 6px;
}
.cname {
  font-weight: 500;
  font-size: 13px;
}
.ctime {
  color: #3ea6ff;
  font-size: 12px;
}
.track {
  padding: 4px 0;
}
.small {
  font-size: 12px;
  margin-top: 16px;
}
</style>

<script setup lang="ts">
import { ref, watch } from 'vue'
import type { Comment } from '@shared/types'
import CommentItem from './CommentItem.vue'
import Icon from './Icon.vue'
import { api } from '@/lib/api'
import { useInfinite } from '@/composables'

const props = defineProps<{ videoId: string; count?: string; uploaderId?: string }>()
const items = ref<Comment[]>([])
const cont = ref<string | undefined>()
const loading = ref(false)
const error = ref<string | null>(null)
const disabled = ref(false)
const total = ref<string | undefined>(props.count)
const sort = ref<'top' | 'newest'>('top')
const sortOpen = ref(false)
const sentinel = ref<HTMLElement | null>(null)

async function load(): Promise<void> {
  loading.value = true
  error.value = null
  items.value = []
  cont.value = undefined
  disabled.value = false
  try {
    const r = await api.comments(props.videoId, sort.value)
    items.value = r.items
    cont.value = r.continuation
    disabled.value = !!r.disabled
    if (r.count) total.value = r.count
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    loading.value = false
  }
}

async function more(): Promise<void> {
  if (!cont.value || loading.value) return
  loading.value = true
  try {
    const r = await api.commentsContinuation(cont.value)
    items.value.push(...r.items)
    cont.value = r.continuation
  } catch {
    cont.value = undefined
  } finally {
    loading.value = false
  }
}

useInfinite(sentinel, more, '800px')
watch(() => props.videoId, load, { immediate: true })
</script>

<template>
  <section class="comments">
    <div class="head">
      <h2>{{ total ? `${total} Comments` : 'Comments' }}</h2>
      <div class="sort-wrap">
        <button class="btn ghost" @click="sortOpen = !sortOpen"><Icon name="sort" /> Sort by</button>
        <div v-if="sortOpen" class="sort-menu" @mouseleave="sortOpen = false">
          <button :class="{ on: sort === 'top' }" @click="sort = 'top'; sortOpen = false; load()">Top comments</button>
          <button :class="{ on: sort === 'newest' }" @click="sort = 'newest'; sortOpen = false; load()">Newest first</button>
        </div>
      </div>
    </div>
    <div v-if="disabled" class="muted">Comments are turned off.</div>
    <div v-else-if="error" class="muted">Couldn't load comments. <button class="btn small" @click="load">Retry</button></div>
    <CommentItem v-for="c in items" :key="c.id" :c="c" :video-id="videoId" />
    <div v-if="loading" class="spinner" />
    <div ref="sentinel" style="height: 1px" />
  </section>
</template>

<style scoped>
.comments {
  margin-top: 24px;
}
.head {
  display: flex;
  align-items: center;
  gap: 32px;
  margin-bottom: 24px;
}
h2 {
  font-size: 20px;
  font-weight: 700;
  margin: 0;
}
.sort-wrap {
  position: relative;
}
.sort-menu {
  position: absolute;
  top: 40px;
  left: 0;
  background: var(--bg-menu);
  border-radius: 12px;
  padding: 8px 0;
  box-shadow: var(--shadow);
  z-index: 10;
  width: 200px;
}
.sort-menu button {
  display: block;
  width: 100%;
  text-align: left;
  padding: 10px 16px;
}
.sort-menu button:hover,
.sort-menu button.on {
  background: var(--bg-hover);
}
</style>

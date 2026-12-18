<script setup lang="ts">
import { computed, ref } from 'vue'
import type { Comment } from '@shared/types'
import Avatar from './Avatar.vue'
import Icon from './Icon.vue'
import { api } from '@/lib/api'
import { richText } from '@/lib/format'
import { usePlayer } from '@/stores/player'

const props = defineProps<{ c: Comment; videoId: string; reply?: boolean }>()
const player = usePlayer()
const expanded = ref(false)
const long = computed(() => props.c.text.length > 400 || props.c.text.split('\n').length > 5)
const html = computed(() => richText(props.c.text))
const replies = ref<Comment[]>([])
const repliesOpen = ref(false)
const repliesCont = ref<string | undefined>()
const loadingReplies = ref(false)

async function toggleReplies(): Promise<void> {
  repliesOpen.value = !repliesOpen.value
  if (repliesOpen.value && !replies.value.length && props.c.replies) {
    loadingReplies.value = true
    try {
      const r = await api.commentReplies(props.c.replies)
      replies.value = r.items
      repliesCont.value = r.continuation
    } finally {
      loadingReplies.value = false
    }
  }
}
async function moreReplies(): Promise<void> {
  if (!repliesCont.value) return
  loadingReplies.value = true
  try {
    const r = await api.commentReplies(repliesCont.value)
    replies.value.push(...r.items)
    repliesCont.value = r.continuation
  } finally {
    loadingReplies.value = false
  }
}
function click(e: MouseEvent): void {
  const a = (e.target as HTMLElement).closest('a') as HTMLAnchorElement | null
  if (a?.dataset.t) {
    e.preventDefault()
    player.seekTo(parseInt(a.dataset.t, 10))
    document.getElementById('main-scroll')?.scrollTo({ top: 0, behavior: 'smooth' })
  }
}
</script>

<template>
  <div class="comment" :class="{ reply }">
    <RouterLink :to="c.author.id ? `/channel/${c.author.id}` : ''" class="av">
      <Avatar :src="c.author.avatar" :name="c.author.name" :size="reply ? 24 : 40" />
    </RouterLink>
    <div class="main">
      <div v-if="c.pinned" class="pinned"><Icon name="pin" :size="14" /> Pinned</div>
      <div class="meta">
        <RouterLink :to="c.author.id ? `/channel/${c.author.id}` : ''" class="author" :class="{ uploader: c.author.isUploader }">
          {{ c.author.name }}
          <Icon v-if="c.author.verified" name="checkCircle" :size="12" />
        </RouterLink>
        <span class="time">{{ c.published }}</span>
      </div>
      <div class="text" :class="{ 'clamp-3': long && !expanded }" @click="click" v-html="html" />
      <button v-if="long" class="readmore" @click="expanded = !expanded">{{ expanded ? 'Show less' : 'Read more' }}</button>
      <div class="actions">
        <Icon name="likeOutline" :size="16" />
        <span class="likes">{{ c.likes ?? '' }}</span>
        <Icon name="dislikeOutline" :size="16" class="dim" />
        <span v-if="c.hearted" class="heart" title="Hearted by the creator"><Icon name="heart" :size="14" /></span>
      </div>
      <button v-if="c.replyCount && c.replies" class="replies-btn" @click="toggleReplies">
        <Icon :name="repliesOpen ? 'expandLess' : 'expandMore'" />
        {{ c.replyCount }} {{ c.replyCount === 1 ? 'reply' : 'replies' }}
      </button>
      <div v-if="repliesOpen" class="reply-list">
        <CommentItem v-for="r in replies" :key="r.id" :c="r" :video-id="videoId" reply />
        <div v-if="loadingReplies" class="spinner" style="margin: 8px 0; width: 24px; height: 24px" />
        <button v-if="repliesCont && !loadingReplies" class="replies-btn" @click="moreReplies">
          <Icon name="chevronRight" /> Show more replies
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.comment {
  display: flex;
  gap: 16px;
  margin-bottom: 20px;
}
.comment.reply {
  gap: 12px;
  margin: 12px 0 0;
}
.av {
  flex: none;
}
.main {
  flex: 1;
  min-width: 0;
}
.pinned {
  font-size: 12px;
  color: var(--fg-2);
  display: flex;
  align-items: center;
  gap: 4px;
  margin-bottom: 4px;
}
.meta {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-bottom: 2px;
}
.author {
  font-size: 13px;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
.author.uploader {
  background: var(--bg-chip-hover);
  padding: 1px 6px;
  border-radius: 12px;
}
.time {
  font-size: 12px;
  color: var(--fg-2);
}
.text {
  font-size: 14px;
  line-height: 20px;
  white-space: pre-wrap;
  word-break: break-word;
}
.text :deep(.link) {
  color: #3ea6ff;
}
.readmore {
  font-weight: 500;
  color: var(--fg-2);
  margin-top: 4px;
}
.actions {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--fg-2);
  font-size: 12px;
  margin-top: 6px;
}
.likes {
  margin-right: 8px;
}
.dim {
  opacity: 0.6;
}
.heart {
  color: #f33;
}
.replies-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 36px;
  padding: 0 12px 0 6px;
  border-radius: 18px;
  color: #3ea6ff;
  font-weight: 500;
  margin-top: 4px;
}
.replies-btn:hover {
  background: rgba(62, 166, 255, 0.15);
}
</style>

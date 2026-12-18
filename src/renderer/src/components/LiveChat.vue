<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, watch } from 'vue'
import type { LiveChatMessage } from '@shared/types'
import Avatar from './Avatar.vue'
import Icon from './Icon.vue'
import { api, onEvent } from '@/lib/api'

const props = defineProps<{ videoId: string }>()
const messages = ref<LiveChatMessage[]>([])
const open = ref(true)
const list = ref<HTMLElement | null>(null)
const stick = ref(true)
const failed = ref(false)

const off = onEvent('livechat:messages', async (msgs) => {
  messages.value = [...messages.value, ...msgs].slice(-300)
  if (stick.value) {
    await nextTick()
    if (list.value) list.value.scrollTop = list.value.scrollHeight
  }
})

function onScroll(): void {
  const el = list.value
  if (el) stick.value = el.scrollHeight - el.scrollTop - el.clientHeight < 40
}

async function start(): Promise<void> {
  messages.value = []
  failed.value = false
  try {
    failed.value = !(await api.liveChatStart(props.videoId))
  } catch {
    failed.value = true
  }
}

watch(() => props.videoId, start, { immediate: true })
onBeforeUnmount(() => {
  off()
  api.liveChatStop()
})
</script>

<template>
  <div class="chat" :class="{ closed: !open }">
    <div class="head">
      <span>Live chat</span>
      <button class="icon-btn" @click="open = !open"><Icon :name="open ? 'close' : 'comment'" :size="20" /></button>
    </div>
    <div v-if="open" ref="list" class="list" @scroll="onScroll">
      <div v-if="failed" class="muted pad">Live chat isn't available for this stream.</div>
      <div v-else-if="!messages.length" class="muted pad">Waiting for messages…</div>
      <div v-for="m in messages" :key="m.id" class="msg" :class="{ paid: !!m.amount }" :style="m.amount && m.color ? { background: m.color } : {}">
        <Avatar :src="m.avatar" :name="m.author" :size="24" />
        <div>
          <span class="author" :class="{ mod: m.isModerator, owner: m.isOwner, member: m.isMember }">{{ m.author }}</span>
          <span v-if="m.amount" class="amount">{{ m.amount }}</span>
          <span class="text">{{ m.text }}</span>
        </div>
      </div>
    </div>
    <button v-if="open && !stick" class="jump" @click="stick = true; list && (list.scrollTop = list.scrollHeight)">
      <Icon name="expandMore" :size="20" />
    </button>
  </div>
</template>

<style scoped>
.chat {
  border: 1px solid var(--border);
  border-radius: 12px;
  display: flex;
  flex-direction: column;
  height: 560px;
  margin-bottom: 16px;
  position: relative;
  overflow: hidden;
}
.chat.closed {
  height: auto;
}
.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 4px 8px 4px 16px;
  border-bottom: 1px solid var(--border);
  font-size: 16px;
}
.list {
  flex: 1;
  overflow-y: auto;
  padding: 8px 0;
}
.msg {
  display: flex;
  gap: 12px;
  padding: 4px 16px;
  font-size: 13px;
  line-height: 18px;
}
.msg.paid {
  margin: 4px 8px;
  border-radius: 6px;
  padding: 8px;
  color: #000;
}
.author {
  color: var(--fg-2);
  margin-right: 8px;
  font-weight: 500;
}
.author.mod {
  color: #5e84f1;
}
.author.owner {
  background: #ffd600;
  color: #000;
  padding: 0 4px;
  border-radius: 2px;
}
.author.member {
  color: #2ba640;
}
.amount {
  font-weight: 700;
  margin-right: 8px;
}
.pad {
  padding: 16px;
}
.jump {
  position: absolute;
  bottom: 12px;
  left: 50%;
  transform: translateX(-50%);
  width: 36px;
  height: 36px;
  border-radius: 50%;
  background: var(--bg-menu);
  box-shadow: var(--shadow);
  display: flex;
  align-items: center;
  justify-content: center;
}
</style>

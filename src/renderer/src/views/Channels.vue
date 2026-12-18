<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import Avatar from '@/components/Avatar.vue'
import Icon from '@/components/Icon.vue'
import SubscribeButton from '@/components/SubscribeButton.vue'
import { useLibrary } from '@/stores/library'

const lib = useLibrary()
const q = ref('')
const sort = ref<'az' | 'recent'>('az')

const list = computed(() => {
  const f = q.value.trim().toLowerCase()
  const out = lib.subscriptions.filter((s) => !f || s.name.toLowerCase().includes(f))
  return sort.value === 'az' ? [...out].sort((a, b) => a.name.localeCompare(b.name)) : [...out].sort((a, b) => b.addedAt - a.addedAt)
})

onMounted(() => (document.title = 'All subscriptions - Opentube'))
</script>

<template>
  <div class="page-narrow channels">
    <h1 class="page-title">All subscriptions</h1>
    <div class="bar">
      <div class="search">
        <Icon name="search" :size="20" />
        <input v-model="q" placeholder="Search subscriptions" />
      </div>
      <select v-model="sort" class="input sel">
        <option value="az">A to Z</option>
        <option value="recent">Recently added</option>
      </select>
      <span class="muted">{{ lib.subscriptions.length }} channels</span>
    </div>
    <div v-if="!lib.subscriptions.length" class="empty">
      <p>You haven't subscribed to anyone yet.</p>
      <RouterLink to="/settings#data" class="btn">Import subscriptions</RouterLink>
    </div>
    <div v-for="s in list" :key="s.id" class="row">
      <RouterLink :to="`/channel/${s.id}`" class="who">
        <Avatar :src="s.avatar" :name="s.name" :size="88" />
        <div>
          <div class="name">{{ s.name }}</div>
          <div class="muted small">Subscribed {{ new Date(s.addedAt).toLocaleDateString() }}</div>
        </div>
      </RouterLink>
      <SubscribeButton :channel="{ id: s.id, name: s.name, avatar: s.avatar }" />
    </div>
  </div>
</template>

<style scoped>
.bar {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 16px;
}
.search {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 1;
  max-width: 400px;
  height: 40px;
  padding: 0 14px;
  border-radius: 20px;
  background: var(--bg-hover);
  color: var(--fg-2);
}
.search input {
  flex: 1;
  background: transparent;
  border: 0;
  outline: none;
  color: var(--fg);
}
.sel {
  width: auto;
}
.row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 12px 0;
}
.who {
  display: flex;
  align-items: center;
  gap: 24px;
  min-width: 0;
}
.name {
  font-size: 18px;
  font-weight: 500;
}
.small {
  font-size: 13px;
  margin-top: 4px;
}
</style>

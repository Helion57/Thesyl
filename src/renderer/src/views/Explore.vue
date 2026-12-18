<script setup lang="ts">
import { ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import type { FeedItem } from '@shared/types'
import FeedGrid from '@/components/FeedGrid.vue'
import Icon from '@/components/Icon.vue'
import { api } from '@/lib/api'

defineOptions({ name: 'Explore' })
const route = useRoute()
const items = ref<FeedItem[]>([])
const cont = ref<string | undefined>()
const loading = ref(false)
const error = ref<string | null>(null)
const ICON: Record<string, string> = { Music: 'music', Gaming: 'gaming', News: 'news', Sports: 'sports', Learning: 'learning', Podcasts: 'podcasts' }

async function load(): Promise<void> {
  const cat = String(route.params.cat ?? '')
  if (!cat) return
  loading.value = true
  error.value = null
  items.value = []
  try {
    const r = await api.explore(cat)
    items.value = r.items
    cont.value = r.continuation
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    loading.value = false
  }
}
async function more(): Promise<void> {
  if (!cont.value) return
  loading.value = true
  try {
    const r = await api.continuation(cont.value)
    items.value.push(...r.items)
    cont.value = r.continuation
  } catch {
    cont.value = undefined
  } finally {
    loading.value = false
  }
}
watch(() => route.params.cat, load, { immediate: true })
</script>

<template>
  <div class="page">
    <h1 class="page-title"><Icon :name="ICON[String(route.params.cat)] ?? 'explore'" :size="36" /> {{ route.params.cat }}</h1>
    <div v-if="error" class="error-box">{{ error }}</div>
    <FeedGrid :items="items" :loading="loading" :has-more="!!cont" @more="more" />
  </div>
</template>

<style scoped>
.page-title {
  display: flex;
  align-items: center;
  gap: 16px;
}
</style>

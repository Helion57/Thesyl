<script setup lang="ts">
import { computed } from 'vue'
import { useLibrary } from '@/stores/library'
import Icon from './Icon.vue'
const props = defineProps<{ channel: { id: string; name: string; avatar?: string } }>()
const lib = useLibrary()
const subscribed = computed(() => lib.isSubscribed(props.channel.id))
</script>

<template>
  <button class="btn sub" :class="{ primary: !subscribed }" @click.prevent="lib.toggleSubscribe(channel)">
    <Icon v-if="subscribed" name="bell" :size="20" />
    {{ subscribed ? 'Subscribed' : 'Subscribe' }}
  </button>
</template>

<style scoped>
.sub {
  flex: none;
}
</style>

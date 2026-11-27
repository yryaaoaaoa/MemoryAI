<script setup lang="ts">
import { useRoute } from 'vue-router'
import { useAuthStore } from './stores/auth.store'

const auth = useAuthStore()
const route = useRoute()
</script>

<template>
  <p v-if="!auth.checked || !route.matched.length" class="app-loading" role="status">正在加载…</p>
  <router-view v-else />
</template>

<style scoped>
.app-loading { padding: 24px; color: var(--text-mut); }
</style>

<script setup lang="ts">
import type { ChatSessionDTO } from '@/api/rag.api'

defineProps<{ sessions: ChatSessionDTO[]; sessionId?: number; deleting: boolean }>()
const emit = defineEmits<{ select: [id: number]; delete: [id: number] }>()
const open = defineModel<boolean>({ required: true })
</script>

<template>
  <el-dialog v-model="open" title="会话列表" width="400px">
    <div v-if="!sessions.length" style="color:var(--text-mut)">暂无历史会话</div>
    <div v-for="s in sessions" :key="s.id" class="sess-entry" :class="{ 'is-current': s.id === sessionId }">
      <button class="sess-row" :aria-current="s.id === sessionId ? 'true' : undefined"
        :disabled="deleting" @click="emit('select', s.id)">
        <span :id="`session-title-${s.id}`">{{ s.title || '会话 #' + s.id }}</span>
        <span class="sess-date">{{ s.updatedAt?.slice(0,10) }}</span>
      </button>
      <button class="sess-btn sess-delete" aria-label="删除会话" :aria-describedby="`session-title-${s.id}`"
        :disabled="deleting" @click="emit('delete', s.id)">删除</button>
    </div>
  </el-dialog>
</template>

<style scoped>
.sess-row { width: 100%; text-align: left; gap: 12px; border: none; background: transparent; color: var(--text); display: flex; justify-content: space-between; padding: 10px 14px; border-radius: 8px; cursor: pointer; transition: background 0.1s; }
.sess-row:hover { background: var(--bg-hover); }
.sess-entry { display: flex; align-items: center; gap: 4px; padding-right: 6px; border-radius: 8px; }
.sess-entry.is-current { background: var(--accent-glow); box-shadow: inset 0 0 0 1px var(--accent); }
.is-current .sess-row { color: var(--accent); font-weight: 600; }
.sess-row span:first-child { overflow-wrap: anywhere; }
.sess-date { flex: none; font-size: 11px; color: var(--text-dim); }
.sess-delete { flex: none; }
.sess-btn.sess-delete:hover { color: var(--red); }
</style>

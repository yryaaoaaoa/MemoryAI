<script setup lang="ts">
import type { Resume } from '@/api/resume.api'

defineProps<{ resumeList: Resume[]; sessionResumeId: number | null; disabled: boolean }>()
const emit = defineEmits<{ select: [id: number | null] }>()
const open = defineModel<boolean>({ required: true })
</script>

<template>
  <div v-if="open" class="ask-sidebar" @keydown.esc="open = false">
    <div class="sb-hdr">
      <span>简历</span>
      <button class="sb-close" @click="open = false" title="收起简历" aria-label="收起简历">✕</button>
    </div>
    <div v-if="resumeList.length === 0" class="sb-empty">暂无已解析的简历</div>
    <div class="sb-list">
      <button
        v-for="r in resumeList" :key="r.id"
        :class="['sb-item', sessionResumeId === Number(r.id) ? 'sb-on' : '']"
        :aria-pressed="sessionResumeId === Number(r.id)"
        :disabled="disabled"
        @click="emit('select', Number(r.id))"
      >
        <span class="sb-fn">{{ r.fileName }}</span>
        <span v-if="sessionResumeId === Number(r.id)" class="sb-chk">✓</span>
      </button>
    </div>
    <div class="sb-divider"></div>
    <button
      :class="['sb-item', sessionResumeId === null ? 'sb-on' : '']"
      :aria-pressed="sessionResumeId === null"
      :disabled="disabled"
      @click="emit('select', null)"
    >
      <span class="sb-mut">不关联简历</span>
      <span v-if="sessionResumeId === null" class="sb-chk">✓</span>
    </button>
  </div>

  <!-- Sidebar open button (shown when sidebar is closed) -->
  <button v-if="!open" class="sb-open" @click="open = true" title="简历" aria-label="打开简历侧栏">
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none"><path d="M3 3h10v2H3V3zm0 4h10v2H3V7zm0 4h7v2H3v-2z" fill="currentColor"/></svg>
  </button>
</template>

<style scoped>
.sb-open {
  position: absolute; left: 0; top: 0; z-index: 10;
  width: 24px; height: 24px; border-radius: 6px; border: 1px solid var(--border);
  background: var(--bg-glass); color: var(--text-dim); cursor: pointer;
  display: flex; align-items: center; justify-content: center;
  backdrop-filter: blur(8px); transition: all 0.15s;
}
.sb-open:hover { border-color: var(--border-active); color: var(--text); }

/* ====== Sidebar — B style ====== */
.ask-sidebar {
  width: 200px; flex-shrink: 0;
  background: var(--bg-sidebar); border-right: 1px solid var(--border);
  padding: 12px; display: flex; flex-direction: column; gap: 2px;
  overflow-y: auto;
}
.sb-hdr {
  display: flex; align-items: center; justify-content: space-between;
  font-size: 10px; font-weight: 600; text-transform: uppercase;
  letter-spacing: .35px; color: var(--text-dim);
  padding: 0 4px 10px 8px;
}
.sb-close {
  width: 18px; height: 18px; border-radius: 4px; border: none;
  background: transparent; color: var(--text-dim); cursor: pointer;
  display: flex; align-items: center; justify-content: center;
  font-size: 10px; transition: all 0.12s;
}
.sb-close:hover { background: var(--bg-hover); color: var(--text-mut); }
.sb-empty { font-size: 11px; color: var(--text-dim); padding: 20px 8px; text-align: center; }
.sb-list { display: flex; flex-direction: column; gap: 1px; padding: 0; }

.sb-item {
  width: 100%; background: transparent; text-align: left;
  display: flex; align-items: center; gap: 8px;
  padding: 7px 10px; border-radius: 6px; cursor: pointer; font-size: 12px;
  color: var(--text-mut); border: 1px solid transparent;
  transition: all 0.12s; user-select: none;
}
.sb-item::before {
  content: ''; width: 5px; height: 5px; border-radius: 50%;
  background: currentColor; opacity: 0.35; flex-shrink: 0;
}
.sb-item:hover {
  background: var(--bg-hover);
  border-color: var(--border);
  color: var(--text);
}
.sb-item.sb-on {
  background: var(--accent-glow);
  border-color: var(--accent);
  color: var(--accent);
}
.sb-item.sb-on::before { opacity: 0.7; }

.sb-fn { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sb-chk { font-size: 10px; opacity: 0.5; flex-shrink: 0; }
.sb-item.sb-on .sb-chk { opacity: 0.7; }
.sb-mut { color: var(--text-dim); }

.sb-divider {
  margin: 8px 8px 4px; border-top: 1px solid var(--border);
}
.sb-item:disabled { cursor: wait; }

@media (max-width: 1100px) {
  .ask-sidebar { position: absolute; inset: 0 auto 0 0; z-index: 15; width: min(280px, 100%); background: var(--bg-panel); box-shadow: 8px 0 24px rgba(0,0,0,.15); }
}
@media (max-width: 768px) {
  .sb-open { width: 28px; height: 28px; }
  .sb-close { width: 32px; height: 32px; font-size: 14px; }
}
</style>

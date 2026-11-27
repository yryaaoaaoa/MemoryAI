<script setup lang="ts">
import { ref } from 'vue'
import type { LearningNote, LearningNodeConversation } from '@/api/learning-notes.api'
import { renderMarkdown as md } from '@/utils/markdown'

defineProps<{
  historyNote: LearningNote | null
  nodeReview: LearningNodeConversation | null
  nodeReviewLoading: boolean
  nodeReviewError: string
  hasHistoricalNote: boolean
}>()
const emit = defineEmits<{ back: []; retry: []; 'open-historical-note': [] }>()
const reviewArea = ref<HTMLElement>()

function scrollToStart() {
  reviewArea.value?.scrollTo({ top: 0 })
  reviewArea.value?.scrollIntoView({ block: 'nearest' })
}

defineExpose({ scrollToStart })
</script>

<template>
  <section v-if="historyNote" ref="reviewArea" class="source-review history-note" aria-label="历史笔记">
    <header class="source-review-header">
      <div><span class="source-review-label">历史笔记 · 只读</span><h2>{{ historyNote.title }}</h2></div>
      <button class="sess-btn" @click="emit('back')">返回最新聊天</button>
    </header>
    <div class="history-note-meta">
      <span>原学习状态：{{ historyNote.status === 'PENDING' ? '待弄懂' : historyNote.status === 'REVIEW' ? '待复习' : '已理解' }}</span>
      <span v-if="historyNote.createdAt">创建于 {{ historyNote.createdAt.slice(0, 10) }}</span>
    </div>
    <section v-if="historyNote.confusion" class="history-note-confusion">
      <h3>当时的困惑</h3>
      <div class="source-message-content" v-html="md(historyNote.confusion)"></div>
    </section>
    <div class="source-message-content history-note-content" v-html="md(historyNote.content)"></div>
    <details class="history-note-sources">
      <summary>保存的原始问答（{{ historyNote.sources.length }} 条）</summary>
      <article v-for="source in historyNote.sources" :key="source.id" class="source-message history-note-source" :class="source.role">
        <div class="source-message-role">{{ source.role === 'user' ? '问题' : '回答' }}</div>
        <div class="source-message-content" v-html="md(source.content)"></div>
      </article>
      <p v-if="!historyNote.sources.length" class="source-review-notice">这份历史笔记没有保存原始问答快照。</p>
    </details>
  </section>
  <section v-else-if="nodeReview" ref="reviewArea" class="source-review" aria-label="原问答回看">
    <header class="source-review-header">
      <div><span class="source-review-label">原问答</span><h2>{{ nodeReview.title }}</h2></div>
      <button class="sess-btn" @click="emit('back')">返回最新聊天</button>
    </header>
    <p v-if="nodeReviewLoading" class="source-review-notice" role="status">正在读取原问答…</p>
    <div v-else-if="nodeReviewError" class="source-review-notice" role="status">
      <p>{{ nodeReviewError }}</p>
      <button class="sess-btn" @click="emit('retry')">重新读取</button>
    </div>
    <div v-else-if="!nodeReview.messages.length" class="source-review-notice">
      <p>这个节点尚未关联原问答。{{ hasHistoricalNote ? '已有内容保留在历史笔记中。' : '可以返回聊天查看历史。' }}</p>
      <button v-if="hasHistoricalNote" class="sess-btn" @click="emit('open-historical-note')">查看历史笔记</button>
    </div>
    <article v-for="source in nodeReview.messages" v-else :key="source.id" class="source-message" :class="source.role">
      <div class="source-message-role">{{ source.role === 'user' ? '问题' : '回答' }}</div>
      <div class="source-message-content" v-html="md(source.content)"></div>
    </article>
  </section>
</template>

<style scoped>
.source-review { flex: 1; min-height: 0; overflow-y: auto; padding-bottom: 20px; }
.source-review-header { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; padding: 12px 0 20px; border-bottom: 1px solid var(--border); margin-bottom: 20px; }
.source-review-header>div { min-width: 0; }
.source-review-header h2 { font: 500 18px/1.65 var(--font); margin-top: 6px; overflow-wrap: anywhere; }
.source-review-header button { flex: none; }
.source-review-label { color: var(--text-mut); font-size: 11px; }
.source-review-notice { color: var(--text-mut); line-height: 1.8; font-size: 13px; }
.source-review-notice .sess-btn { margin-top: 10px; }
.source-message { margin-bottom: 25px; }
.source-message-role { font-size: 11px; color: var(--text-mut); margin-bottom: 8px; }
.source-message.user { padding: 14px 16px; border-radius: 10px; background: var(--bg-hover); }
.source-message-content { font-size: 14px; line-height: 1.85; overflow-wrap: anywhere; }
.source-message-content :deep(p) { margin-bottom: 10px; }
.source-message-content :deep(pre) { background: var(--bg-code); padding: 12px; border-radius: 8px; overflow-x: auto; white-space: pre; font: 12px/1.7 var(--font-mono); }
.source-message-content :deep(ul), .source-message-content :deep(ol) { padding-left: 22px; }
.source-message-content :deep(table) { display: block; max-width: 100%; overflow-x: auto; border-collapse: collapse; }
.source-message-content :deep(th), .source-message-content :deep(td) { border-bottom: 1px solid var(--border); padding: 7px 10px; }
.source-message-content :deep(img) { max-width: 100%; height: auto; }
.source-message-content :deep(a) { color: var(--accent); }
.history-note-meta { display: flex; flex-wrap: wrap; gap: 8px 16px; color: var(--text-mut); font-size: 12px; margin-bottom: 20px; }
.history-note-confusion { margin-bottom: 24px; }
.history-note-confusion h3 { margin-bottom: 8px; font-size: 13px; font-weight: 500; color: var(--text-mut); }
.history-note-sources { border-top: 1px solid var(--border); margin-top: 24px; padding-top: 18px; }
.history-note-sources summary { cursor: pointer; margin-bottom: 18px; color: var(--text-mut); font-size: 13px; }

@media (max-width: 900px) {
  .source-review { flex: 0 1 auto; max-height: 55vh; min-height: 200px; }
  .source-review-header { flex-wrap: wrap; gap: 10px; }
}
</style>

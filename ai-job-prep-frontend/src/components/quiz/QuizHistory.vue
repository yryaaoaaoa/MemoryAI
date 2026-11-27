<script setup lang="ts">
import { renderMarkdown } from '@/utils/markdown'
import { formatDuration } from '@/utils/format'
import type { QuizRecordVO } from '@/api/quiz.api'

defineProps<{
  records: QuizRecordVO[]
  recordTopics: string[]
  recordLoading: boolean
  recordError: string
  recordPage: number
  recordTotalPages: number
  recordTotal: number
  expandedRecord: number | null
}>()
const emit = defineEmits<{
  'filter-change': []
  'toggle-expand': [id: number]
  retry: []
  previous: []
  next: []
}>()
const filterTopic = defineModel<string>('filterTopic', { required: true })
const filterCorrect = defineModel<string>('filterCorrect', { required: true })
const filterDateFrom = defineModel<string>('filterDateFrom', { required: true })
const filterDateTo = defineModel<string>('filterDateTo', { required: true })

function setResultFilter(value: string) {
  filterCorrect.value = value
  emit('filter-change')
}

function formatDate(d: string): string {
  if (!d) return ''
  return d.slice(0, 10) + ' ' + d.slice(11, 16)
}
</script>

<template>
  <div class="qp-body">
    <div class="history-panel">

      <!-- Filter Bar -->
      <div class="history-filters">
        <div class="hf-group">
          <label for="history-topic" class="hf-label">知识点</label>
          <select id="history-topic" v-model="filterTopic" @change="emit('filter-change')" class="hf-select">
            <option value="">全部</option>
            <option v-for="t in recordTopics" :key="t" :value="t">{{ t }}</option>
          </select>
        </div>
        <div class="hf-group">
          <label class="hf-label">结果</label>
          <div class="hf-tgls">
            <button :class="['hf-tgl', { active: filterCorrect === '' }]" @click="setResultFilter('')">全部</button>
            <button :class="['hf-tgl', { active: filterCorrect === 'true' }]" @click="setResultFilter('true')">正确</button>
            <button :class="['hf-tgl', { active: filterCorrect === 'false' }]" @click="setResultFilter('false')">错误</button>
          </div>
        </div>
        <div class="hf-group">
          <label for="history-from" class="hf-label">起始日期</label>
          <input id="history-from" type="date" v-model="filterDateFrom" @change="emit('filter-change')" class="hf-date" />
        </div>
        <div class="hf-group">
          <label for="history-to" class="hf-label">截止日期</label>
          <input id="history-to" type="date" v-model="filterDateTo" @change="emit('filter-change')" class="hf-date" />
        </div>
      </div>

      <!-- Record List -->
      <div class="history-list">
        <div v-if="recordLoading" class="hl-status">加载中...</div>
        <div v-else-if="recordError" class="hl-status" role="alert">
          <p>{{ recordError }}</p>
          <button class="btn-nav" @click="emit('retry')">重试加载</button>
        </div>
        <div v-else-if="records.length === 0" class="hl-status hl-empty">暂无记录</div>
        <div v-for="r in recordLoading || recordError ? [] : records" :key="r.id"
          :class="['hl-item', { expanded: expandedRecord === r.id }]"
          role="button" tabindex="0" :aria-expanded="expandedRecord === r.id"
          @keydown.enter.self.prevent="emit('toggle-expand', r.id)"
          @keydown.space.self.prevent="emit('toggle-expand', r.id)"
          @click="emit('toggle-expand', r.id)">
          <div class="hl-top">
            <div class="hl-top-left">
              <span class="hl-topic-tag">{{ r.topic || '综合' }}</span>
              <span class="hl-date">{{ formatDate(r.createdAt) }}</span>
            </div>
            <div class="hl-top-right">
              <span class="hl-duration">{{ formatDuration(r.duration) }}</span>
              <span class="hl-score">{{ r.score }}分</span>
              <span :class="['hl-result', r.correct ? 'ok' : 'bad']">{{ r.correct ? '正确' : '错误' }}</span>
            </div>
          </div>
          <div class="hl-question quiz-markdown" v-html="renderMarkdown(r.questionText ?? '')"></div>
          <Transition name="hfade">
            <div v-if="expandedRecord === r.id" class="hl-detail" @click.stop>
              <div class="hl-opts">
                <div v-for="(opt, key) in r.options" :key="key"
                  :class="['hl-opt', {
                    'hl-opt-user': key === r.userAnswer && key !== r.correctAnswer,
                    'hl-opt-correct': key === r.correctAnswer,
                  }]">
                  <span class="hl-opt-key">{{ key }}</span>
                  <span class="hl-opt-val">{{ opt }}</span>
                  <span v-if="key === r.correctAnswer" class="hl-opt-mark cr">✓ 正确答案</span>
                  <span v-else-if="key === r.userAnswer" class="hl-opt-mark wr">✗ 你的选择</span>
                </div>
              </div>
              <div class="hl-answers" v-if="r.userAnswer !== r.correctAnswer">
                <div class="hl-ans-row wrong">你的答案：{{ r.userAnswer ? `${r.userAnswer}. ${r.options[r.userAnswer] || ''}` : '未作答' }}</div>
                <div class="hl-ans-row correct">正确答案：{{ r.correctAnswer }}. {{ r.options[r.correctAnswer] }}</div>
              </div>
              <div class="hl-explanation">
                <strong>解析：</strong><div class="quiz-markdown" v-html="renderMarkdown(r.explanation ?? '')"></div>
              </div>
            </div>
          </Transition>
        </div>
      </div>

      <!-- Pagination -->
      <div class="history-pagination" v-if="recordTotalPages > 1">
        <button class="hp-btn" :disabled="recordLoading || recordPage <= 1" @click="emit('previous')">← 上一页</button>
        <span class="hp-info">{{ recordPage }} / {{ recordTotalPages }} 页（共 {{ recordTotal }} 条）</span>
        <button class="hp-btn" :disabled="recordLoading || recordPage >= recordTotalPages" @click="emit('next')">下一页 →</button>
      </div>

    </div>
  </div>
</template>

<style scoped>
.history-panel { max-width: 800px; margin: 0 auto; padding-bottom: 24px; }

/* Filters */
.history-filters {
  display: flex; gap: 16px; align-items: flex-end;
  padding: 20px; background: var(--bg-glass);
  border: 1px solid var(--border); border-radius: var(--rad);
  margin-bottom: 20px; flex-wrap: wrap;
}
.hf-group { display: flex; flex-direction: column; gap: 4px; }
.hf-label { font-size: 11px; color: var(--text-dim); font-weight: 600; }
.hf-select, .hf-date {
  padding: 6px 10px; border-radius: var(--rad-xs);
  border: 1px solid var(--border); background: var(--bg-input);
  color: var(--text); font-size: 12px; font-family: var(--font);
  outline: none;
}
.hf-select:focus, .hf-date:focus { border-color: var(--accent); }
.hf-tgls { display: flex; gap: 4px; }
.hf-tgl {
  padding: 6px 12px; border-radius: var(--rad-xs);
  border: 1px solid var(--border); background: transparent;
  color: var(--text-mut); font-size: 12px; font-family: var(--font);
  cursor: pointer; transition: all .15s; font-weight: 500;
}
.hf-tgl:hover { border-color: var(--border-active); color: var(--text); }
.hf-tgl.active { border-color: var(--accent); background: var(--accent-glow); color: var(--accent); }

/* Record List */
.history-list { display: flex; flex-direction: column; gap: 8px; }
.hl-status { text-align: center; padding: 40px 20px; color: var(--text-dim); font-size: 13px; }

.hl-item {
  background: var(--bg-glass); border: 1px solid var(--border);
  border-radius: var(--rad); padding: 16px 20px;
  cursor: pointer; transition: all .15s;
}
.hl-item:hover { border-color: var(--border-active); }
.hl-item.expanded { border-color: var(--accent); }

.hl-top { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; }
.hl-top-left, .hl-top-right { display: flex; align-items: center; gap: 10px; }

.hl-topic-tag {
  font-size: 10px; padding: 2px 8px; border-radius: 4px;
  background: var(--accent-glow); color: var(--accent); font-weight: 600;
}
.hl-date { font-size: 11px; color: var(--text-dim); }
.hl-duration { font-size: 11px; color: var(--text-dim); font-family: var(--font-mono); }
.hl-score { font-size: 12px; font-weight: 600; font-family: var(--font-mono); }
.hl-result { font-size: 11px; padding: 2px 8px; border-radius: 4px; font-weight: 600; }
.hl-result.ok { background: var(--green-dim); color: var(--green); }
.hl-result.bad { background: var(--red-dim); color: var(--red); }

.hl-question {
  font-size: 14px; font-weight: 500; line-height: 1.5;
}
.hl-item:not(.expanded) .hl-question {
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical;
  max-height: 3em; overflow: hidden;
}

/* Expanded Detail */
.hl-detail { margin-top: 14px; padding-top: 14px; border-top: 1px solid var(--border); }
.hl-opts { display: flex; flex-direction: column; gap: 6px; margin-bottom: 12px; }
.hl-opt {
  display: flex; align-items: center; gap: 10px;
  padding: 8px 12px; border-radius: var(--rad-xs);
  border: 1px solid var(--border); background: var(--bg-input);
  font-size: 13px;
}
.hl-opt.hl-opt-user { border-color: var(--red); background: var(--red-dim); }
.hl-opt.hl-opt-correct { border-color: var(--green); background: var(--green-dim); }
.hl-opt-key {
  width: 22px; height: 22px; border-radius: 4px;
  display: flex; align-items: center; justify-content: center;
  font-size: 11px; font-weight: 700; font-family: var(--font-mono);
  background: rgba(255,255,255,0.04); border: 1px solid var(--border);
  flex-shrink: 0;
}
.hl-opt.hl-opt-correct .hl-opt-key { background: var(--green); border-color: var(--green); color: var(--on-accent); }
.hl-opt.hl-opt-user .hl-opt-key { background: var(--red); border-color: var(--red); color: var(--on-accent); }
.hl-opt-val { flex: 1; }
.hl-opt-mark { font-size: 10px; font-weight: 600; }
.hl-opt-mark.cr { color: var(--green); }
.hl-opt-mark.wr { color: var(--red); }

.hl-answers { display: flex; gap: 16px; margin-bottom: 12px; flex-wrap: wrap; }
.hl-ans-row { font-size: 12px; }
.hl-ans-row.wrong { color: var(--red); }
.hl-ans-row.correct { color: var(--green); }

.hl-explanation {
  font-size: 12px; color: var(--text-mut); line-height: 1.6;
  padding: 10px 14px; background: var(--bg-input);
  border-radius: var(--rad-xs); border: 1px solid var(--border);
}

/* Pagination */
.history-pagination {
  display: flex; justify-content: center; align-items: center;
  gap: 16px; margin-top: 20px;
}
.hp-btn {
  padding: 8px 18px; border-radius: var(--rad-xs);
  border: 1px solid var(--border); background: transparent;
  color: var(--text-mut); font-size: 12px; font-family: var(--font);
  cursor: pointer; transition: all .15s; font-weight: 500;
}
.hp-btn:hover:not(:disabled) { border-color: var(--border-active); color: var(--text); }
.hp-btn:disabled { opacity: .25; cursor: not-allowed; }
.hp-info { font-size: 12px; color: var(--text-dim); }

/* Transition */
.hfade-enter-active, .hfade-leave-active { transition: all .2s ease; overflow: hidden; }
.hfade-enter-from, .hfade-leave-to { opacity: 0; max-height: 0; margin-top: 0; padding-top: 0; }
.hfade-enter-to, .hfade-leave-from { opacity: 1; }

.hl-question, .hl-explanation, .hl-answers { overflow-wrap: anywhere; }

@media (max-width: 768px) {
  .history-filters { padding: 16px; }
  .hl-top, .hl-top-left, .hl-top-right { flex-wrap: wrap; gap: 10px; }
  .hf-group { width: 100%; min-width: 0; }
  .hf-select, .hf-date { width: 100%; min-width: 0; }
  .hl-item { padding: 16px 12px; }
  .hl-opt { flex-wrap: wrap; }
  .hl-opt-val { min-width: 0; overflow-wrap: anywhere; }
  .hl-opt-mark { flex-basis: 100%; }
  .history-pagination { flex-wrap: wrap; gap: 12px; }
  .hp-info { flex-basis: 100%; text-align: center; order: -1; }
}
</style>

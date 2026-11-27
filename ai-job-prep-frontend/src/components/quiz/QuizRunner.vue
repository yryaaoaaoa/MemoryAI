<script setup lang="ts">
import { computed } from 'vue'
import { renderMarkdown } from '@/utils/markdown'
import { formatDuration } from '@/utils/format'
import type { QuizQuestionDTO } from '@/api/quiz.api'

const props = defineProps<{
  currentQuestion?: QuizQuestionDTO
  optionLabels: string[]
  userAnswers: Record<number, string>
  questionCount: number
  totalAnswered: number
  usesKnowledgeBase: boolean
  difficulty: string
  timer: number
  submitting: boolean
  submissionStarted: boolean
  submissionMessage: string
}>()
const emit = defineEmits<{
  'select-answer': [label: string]
  previous: []
  next: []
  submit: []
  back: []
}>()
const currentIndex = defineModel<number>('currentIndex', { required: true })
const questionHtml = computed(() => renderMarkdown(props.currentQuestion?.question ?? ''))
</script>

<template>
  <div class="qp-body qp-body-full">
    <div class="quiz-layout">
      <div class="quiz-main">
        <!-- Progress -->
        <div class="quiz-progress">
          <div class="quiz-progress-top">
            <span class="quiz-p-label">答题进度</span>
            <span class="quiz-p-count">{{ currentIndex + 1 }} / {{ questionCount }}</span>
          </div>
          <div class="quiz-p-track">
            <div class="quiz-p-fill" :style="{ width: (totalAnswered / questionCount * 100) + '%' }"></div>
          </div>
        </div>

        <!-- Header -->
        <div class="quiz-hd">
          <span class="quiz-topic">{{ usesKnowledgeBase ? '知识库练习' : '专项练习' }} · {{ difficulty === 'easy' ? '简单' : difficulty === 'medium' ? '中等' : difficulty === 'hard' ? '困难' : '混合' }}</span>
          <span class="quiz-timer">{{ formatDuration(timer, true) }}</span>
        </div>

        <!-- Question Card -->
        <transition name="slide" mode="out-in">
          <div class="q-card" :key="currentIndex">
            <div class="q-num">第 {{ currentIndex + 1 }} 题</div>
            <div class="q-text quiz-markdown" v-html="questionHtml"></div>
            <div class="q-opts">
              <button v-for="lbl in optionLabels" :key="lbl" type="button"
                :class="['q-opt', { selected: userAnswers[currentIndex] === lbl }]"
                :aria-pressed="userAnswers[currentIndex] === lbl"
                :disabled="submitting || submissionStarted"
                :aria-disabled="submitting || submissionStarted"
                @click="emit('select-answer', lbl)">
                <span class="q-opt-lbl">{{ lbl }}</span>
                <span class="q-opt-txt">{{ currentQuestion?.options[lbl] }}</span>
              </button>
            </div>
            <div class="q-nav">
              <div class="q-nav-left">
                <button class="btn-nav" :disabled="currentIndex === 0" @click="emit('previous')">← 上一题</button>
                <button class="btn-nav" :disabled="currentIndex === questionCount - 1" @click="emit('next')">下一题 →</button>
              </div>
              <button class="btn-submit" :disabled="submitting" @click="emit('submit')">{{ submitting ? '提交中...' : submissionStarted ? '重试未保存题目' : '交卷' }}</button>
            </div>
            <div v-if="submissionMessage" role="alert" class="submission-error">
              <p>{{ submissionMessage }}</p>
              <button class="btn-nav" :disabled="submitting" @click="emit('back')">重新出题</button>
            </div>
          </div>
        </transition>
      </div>

      <!-- Sidebar -->
      <div class="quiz-side">
        <div class="qs-sec">
          <h4>答题情况</h4>
          <div class="palette">
            <button v-for="(number, index) in questionCount" :key="index" type="button"
              :class="['p-dot', { current: index === currentIndex, answered: userAnswers[index] }]"
              :aria-label="`第 ${number} 题，${userAnswers[index] ? '已答' : '未答'}`"
              :aria-current="index === currentIndex ? 'step' : undefined"
              @click="currentIndex = index">{{ number }}</button>
          </div>
        </div>
        <div class="qs-sec">
          <h4>刷题统计</h4>
          <div class="qs-stats">
            <div class="qs-stat"><span class="qs-stat-num">{{ totalAnswered }}</span><span class="qs-stat-lbl">已答</span></div>
            <div class="qs-stat"><span class="qs-stat-num">{{ questionCount - totalAnswered }}</span><span class="qs-stat-lbl">剩余</span></div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.quiz-layout { display: grid; grid-template-columns: minmax(0, 1fr) 220px; gap: 24px; padding-bottom: 24px; align-items: start; }
.quiz-main { min-width: 0; }

.quiz-progress { margin-bottom: 20px; }
.quiz-progress-top { display: flex; justify-content: space-between; margin-bottom: 6px; }
.quiz-p-label { font-size: 12px; color: var(--text-mut); font-weight: 600; }
.quiz-p-count { font-family: var(--font-mono); font-size: 13px; }
.quiz-p-track { height: 4px; background: var(--control-track); border-radius: 4px; overflow: hidden; }
.quiz-p-fill { height: 100%; background: var(--accent); border-radius: 4px; transition: width .3s; }

.quiz-hd { display: flex; justify-content: space-between; align-items: center; padding-bottom: 16px; border-bottom: 1px solid var(--border); margin-bottom: 20px; }
.quiz-topic { font-size: 13px; color: var(--text-mut); }
.quiz-timer { font-family: var(--font-mono); font-size: 13px; color: var(--text-dim); letter-spacing: .5px; }

/* Question Card */
.q-card {
  background: var(--bg-glass); border: 1px solid var(--border);
  border-radius: var(--rad); padding: 28px;
}
.q-num { font-family: var(--font-mono); font-size: 11px; color: var(--accent); font-weight: 600; margin-bottom: 4px; letter-spacing: .5px; }
.q-text { font-size: 16px; font-weight: 600; line-height: 1.6; margin-bottom: 24px; }
.q-opts { display: flex; flex-direction: column; gap: 8px; }
.q-opt {
  width: 100%; min-width: 0; text-align: left; color: var(--text); font-family: var(--font);
  display: flex; align-items: center; gap: 12px;
  padding: 12px 16px; background: var(--bg-input);
  border: 1px solid var(--border); border-radius: var(--rad-sm);
  cursor: pointer; transition: all .15s; font-size: 14px;
}
.q-opt:hover { border-color: var(--border-active); background: var(--bg-hover); }
.q-opt.selected { border-color: var(--accent); background: var(--accent-glow); }
.q-opt-lbl {
  width: 24px; height: 24px; border-radius: 6px;
  background: rgba(255,255,255,0.04); border: 1px solid var(--border);
  display: flex; align-items: center; justify-content: center;
  font-size: 12px; font-weight: 700; font-family: var(--font-mono);
  color: var(--text-mut); flex-shrink: 0; transition: all .15s;
}
.q-opt.selected .q-opt-lbl { background: var(--accent); border-color: var(--accent); color: var(--on-accent); }
.q-opt-txt { flex: 1; min-width: 0; line-height: 1.5; overflow-wrap: anywhere; }

.q-nav { display: flex; justify-content: space-between; align-items: center; margin-top: 20px; }
.q-nav-left { display: flex; gap: 8px; }
.btn-submit {
  padding: 8px 24px; border-radius: var(--rad-xs); border: none;
  background: var(--green); color: var(--on-accent); font-size: 12px;
  font-weight: 700; font-family: var(--font); cursor: pointer; transition: all .2s;
}
.btn-submit:hover:not(:disabled) { box-shadow: 0 0 0 3px var(--green-dim); }
.btn-submit:disabled { opacity: .55; cursor: not-allowed; }
.q-opt[aria-disabled='true'] { cursor: default; }
.submission-error { margin-top: 16px; color: var(--red); line-height: 1.7; }
.submission-error p { margin-bottom: 12px; }

/* Sidebar */
.qs-sec {
  background: var(--bg-glass); border: 1px solid var(--border);
  border-radius: var(--rad); padding: 20px; margin-bottom: 12px;
}
.qs-sec h4 {
  font-size: 10px; color: var(--text-dim); font-weight: 700;
  text-transform: uppercase; letter-spacing: .5px; margin-bottom: 12px;
}
.palette { display: flex; flex-wrap: wrap; gap: 6px; }
.p-dot {
  width: 28px; height: 28px; border-radius: 6px;
  background: var(--bg-input); border: 1px solid var(--border);
  display: flex; align-items: center; justify-content: center;
  font-family: var(--font-mono); font-size: 11px;
  color: var(--text-dim); cursor: pointer; transition: all .12s;
}
.p-dot:hover { border-color: var(--border-active); }
.p-dot.current { border-color: var(--accent); color: var(--accent); }
.p-dot.answered { background: var(--accent-glow); border-color: rgba(56,189,248,0.2); color: var(--accent); }

.qs-stats { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.qs-stat { text-align: center; padding: 10px; background: var(--bg-input); border-radius: var(--rad-xs); border: 1px solid var(--border); }
.qs-stat-num { display: block; font-family: var(--font-mono); font-size: 18px; font-weight: 600; color: var(--accent); line-height: 1.2; }
.qs-stat-lbl { font-size: 10px; color: var(--text-dim); margin-top: 2px; }

/* Transition */
.slide-enter-active, .slide-leave-active { transition: all .2s ease-out; }
.slide-enter-from { opacity: 0; transform: translateX(20px); }
.slide-leave-to { opacity: 0; transform: translateX(-20px); }

.q-text { overflow-wrap: anywhere; }

@media (max-width: 1100px) {
  .quiz-layout { grid-template-columns: minmax(0, 1fr); gap: 20px; }
}
@media (max-width: 768px) {
  .q-card, .qs-sec { padding: 16px; }
  .quiz-hd, .q-nav, .q-nav-left { flex-wrap: wrap; gap: 10px; }
  .q-nav-left { flex: 1 1 100%; }
  .q-nav-left .btn-nav { flex: 1; padding: 8px; }
  .q-opt { padding: 12px; gap: 8px; }
}
</style>

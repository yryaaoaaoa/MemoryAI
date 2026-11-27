<script setup lang="ts">
import { renderMarkdown } from '@/utils/markdown'
import { formatDuration } from '@/utils/format'
import type { QuizQuestionDTO, SubmitResult } from '@/api/quiz.api'

defineProps<{
  questions: QuizQuestionDTO[]
  quizResults: Record<number, SubmitResult>
  userAnswers: Record<number, string>
  correctCount: number
  timer: number
}>()
const emit = defineEmits<{ back: []; 'retry-wrong': [] }>()
</script>

<template>
  <div class="qp-body">
    <div class="res-wrap">
      <!-- Score Hero -->
      <div class="score-hero">
        <div class="score-ring" :style="{ borderColor: (correctCount / questions.length * 100) >= 70 ? 'var(--green)' : (correctCount / questions.length * 100) >= 40 ? 'var(--amber)' : 'var(--red)' }">
          <span class="score-pct">{{ Math.round(correctCount / questions.length * 100) }}%</span>
        </div>
        <div class="score-grid">
          <div class="score-item"><span class="score-num" style="color:var(--green)">{{ correctCount }}</span><span class="score-lbl">正确</span></div>
          <div class="score-item"><span class="score-num" style="color:var(--red)">{{ questions.length - correctCount }}</span><span class="score-lbl">错误</span></div>
          <div class="score-item"><span class="score-num" style="color:var(--text)">{{ formatDuration(timer, true) }}</span><span class="score-lbl">用时</span></div>
        </div>
      </div>

      <!-- Review List -->
      <div class="rev-list">
        <div v-for="(q, i) in questions" :key="i" class="rev-item">
          <div class="rev-top">
            <span class="rev-num">第 {{ i + 1 }} 题</span>
            <span :class="['rev-tag', quizResults[i]?.correct ? 'ok' : 'bad']">
              {{ quizResults[i]?.correct ? '✓ 正确' : '✗ 错误' }}
            </span>
          </div>
          <div class="rev-q quiz-markdown" v-html="renderMarkdown(q.question)"></div>
          <div class="rev-answers">
            <span class="rev-yours">你的答案：<span>{{ userAnswers[i] ? `${userAnswers[i]}. ${q.options[userAnswers[i]] || ''}` : '未作答' }}</span></span>
            <span v-if="!quizResults[i]?.correct" class="rev-correct">正确答案：<span>{{ q.answer }}. {{ q.options[q.answer] }}</span></span>
          </div>
          <div class="rev-exp quiz-markdown" v-html="renderMarkdown(q.explanation ?? '')"></div>
        </div>
      </div>

      <!-- Actions -->
      <div class="res-actions">
        <button class="btn-secondary" @click="emit('back')">← 返回选题</button>
        <button v-if="correctCount < questions.length" class="btn-primary" @click="emit('retry-wrong')">重做错题</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.res-wrap { max-width: 700px; margin: 0 auto; padding-bottom: 24px; }

.score-hero {
  text-align: center; padding: 40px 20px;
  background: var(--bg-glass); border: 1px solid var(--border);
  border-radius: var(--rad); margin-bottom: 28px;
}
.score-ring {
  width: 100px; height: 100px; border-radius: 50%; border: 6px solid var(--green);
  margin: 0 auto 16px; display: flex; align-items: center; justify-content: center;
}
.score-pct { font-family: var(--font-mono); font-size: 28px; font-weight: 700; }
.score-grid { display: flex; justify-content: center; gap: 32px; }
.score-item { text-align: center; }
.score-num { display: block; font-family: var(--font-mono); font-size: 20px; font-weight: 600; line-height: 1.2; }
.score-lbl { font-size: 11px; color: var(--text-dim); margin-top: 2px; }

.rev-list { display: flex; flex-direction: column; gap: 12px; }
.rev-item { background: var(--bg-glass); border: 1px solid var(--border); border-radius: var(--rad); padding: 20px 24px; }
.rev-top { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; }
.rev-num { font-family: var(--font-mono); font-size: 11px; color: var(--text-dim); font-weight: 600; }
.rev-tag { font-size: 10px; padding: 2px 8px; border-radius: 4px; font-weight: 600; }
.rev-tag.ok { background: var(--green-dim); color: var(--green); }
.rev-tag.bad { background: var(--red-dim); color: var(--red); }
.rev-q { font-size: 14px; font-weight: 500; margin-bottom: 12px; line-height: 1.5; }
.rev-answers { display: flex; gap: 20px; font-size: 12px; margin-bottom: 10px; flex-wrap: wrap; }
.rev-yours { color: var(--text-mut); }
.rev-yours span { color: var(--text); }
.rev-correct { color: var(--text-mut); }
.rev-correct span { color: var(--green); }
.rev-exp {
  font-size: 12px; color: var(--text-mut); line-height: 1.6;
  padding: 10px 14px; background: var(--bg-input);
  border-radius: var(--rad-xs); border: 1px solid var(--border);
}

.res-actions { display: flex; gap: 10px; justify-content: center; margin-top: 28px; }
.btn-secondary {
  padding: 10px 24px; border-radius: var(--rad-sm);
  border: 1px solid var(--border); background: transparent;
  color: var(--text-mut); font-size: 13px; font-family: var(--font);
  cursor: pointer; font-weight: 600; transition: all .15s;
}
.btn-secondary:hover { border-color: var(--border-active); color: var(--text); }
.btn-primary {
  padding: 10px 24px; border-radius: var(--rad-sm); border: none;
  background: var(--accent); color: var(--on-accent); font-size: 13px;
  font-weight: 700; font-family: var(--font); cursor: pointer; transition: all .2s;
}
.btn-primary:hover { background: var(--accent-dim); }

.rev-q, .rev-exp { overflow-wrap: anywhere; }

@media (max-width: 768px) {
  .rev-item { padding: 16px; }
  .score-hero { padding: 24px 12px; }
  .score-grid { gap: 20px; flex-wrap: wrap; }
  .res-actions { flex-wrap: wrap; }
}
</style>

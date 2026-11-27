<script setup lang="ts">
import { ref, computed, onMounted, onBeforeUnmount } from 'vue'
import { ElMessageBox } from 'element-plus'
import { useFeaturesStore } from '@/stores/features.store'
import { knowledgeBaseApi } from '@/api/knowledge-base.api'
import { quizApi, type QuizQuestionDTO, type QuizRecordVO, type SubmitResult } from '@/api/quiz.api'
import QuizSetup from '@/components/quiz/QuizSetup.vue'
import QuizRunner from '@/components/quiz/QuizRunner.vue'
import QuizResults from '@/components/quiz/QuizResults.vue'
import QuizHistory from '@/components/quiz/QuizHistory.vue'
import 'katex/dist/katex.min.css'
import '@/styles/math.css'
import type { KnowledgeBase } from '@/types/knowledge-base'

// ========== State ==========
type PageState = 'selection' | 'quiz' | 'results'
const pageState = ref<PageState>('selection')

const features = useFeaturesStore()
const canGenerate = computed(() => selectedKbIds.value.size > 0 || !!topic.value.trim())

// KB list
const kbList = ref<KnowledgeBase[]>([])
const loading = ref(false)
const generationError = ref('')
const selectedKbIds = ref<Set<number>>(new Set())

// Config
const difficulty = ref('mixed')
const questionCount = ref(10)
const topic = ref('')

// Quiz
const questions = ref<QuizQuestionDTO[]>([])
const currentIndex = ref(0)
const currentQuestion = computed(() => questions.value[currentIndex.value])
const optionLabels = computed(() => Object.keys(currentQuestion.value?.options ?? {}).sort())
const userAnswers = ref<Record<number, string>>({})
const quizResults = ref<Record<number, SubmitResult>>({})
const submitting = ref(false)
const submissionStarted = ref(false)
const submissionErrors = ref<Record<number, string>>({})
const uncertainSubmissions = new Set<number>()
const previouslySubmittedIds = new Set<number>()
const submissionMessage = computed(() => Object.entries(submissionErrors.value)
  .map(([index, message]) => `第 ${Number(index) + 1} 题：${message}`).join('；'))
const timer = ref(0)
const questionDurations = ref<Record<number, number>>({})
let timerInterval: ReturnType<typeof setInterval> | null = null
let disposed = false
onBeforeUnmount(() => {
  disposed = true
  if (timerInterval) clearInterval(timerInterval)
  window.removeEventListener('keydown', onQuizKeydown)
})

// Stats
const correctCount = computed(() => Object.values(quizResults.value).filter(r => r.correct).length)
const totalAnswered = computed(() => Object.keys(userAnswers.value).length)

// ========== Load KBs ==========
onMounted(async () => {
  window.addEventListener('keydown', onQuizKeydown)
  if (!features.ragEnabled) return
  try {
    const all: KnowledgeBase[] = []
    for (let page = 1; ; page++) {
      const res = await knowledgeBaseApi.list({ page, size: 100 })
      if (disposed) return
      all.push(...res.records)
      if (all.length >= res.total || res.records.length === 0) break
    }
    kbList.value = all
  } catch { /* The request interceptor reports the error. */ }
})

// ========== Selection ==========
function toggleKb(id: number) {
  const s = new Set(selectedKbIds.value)
  if (s.has(id)) s.delete(id)
  else s.add(id)
  selectedKbIds.value = s
}

// ========== Start Quiz ==========
async function startQuiz() {
  if (loading.value || !canGenerate.value) return

  loading.value = true
  generationError.value = ''
  userAnswers.value = {}
  quizResults.value = {}
  submissionStarted.value = false
  submissionErrors.value = {}
  uncertainSubmissions.clear()
  previouslySubmittedIds.clear()
  currentIndex.value = 0
  timer.value = 0
  questionDurations.value = {}

  try {
    const res = await quizApi.generateQuiz(
      Array.from(selectedKbIds.value),
      questionCount.value,
      difficulty.value,
      topic.value.trim() || undefined
    )
    if (disposed) return
    questions.value = res
    if (questions.value.length === 0) {
      generationError.value = '未生成题目，请调整出题方向或知识库后重试'
      return
    }
    pageState.value = 'quiz'
    startTimer()
  } catch (error: any) {
    // The request interceptor already displays the specific server error once.
    generationError.value = error?.response?.data?.message || error?.message || '出题失败，请稍后重试'
  } finally {
    loading.value = false
  }
}

function startTimer() {
  if (timerInterval) clearInterval(timerInterval)
  timerInterval = setInterval(() => {
    if (activeTab.value !== 'quiz') return
    timer.value++
    questionDurations.value[currentIndex.value] = (questionDurations.value[currentIndex.value] ?? 0) + 1
  }, 1000)
}

// ========== Quiz ==========
function selectAnswer(label: string) {
  if (submitting.value || submissionStarted.value) return
  userAnswers.value[currentIndex.value] = label
}

function prevQuestion() {
  if (currentIndex.value > 0) currentIndex.value--
}
function nextQuestion() {
  if (currentIndex.value < questions.value.length - 1) currentIndex.value++
}

function onQuizKeydown(event: KeyboardEvent) {
  if (activeTab.value !== 'quiz' || pageState.value !== 'quiz' || submitting.value || submissionStarted.value
    || event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return
  if (event.target instanceof Element
    && event.target.closest('input, textarea, select, button, a, [contenteditable], [role="button"]')) return

  if (event.key === 'ArrowLeft') prevQuestion()
  else if (event.key === 'ArrowRight') nextQuestion()
  else {
    const key = event.key.toUpperCase()
    const label = /^[1-9]$/.test(key) ? optionLabels.value[Number(key) - 1]
      : /^[A-Z]$/.test(key) ? optionLabels.value.find(option => option.toUpperCase() === key) : undefined
    if (label === undefined) return
    selectAnswer(label)
  }
  event.preventDefault()
}

async function submitQuiz() {
  if (submitting.value) return
  submitting.value = true
  try {
    const unanswered = questions.value.length - totalAnswered.value
    if (!submissionStarted.value && unanswered > 0) {
      try {
        await ElMessageBox.confirm(
          `还有 ${unanswered} 题未作答，确认交卷吗？`, '交卷确认',
          { confirmButtonText: '确认', cancelButtonText: '继续答题', type: 'warning' }
        )
      } catch { return }
    }
    submissionStarted.value = true
    if (timerInterval) clearInterval(timerInterval)

    for (let i = 0; i < questions.value.length; i++) {
      if (disposed) return
      if (quizResults.value[i]) continue // Never resubmit server-confirmed answers.
      const q = questions.value[i]
      if (!q?.id) {
        submissionErrors.value[i] = '题目缺少保存标识，请重新出题'
        continue
      }
      if (uncertainSubmissions.has(i)) {
        if (previouslySubmittedIds.has(q.id)) {
          submissionErrors.value[i] = '提交结果未确认，请查看答题记录'
          continue
        }
        // Freshly generated question IDs have no earlier attempt to confuse with this submission.
        try {
          const statuses = await quizApi.batchStatus([q.id])
          const saved = statuses[String(q.id)]
          if (saved) {
            quizResults.value[i] = saved
            delete submissionErrors.value[i]
            uncertainSubmissions.delete(i)
            continue
          }
          uncertainSubmissions.delete(i)
        } catch {
          submissionErrors.value[i] = '无法确认保存状态，请恢复网络后重试'
          continue
        }
      }
      try {
        quizResults.value[i] = await quizApi.submitAnswer(q.id, userAnswers.value[i] ?? '', questionDurations.value[i] ?? 0)
        delete submissionErrors.value[i]
      } catch (error: any) {
        if (!error?.response) {
          uncertainSubmissions.add(i)
          submissionErrors.value[i] = previouslySubmittedIds.has(q.id)
            ? '提交结果未确认，请查看答题记录'
            : '提交结果未确认，重试时将先核对保存状态'
        } else {
          submissionErrors.value[i] = '保存失败，请重试未保存题目'
        }
      }
    }
    if (Object.keys(quizResults.value).length === questions.value.length) {
      pageState.value = 'results'
    }
  } finally {
    submitting.value = false
  }
}

function retryWrong() {
  const wrong = questions.value.filter((_, i) => quizResults.value[i]?.correct === false)
  if (wrong.length === 0) return
  questions.value = wrong
  for (const q of wrong) if (q.id) previouslySubmittedIds.add(q.id)
  userAnswers.value = {}
  quizResults.value = {}
  submissionStarted.value = false
  submissionErrors.value = {}
  uncertainSubmissions.clear()
  currentIndex.value = 0
  timer.value = 0
  questionDurations.value = {}
  pageState.value = 'quiz'
  startTimer()
}

function backToSelection() {
  if (submitting.value) return
  if (timerInterval) clearInterval(timerInterval)
  selectedKbIds.value = new Set()
  pageState.value = 'selection'
}

// ========== History ==========
const activeTab = ref<'quiz' | 'history'>('quiz')
const records = ref<QuizRecordVO[]>([])
const recordLoading = ref(false)
const recordError = ref('')
let recordRequest = 0
const recordPage = ref(1)
const recordPageSize = ref(10)
const recordTotal = ref(0)
const recordTotalPages = ref(0)
const filterTopic = ref('')
const filterCorrect = ref('')
const filterDateFrom = ref('')
const filterDateTo = ref('')
const expandedRecord = ref<number | null>(null)
const recordTopics = ref<string[]>([])

function onFilterChange() {
  recordPage.value = 1
  fetchRecords()
}

async function fetchRecords() {
  const requestId = ++recordRequest
  recordLoading.value = true
  recordError.value = ''
  expandedRecord.value = null
  try {
    const res = await quizApi.listRecords({
      page: recordPage.value,
      size: recordPageSize.value,
      topic: filterTopic.value || undefined,
      correct: filterCorrect.value ? filterCorrect.value === 'true' : undefined,
      dateFrom: filterDateFrom.value || undefined,
      dateTo: filterDateTo.value || undefined,
    })
    if (requestId !== recordRequest || disposed) return
    records.value = res.records
    recordTotal.value = res.total
    recordTotalPages.value = res.totalPages
  } catch {
    if (requestId !== recordRequest || disposed) return
    recordError.value = '加载答题记录失败，请重试'
    records.value = []
    recordTotal.value = 0
    recordTotalPages.value = 0
  } finally {
    if (requestId === recordRequest) recordLoading.value = false
  }
}

async function fetchRecordTopics() {
  try {
    recordTopics.value = await quizApi.listRecordTopics()
  } catch { /* ignore */ }
}

function switchTab(tab: 'quiz' | 'history') {
  if (submitting.value) return
  activeTab.value = tab
  if (tab === 'history') {
    fetchRecordTopics()
    fetchRecords()
  }
}

function toggleExpand(id: number) {
  expandedRecord.value = expandedRecord.value === id ? null : id
}

function recordPrevPage() {
  if (recordPage.value > 1) {
    recordPage.value--
    fetchRecords()
  }
}

function recordNextPage() {
  if (recordPage.value < recordTotalPages.value) {
    recordPage.value++
    fetchRecords()
  }
}
</script>

<template>
  <div class="quiz-page">
    <!-- Header -->
    <div class="qp-hd">
      <div class="qp-tabs">
        <button :disabled="submitting" :class="['qp-tab', { active: activeTab === 'quiz' }]" @click="switchTab('quiz')">刷题</button>
        <button :disabled="submitting" :class="['qp-tab', { active: activeTab === 'history' }]" @click="switchTab('history')">记录</button>
      </div>
    </div>

    <QuizSetup v-if="activeTab === 'quiz' && pageState === 'selection'"
      v-model:difficulty="difficulty" v-model:question-count="questionCount" v-model:topic="topic"
      :rag-enabled="features.ragEnabled" :kb-list="kbList" :selected-kb-ids="selectedKbIds"
      :can-generate="canGenerate" :loading="loading" :generation-error="generationError"
      @toggle-kb="toggleKb" @start="startQuiz" />

    <QuizRunner v-else-if="activeTab === 'quiz' && pageState === 'quiz'"
      v-model:current-index="currentIndex" :question-count="questions.length" :current-question="currentQuestion"
      :option-labels="optionLabels" :user-answers="userAnswers" :total-answered="totalAnswered"
      :uses-knowledge-base="selectedKbIds.size > 0" :difficulty="difficulty" :timer="timer" :submitting="submitting"
      :submission-started="submissionStarted" :submission-message="submissionMessage"
      @select-answer="selectAnswer" @previous="prevQuestion" @next="nextQuestion" @submit="submitQuiz" @back="backToSelection" />

    <QuizResults v-else-if="activeTab === 'quiz' && pageState === 'results'"
      :questions="questions" :quiz-results="quizResults" :user-answers="userAnswers"
      :correct-count="correctCount" :timer="timer" @back="backToSelection" @retry-wrong="retryWrong" />

    <QuizHistory v-else-if="activeTab === 'history'"
      v-model:filter-topic="filterTopic" v-model:filter-correct="filterCorrect"
      v-model:filter-date-from="filterDateFrom" v-model:filter-date-to="filterDateTo"
      :records="records" :record-topics="recordTopics" :record-loading="recordLoading" :record-error="recordError"
      :record-page="recordPage" :record-total-pages="recordTotalPages" :record-total="recordTotal" :expanded-record="expandedRecord"
      @filter-change="onFilterChange" @retry="fetchRecords" @toggle-expand="toggleExpand"
      @previous="recordPrevPage" @next="recordNextPage" />
  </div>
</template>

<style scoped>
.quiz-page { height: 100%; min-width: 0; display: flex; flex-direction: column; }
.qp-body { flex: 1; min-height: 0; overflow-y: auto; }
.qp-body-full { padding: 0; }

/* Header */
.qp-hd {
  display: flex; align-items: center; gap: 14px;
  padding-bottom: 16px; flex-shrink: 0;
}

/* ====== Tabs ====== */
.qp-tabs {
  display: flex; gap: 4px;
  background: var(--bg-glass);
  border: 1px solid var(--border);
  border-radius: var(--rad-sm);
  padding: 3px;
}
.qp-tab {
  padding: 6px 20px; border: none; border-radius: 6px;
  background: transparent; color: var(--text-mut);
  font-size: 13px; font-weight: 600; font-family: var(--font);
  cursor: pointer; transition: all .15s;
}
.qp-tab:hover { color: var(--text); }
.qp-tab.active { background: var(--accent); color: var(--on-accent); }

:deep(.btn-nav) {
  padding: 8px 18px; border-radius: var(--rad-xs);
  border: 1px solid var(--border); background: transparent;
  color: var(--text-mut); font-size: 12px; font-family: var(--font);
  cursor: pointer; transition: all .15s; font-weight: 500;
}
:deep(.btn-nav:hover:not(:disabled)) { border-color: var(--border-active); color: var(--text); }
:deep(.btn-nav:disabled) { opacity: .25; cursor: not-allowed; }

:deep(.quiz-markdown p + p) { margin-top: 6px; }
:deep(.quiz-markdown pre) {
  margin: 6px 0; padding: 8px 12px; overflow-x: auto; border-radius: 6px;
  color: var(--text); background: var(--bg-code); font: 400 12px/1.55 var(--font-mono);
}
:deep(.quiz-markdown code) { font-family: var(--font-mono); }
:deep(.quiz-markdown ul), :deep(.quiz-markdown ol) { padding-left: 20px; }
:deep(.quiz-markdown img) { max-width: 100%; }
</style>

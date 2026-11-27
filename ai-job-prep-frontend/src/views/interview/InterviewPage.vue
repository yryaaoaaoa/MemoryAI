<script setup lang="ts">
import { ref, reactive, computed, onMounted, onBeforeUnmount, watch } from 'vue'
import { onBeforeRouteLeave, useRoute, useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { interviewApi } from '@/api/interview.api'
import { resumeApi } from '@/api/resume.api'
import type { Resume } from '@/api/resume.api'
import { useAuthStore } from '@/stores/auth.store'
import { useInterviewStore } from '@/stores/interview.store'
import type { SkillDTO, SessionListItem, InterviewQuestionDTO } from '@/api/interview.api'

const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
const store = useInterviewStore()

type Phase = 'list' | 'setup' | 'interview' | 'completed'
const phase = ref<Phase>('list')

watch(() => route.query.create, (create) => {
  if (create !== '1') return
  phase.value = 'setup'
  void router.replace('/interview')
}, { immediate: true })

// === List ===
const sessions = ref<SessionListItem[]>([])
const loading = ref(false)
let sessionListVersion = 0
const filterTab = ref<'all' | 'active' | 'done'>('all')

const filteredSessions = computed(() => {
  const all = sessions.value
  if (filterTab.value === 'active') return all.filter(s => s.status === 'CREATED' || s.status === 'IN_PROGRESS')
  if (filterTab.value === 'done') return all.filter(s => s.status === 'COMPLETED' || s.status === 'EVALUATED')
  return all
})

const statusMeta = (s: SessionListItem): string => {
  if (s.status === 'EVALUATED') return '已评估'
  if (s.status === 'COMPLETED') return '已完成'
  if (s.status === 'IN_PROGRESS') return '进行中'
  return '未开始'
}

async function loadSessions() {
  const version = ++sessionListVersion
  loading.value = true
  try {
    const list = await interviewApi.listSessions()
    if (version === sessionListVersion) sessions.value = list
  } catch { /* The request interceptor reports the error. */ }
  finally { if (version === sessionListVersion) loading.value = false }
}

function viewSession(sid: string) {
  router.push(`/interview/report/${sid}`)
}

async function continueSession(sid: string) {
  try {
    const loaded = await store.load(sid)
    if (!loaded) return
    if (loaded.status === 'COMPLETED' || loaded.status === 'EVALUATED') {
      viewSession(sid)
    } else {
      phase.value = 'interview'
    }
  } catch { /* request interceptor displays the failure */ }
}

function openSession(s: SessionListItem) {
  if (s.status === 'COMPLETED' || s.status === 'EVALUATED') viewSession(s.sessionId)
  else continueSession(s.sessionId)
}

async function deleteSession(sid: string) {
  try {
    await ElMessageBox.confirm('确定删除此面试会话？', '确认')
    await interviewApi.deleteSession(sid)
    loadSessions()
  } catch { /* cancel */ }
}

// === Setup ===
const skills = ref<SkillDTO[]>([])
const selectedSkillId = ref('java-backend')
const difficulty = ref('mid')
const questionCount = ref(6)
const interviewMode = ref('batch')
const creating = ref(false)
const createdSkills = reactive(new Map<string, string>())

const resumeList = ref<Resume[]>([])
const selectedResumeId = ref<number | null>(null)

onMounted(async () => {
  loadSessions()
  interviewApi.listSkills().then(res => skills.value = res).catch(() => {})
  resumeApi.list().then(res => {
    resumeList.value = res.filter(r => r.status === 'READY')
  }).catch(() => {})
})

const skillDescr = computed(() => skills.value.find(s => s.id === selectedSkillId.value)?.description ?? '')

function skillName(skillId: string) {
  return skills.value.find(s => s.id === skillId)?.name || (skillId === 'custom' ? '自定义面试' : skillId)
}

const sessionSkillName = computed(() => {
  const session = store.session
  if (!session) return ''
  const skillId = session.skillId
    || sessions.value.find(s => s.sessionId === session.sessionId)?.skillId
    || createdSkills.get(session.sessionId)
    || ''
  return skillName(skillId)
})

async function createSession() {
  const skillId = selectedSkillId.value
  const resumeId = selectedResumeId.value
  creating.value = true
  try {
    const created = await store.create({
      skillId,
      difficulty: difficulty.value,
      questionCount: questionCount.value,
      mode: interviewMode.value,
      resumeId,
    })
    if (created) {
      if (resumeId === null && !createdSkills.has(created.sessionId) && !sessions.value.some(s => s.sessionId === created.sessionId)) {
        createdSkills.set(created.sessionId, skillId)
      }
      phase.value = 'interview'
      void loadSessions()
    }
  } catch { /* handled */ }
  finally { creating.value = false }
}

// === Interview ===
const answerText = ref('')
const submitting = ref(false)
const saving = ref(false)
const completing = ref(false)
const answerBusy = computed(() => submitting.value || saving.value || completing.value)
const currentQuestion = ref<InterviewQuestionDTO | null>(null)
const hasUnsavedDraft = computed(() => phase.value === 'interview' && !!store.session && !!currentQuestion.value
  && answerText.value !== (currentQuestion.value.userAnswer ?? ''))

async function confirmLeavingInterview() {
  if (!hasUnsavedDraft.value) return true
  try {
    await ElMessageBox.confirm('当前回答有未保存的改动，离开后将丢失。', '离开面试', {
      confirmButtonText: '离开', cancelButtonText: '继续答题', type: 'warning',
    })
    return true
  } catch { return false }
}

function beforeUnload(event: BeforeUnloadEvent) {
  if (!hasUnsavedDraft.value) return
  event.preventDefault()
  event.returnValue = true
}

onBeforeRouteLeave(confirmLeavingInterview)
let unregisterBeforeLogout: (() => void) | undefined
onMounted(() => { unregisterBeforeLogout = auth.registerBeforeLogout(confirmLeavingInterview) })
watch(hasUnsavedDraft, dirty => {
  if (dirty) window.addEventListener('beforeunload', beforeUnload)
  else window.removeEventListener('beforeunload', beforeUnload)
})
onBeforeUnmount(() => {
  unregisterBeforeLogout?.()
  window.removeEventListener('beforeunload', beforeUnload)
})

async function exitInterview() {
  if (await confirmLeavingInterview()) phase.value = 'list'
}

watch(() => store.session, (s) => {
  if (!s) return
  currentQuestion.value = s.questions[s.currentQuestionIndex] ?? null
  answerText.value = currentQuestion.value?.userAnswer ?? ''
}, { immediate: true })

async function persistDraft(sessionId: string, question: InterviewQuestionDTO, answer: string) {
  await interviewApi.saveAnswer(sessionId, question.questionIndex, answer)
  if (store.session?.sessionId !== sessionId) return
  const saved = { ...question, userAnswer: answer }
  store.session.questions[question.questionIndex] = saved
  if (currentQuestion.value?.questionIndex === question.questionIndex) currentQuestion.value = saved
}

async function saveDraft() {
  if (answerBusy.value || !store.session || !currentQuestion.value) return
  saving.value = true
  try {
    await persistDraft(store.session.sessionId, currentQuestion.value, answerText.value)
    ElMessage.success('答案已暂存')
  } catch { /* Keep the editor and its unsaved answer intact. */ }
  finally { saving.value = false }
}

async function submitAnswer() {
  if (answerBusy.value) return
  const s = store.session
  if (!s || !currentQuestion.value) return
  if (!answerText.value.trim()) { ElMessage.warning('请先填写答案'); return }
  submitting.value = true
  try {
    const questionIndex = currentQuestion.value.questionIndex
    const answer = answerText.value
    const result = await interviewApi.submitAnswer(s.sessionId, questionIndex, answer)
    if (store.session !== s) return
    const questions = s.questions.map(q => q.questionIndex === questionIndex ? { ...q, userAnswer: answer } : q)
    if (result.nextQuestion) questions[result.nextQuestion.questionIndex] = result.nextQuestion
    store.session = { ...s, questions, currentQuestionIndex: result.currentIndex, totalQuestions: result.totalQuestions,
      status: result.hasNext ? 'IN_PROGRESS' : 'COMPLETED' }
    if (!result.hasNext) {
      currentQuestion.value = null; phase.value = 'completed'
      ElMessage.success('全部答完！评估已开始，请稍后再查看报告')
    }
  } catch { /* handled */ }
  finally { submitting.value = false }
}

async function completeEarly() {
  if (answerBusy.value) return
  const s = store.session
  if (!s) return
  completing.value = true
  try {
    await ElMessageBox.confirm('确定提前交卷？未答题目将记为未回答。', '确认', {
      confirmButtonText: '提前交卷', cancelButtonText: '继续答题',
    })
    const question = currentQuestion.value
    if (question && answerText.value !== (question.userAnswer ?? '')) {
      await persistDraft(s.sessionId, question, answerText.value)
    }
    await interviewApi.completeInterview(s.sessionId)
    s.status = 'COMPLETED'
    phase.value = 'completed'
    ElMessage.success('已交卷，评估已开始')
  } catch { /* Cancellation/save failure keeps the current draft editable. */ }
  finally { completing.value = false }
}

function goToReport() {
  const sid = store.session?.sessionId
  if (sid) router.push(`/interview/report/${sid}`)
}

function statusBadgeClass(status: string): string {
  if (status === 'EVALUATED') return 'sc-badge sc-badge-ev'
  if (status === 'COMPLETED') return 'sc-badge sc-badge-cp'
  if (status === 'IN_PROGRESS') return 'sc-badge sc-badge-ip'
  return 'sc-badge sc-badge-cr'
}
</script>

<template>
<!-- ════════════ 1 · 列表 ════════════ -->
<div v-if="phase === 'list'" class="page">
  <div class="ph">
    <div><h1 class="pg-ttl">模拟面试</h1><p class="pg-sub">你的求职实战训练记录</p></div>
    <button class="btn btn-accent" @click="phase='setup'">＋ 新面试</button>
  </div>

  <div class="tabbar">
    <button :class="['tb', filterTab==='all'?'on':'']" @click="filterTab='all'">全部</button>
    <button :class="['tb', filterTab==='active'?'on':'']" @click="filterTab='active'">进行中</button>
    <button :class="['tb', filterTab==='done'?'on':'']" @click="filterTab='done'">已完成</button>
  </div>

  <div v-if="loading" class="empty">加载中...</div>
  <div v-else-if="filteredSessions.length === 0" class="empty">暂无面试记录</div>
  <div v-else class="sl">
    <div v-for="s in filteredSessions" :key="s.sessionId" class="sc">
      <div class="sc-body" role="button" tabindex="0" @click="openSession(s)" @keydown.enter="openSession(s)" @keydown.space.prevent="openSession(s)">
        <div class="sc-hdr">
          <span class="sc-title">{{ skillName(s.skillId) }}</span>
          <span :class="statusBadgeClass(s.status)">{{ statusMeta(s) }}</span>
        </div>
        <div class="sc-meta">
          <span>{{ s.difficulty === 'junior' ? '初级' : s.difficulty === 'senior' ? '高级' : '中级' }} · {{ s.totalQuestions }} 题</span>
          <span v-if="s.overallScore != null" class="sc-score" :style="{ color: s.overallScore >= 80 ? 'var(--green)' : s.overallScore >= 60 ? 'var(--amber)' : 'var(--red)' }">{{ s.overallScore }} 分</span>
          <span v-else class="sc-score">—</span>
        </div>
      </div>
      <div class="sc-acts">
        <button v-if="s.status==='CREATED'||s.status==='IN_PROGRESS'" class="sa sa-go" @click="continueSession(s.sessionId)">继续</button>
        <button v-else-if="s.status==='COMPLETED'||s.status==='EVALUATED'" class="sa sa-go" @click="viewSession(s.sessionId)">{{ s.status === 'COMPLETED' ? '查看评估进度' : '报告' }}</button>
        <button class="sa sa-del" @click="deleteSession(s.sessionId)">删除</button>
      </div>
    </div>
  </div>
</div>

<!-- ════════════ 2 · 创建 ════════════ -->
<div v-else-if="phase === 'setup'" class="page" style="max-width:520px">
  <div class="ph">
    <div><h1 class="pg-ttl">创建模拟面试</h1><p class="pg-sub">配置面试参数后开始你的训练</p></div>
    <button class="btn" @click="phase='list'">← 返回</button>
  </div>

  <div class="sg">
    <span class="sg-lbl">面试方向</span>
    <div class="chip-grid">
      <button v-for="sk in skills" :key="sk.id"
        :class="['chip', selectedSkillId===sk.id?'on':'']"
        @click="selectedSkillId=sk.id">{{ sk.name }}</button>
    </div>
    <p v-if="skillDescr" class="sg-descr">{{ skillDescr }}</p>
  </div>
  <div class="sg">
    <span class="sg-lbl">难度</span>
    <div class="chip-row">
      <button :class="['chip', difficulty==='junior'?'on':'']" @click="difficulty='junior'">初级（校招/0-1年）</button>
      <button :class="['chip', difficulty==='mid'?'on':'']" @click="difficulty='mid'">中级（1-3年）</button>
      <button :class="['chip', difficulty==='senior'?'on':'']" @click="difficulty='senior'">高级（3年+）</button>
    </div>
  </div>
  <div class="sg">
    <span class="sg-lbl">题量</span>
    <div class="chip-row">
      <button v-for="n in [3,6,10]" :key="n" :class="['chip', questionCount===n?'on':'']" @click="questionCount=n">{{ n }} 题</button>
    </div>
  </div>
  <div class="sg">
    <span class="sg-lbl">关联简历 <span style="font-weight:400;color:var(--text-dim)">（选填，结合简历内容出题）</span></span>
    <div class="chip-row">
      <button :class="['chip', selectedResumeId===null?'on':'']" @click="selectedResumeId=null">不关联</button>
      <button v-for="r in resumeList" :key="r.id"
        :class="['chip', selectedResumeId===Number(r.id)?'on':'']"
        @click="selectedResumeId=Number(r.id)">{{ r.fileName }}</button>
    </div>
    <p v-if="resumeList.length === 0" class="sg-descr">暂无已解析的简历，可前往「简历解析」页面上传</p>
  </div>
  <div class="sg">
    <span class="sg-lbl">模式</span>
    <div class="chip-row">
      <button :class="['chip', interviewMode==='batch'?'on':'']" @click="interviewMode='batch'">批量出题</button>
      <button :class="['chip', interviewMode==='dynamic'?'on':'']" @click="interviewMode='dynamic'">动态出题</button>
    </div>
    <p class="sg-descr">{{ interviewMode === 'dynamic' ? '逐题出，根据回答质量动态调整后续题目' : '一次生成所有题目，逐题回答' }}</p>
  </div>
  <div class="setup-acts">
    <button class="btn btn-accent" :disabled="creating" @click="createSession">{{ creating ? '生成中...' : '开始面试  →' }}</button>
    <button class="btn" @click="phase='list'">取消</button>
  </div>
</div>

<!-- ════════════ 3 · 答题 ════════════ -->
<div v-else-if="phase === 'interview'" class="page">
  <div class="ph">
    <div><h1 class="pg-ttl">模拟面试</h1><p class="pg-sub">{{ sessionSkillName }}</p></div>
    <button class="btn" :disabled="answerBusy" @click="exitInterview">退出</button>
  </div>

  <div class="pv">
    <div class="pv-bar"><div class="pv-fill" :style="{ width: store.session ? (store.session.currentQuestionIndex / Math.max(store.session.totalQuestions, 1) * 100) + '%' : '0%' }" /></div>
    <span class="pv-lbl">Q{{ (store.session?.currentQuestionIndex ?? 0) + 1 }}</span>
  </div>

  <template v-if="currentQuestion">
    <div class="qb">
      <span class="qb-tag">● {{ currentQuestion.category }}</span>
      <p class="qb-t">{{ currentQuestion.question }}</p>
      <div v-if="currentQuestion.isFollowUp" class="qb-fup">追问基于：#{{ currentQuestion.parentQuestionIndex }}</div>
    </div>
    <div class="ans-area">
      <span class="ans-lbl">你的回答</span>
      <textarea v-model="answerText" :disabled="answerBusy" class="ans-ta" aria-label="面试回答" placeholder="输入你的回答..." rows="6" />
    </div>
    <div class="iv-acts">
      <button class="btn btn-accent" :disabled="answerBusy" @click="submitAnswer">{{ submitting ? '提交中...' : '提交并继续' }}</button>
      <button class="btn" :disabled="answerBusy" @click="saveDraft">{{ saving ? '暂存中...' : '暂存' }}</button>
      <button class="btn btn-del" :disabled="answerBusy" @click="completeEarly">{{ completing ? '交卷中...' : '提前交卷' }}</button>
    </div>
  </template>
  <div v-else class="empty">加载题目中...</div>
</div>

<!-- ════════════ 4 · 完成 ════════════ -->
<div v-else-if="phase === 'completed'" class="page" style="text-align:center;padding-top:80px">
  <div class="done-icon">✓</div>
  <h2 class="done-title">面试完成</h2>
  <p class="done-sub">{{ store.session?.totalQuestions ?? 0 }} 题已提交评估</p>
  <div style="margin-top:24px;display:flex;gap:10px;justify-content:center">
    <button class="btn btn-accent" @click="goToReport">查看报告</button>
    <button class="btn" @click="() => { store.clear(); phase='list'; loadSessions() }">返回列表</button>
  </div>
</div>
</template>

<style scoped>
/* ── root page ── */
.page { max-width:900px; margin:0 auto; }
.ph { display:flex; align-items:center; justify-content:space-between; margin-bottom:28px; flex-wrap:wrap; gap:14px; }
.pg-ttl { font-family:var(--font-display); font-size:26px; font-weight:800; letter-spacing:-.5px; }
.pg-sub { font-size:13px; color:var(--text-mut); margin-top:2px; }
.empty { text-align:center; padding:80px 0; color:var(--text-dim); font-size:14px; }

/* ── buttons ── */
.btn { background:transparent; color:var(--text); border:1px solid var(--border); padding:9px 22px; border-radius:10px; cursor:pointer; font-size:13px; font-family:var(--font); transition:all .15s; white-space:nowrap; }
.btn:hover { border-color:var(--accent); color:var(--accent); }
.btn-accent { background:var(--accent); color:var(--on-accent); border-color:var(--accent); font-weight:600; }
.btn-accent:hover { background:var(--accent-dim); border-color:var(--accent-dim); color:var(--on-accent); }
.btn-accent:disabled { opacity:0.4; cursor:not-allowed; }
.btn-del { color:var(--red); border-color:rgba(248,113,113,0.2); }
.btn-del:hover { border-color:var(--red); color:var(--red); background:rgba(248,113,113,0.04); }

/* ── tab bar ── */
.tabbar { display:flex; gap:2px; background:var(--bg-glass); border:1px solid var(--border); border-radius:12px; padding:3px; margin-bottom:24px; width:fit-content; }
.tb { padding:7px 20px; border:none; border-radius:10px; background:transparent; color:var(--text-mut); cursor:pointer; font-size:12px; font-family:var(--font); transition:all .12s; }
.tb.on { background:var(--accent); color:var(--on-accent); font-weight:600; }
.tb:hover:not(.on) { color:var(--text); }

/* ── session list ── */
.sl { display:flex; flex-direction:column; gap:6px; }
.sc { display:flex; align-items:center; background:var(--bg-glass); border:1px solid var(--border); border-radius:12px; overflow:hidden; transition:all .2s; }
.sc:hover { border-color:var(--border-active); }
.sc-body { flex:1; padding:16px 22px; cursor:pointer; display:flex; align-items:center; gap:14px; }
.sc-hdr { display:flex; align-items:center; gap:10px; min-width:0; flex:1; }
.sc-title { font-weight:600; font-size:14px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.sc-badge { font-size:11px; padding:2px 10px; border-radius:6px; font-weight:500; border:1px solid var(--border); background:rgba(255,255,255,0.02); white-space:nowrap; }
.sc-badge-ev { border-color:var(--green); color:var(--green); background:rgba(52,211,153,0.06); }
.sc-badge-ip { border-color:var(--accent); color:var(--accent); background:rgba(56,189,248,0.06); }
.sc-badge-cp { border-color:var(--amber); color:var(--amber); background:rgba(251,191,36,0.06); }
.sc-badge-cr { border-color:var(--text-dim); color:var(--text-mut); }
.sc-meta { display:flex; gap:14px; font-size:12px; color:var(--text-mut); white-space:nowrap; }
.sc-score { font-family:var(--font-display); font-weight:700; }
.sc-acts { display:flex; border-left:1px solid var(--border); }
.sa { background:transparent; border:none; color:var(--text-mut); padding:6px 18px; cursor:pointer; font-size:12px; transition:all .12s; font-family:var(--font); white-space:nowrap; }
.sa:hover { background:var(--bg-hover); color:var(--text); }
.sa-go { color:var(--accent); }
.sa-del:hover { color:var(--red); }

/* ── setup ── */
.sg { margin-bottom:22px; }
.sg-lbl { display:block; font-size:12px; font-weight:600; margin-bottom:8px; color:var(--text); }
.sg-descr { font-size:12px; color:var(--text-dim); margin-top:10px; line-height:1.7; }
.chip-grid { display:flex; flex-wrap:wrap; gap:6px; }
.chip-row { display:flex; flex-wrap:wrap; gap:6px; }
.chip { padding:8px 18px; border:1px solid var(--border); border-radius:10px; background:transparent; color:var(--text-mut); cursor:pointer; font-size:13px; transition:all .12s; font-family:var(--font); }
.chip:hover { border-color:var(--accent); color:var(--text); }
.chip.on { border-color:var(--accent); background:var(--accent-glow); color:var(--accent); }

/* ── progress ── */
.pv { display:flex; align-items:center; gap:10px; margin-bottom:24px; }
.pv-bar { flex:1; height:3px; background:var(--control-track); border-radius:2px; overflow:hidden; }
.pv-fill { height:100%; background:var(--accent); border-radius:2px; transition:width .35s; }
.pv-lbl { font-size:13px; color:var(--text-mut); white-space:nowrap; font-weight:600; }

/* ── question box ── */
.qb { border:1px solid var(--border); border-radius:14px; padding:24px 28px; margin-bottom:20px; }
.qb-tag { display:inline-flex; align-items:center; gap:4px; font-size:12px; color:var(--accent); font-weight:500; margin-bottom:12px; }
.qb-t { font-size:15px; line-height:1.8; color:var(--text); }
.qb-fup { margin-top:16px; padding:14px 18px; border-left:2px solid var(--accent); background:rgba(167,139,250,0.03); border-radius:0 8px 8px 0; font-size:13px; color:var(--accent); line-height:1.7; }
.qb-fup::before { content:'追问'; display:block; font-size:10px; font-weight:600; margin-bottom:4px; letter-spacing:.5px; }

/* ── answer ── */
.ans-area { margin-bottom:16px; }
.ans-lbl { display:block; font-size:12px; font-weight:600; margin-bottom:8px; color:var(--text); }
.ans-ta { width:100%; min-height:140px; resize:vertical; background:var(--bg-input); border:1px solid var(--border); border-radius:12px; color:var(--text); font-family:var(--font); font-size:14px; line-height:1.7; padding:16px 18px; transition:all .2s; outline:none; }
.ans-ta:focus { border-color:var(--accent); box-shadow:0 0 0 3px var(--accent-glow); }
.ans-ta::placeholder { color:var(--text-dim); }

/* ── actions ── */
.iv-acts { display:flex; gap:10px; flex-wrap:wrap; }

/* ── done ── */
.done-icon { display:inline-flex; width:52px; height:52px; border-radius:50%; background:var(--green); color:#000; font-size:22px; align-items:center; justify-content:center; margin-bottom:16px; font-weight:700; }
.done-title { font-family:var(--font-display); font-size:22px; font-weight:800; margin-bottom:8px; }
.done-sub { font-size:14px; color:var(--text-mut); }

/* ── setup acts ── */
.setup-acts { display:flex; gap:10px; margin-top:28px; }
@media (max-width: 768px) {
  .sc { flex-wrap: wrap; }
  .sc-body { min-width: 0; flex-basis: 100%; flex-direction: column; align-items: stretch; padding: 16px; gap: 8px; }
  .sc-acts { width: 100%; justify-content: flex-end; border-left: none; border-top: 1px solid var(--border); padding: 8px; }
  .sc-hdr { flex-wrap: wrap; }
  .sc-meta { flex-wrap: wrap; gap: 8px; }
  .qb { padding: 16px; }
  .chip { max-width: 100%; overflow-wrap: anywhere; }
  .tb { padding-inline: 14px; }
}
</style>

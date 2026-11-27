<script setup lang="ts">
import { ref, reactive, computed, nextTick, onMounted, onBeforeUnmount, watch } from 'vue'
import { isNavigationFailure, NavigationFailureType, onBeforeRouteLeave, useRoute, useRouter, type RouteLocationNormalized } from 'vue-router'
import ChatMessageItem, { type ChatMessage, type ToolCallEntry, responseStatus } from '@/components/chat/ChatMessageItem.vue'
import ResumeSidebar from '@/components/chat/ResumeSidebar.vue'
import SessionListDialog from '@/components/chat/SessionListDialog.vue'
import SourceReviewPanel from '@/components/chat/SourceReviewPanel.vue'
import LearningTreePanel from '@/components/notes/LearningTreePanel.vue'
import { notesApi, type LearningNote, type LearningTreeState, type LearningNodeConversation } from '@/api/learning-notes.api'
import { flattenNodes, readTree, type KnowledgeNode } from '@/utils/knowledge-tree'
import { useFeaturesStore } from '@/stores/features.store'
import { useAuthStore } from '@/stores/auth.store'
import { ElMessage, ElMessageBox } from 'element-plus'
import 'katex/dist/katex.min.css'
import '@/styles/math.css'
import { ragApi, type ChatMessageDTO, type ChatSessionDTO } from '@/api/rag.api'
import { resumeApi, type Resume } from '@/api/resume.api'
import { connectSSE } from '@/api/sse'
import type { ToolCall } from '@/types'

const route = useRoute()
const router = useRouter()
const features = useFeaturesStore()
const linkedNote = ref<LearningNote | null>(null)
const historyNote = ref<LearningNote | null>(null)
const hasHistoricalNote = computed(() => !!linkedNote.value && (!linkedNote.value.treeJson ||
  flattenNodes(readTree(linkedNote.value.treeJson).nodes).some(({ node }) => !!node.body.trim())))
const treeOpen = ref(true)
const automaticNotes = ref(true)
const treeState = ref<LearningTreeState>({ note: null, status: 'idle', nodeId: null, messageId: null, error: null })
const treeRetrying = ref(false)
const treeLoadFailed = ref(false)
const discussionNode = ref<Pick<KnowledgeNode, 'id' | 'title'> | null>(null)
const inputArea = ref<HTMLTextAreaElement>()
const selectedNode = ref<KnowledgeNode | null>(null)
const nodeReview = ref<LearningNodeConversation | null>(null)
const nodeReviewLoading = ref(false)
const nodeReviewError = ref('')
const reviewPanel = ref<InstanceType<typeof SourceReviewPanel>>()
const suggestions = ref<string[]>([])
const suggestionsLoading = ref(false)
const suggestionsError = ref('')
const suggestionCache = new Map<string, string[]>()
let nodeRequestVersion = 0
let suggestionRequestVersion = 0
let suggestionRequestKey = ''
let chatRevision = 0
let treeTimer: ReturnType<typeof setTimeout> | undefined
let treeRequestVersion = 0
let expectedTreeMessageId: number | undefined
let treePollStarted = 0

const inputText = ref('')
const useKnowledgeBase = ref(false)
const messages = ref<ChatMessage[]>([])
const showHot = ref(true)
const loading = ref(false)
const chatArea = ref<HTMLDivElement>()
let nextMessageId = 0
let scrollFrame: number | undefined
let followChat = true
let lastScrollTop = 0
const sessionId = ref<number | undefined>(undefined)
const sessionLoading = ref(true)
const sessionError = ref('')
let sessionVersion = 0
let disposed = false
let leaving = false
const resumeSaving = ref(false)
const showingSessions = ref(false)
const sessions = ref<ChatSessionDTO[]>([])
const deletedSessionIds = new Set<number>()
const deletingSession = ref(false)
let pendingDeletion: { id: number; request: Promise<void> } | undefined
const abortCtrl = ref<AbortController | null>(null)
const lastUsage = ref<{ prompt: number; completion: number; total: number } | null>(null)

const sidebarOpen = ref(false)
const resumeList = ref<Resume[]>([])
const sessionResumeId = ref<number | null>(null)
const auth = useAuthStore()
const sessionStorageKey = () => `rag_session_id:${auth.userId}`
const automaticNotesKey = () => `learning_tree_enabled:${auth.userId}`
const suggestionDisabledReason = computed(() => inputText.value.trim() ? '先发送或清空输入框里的草稿，再选择推荐。'
  : loading.value ? '正在回答，完成后可以接着问。' : sessionLoading.value || sessionError.value || !sessionId.value ? '会话加载完成后可以接着问。' : '')

function clearSuggestions() {
  ++suggestionRequestVersion
  suggestionRequestKey = ''
  suggestions.value = []
  suggestionsLoading.value = false
  suggestionsError.value = ''
  suggestionCache.clear()
}

function suggestionKey(nodeId: string) {
  return `${sessionId.value}:${linkedNote.value?.version}:${nodeId}:${chatRevision}`
}

async function loadSuggestions(force = false) {
  if (!selectedNode.value || !sessionId.value || loading.value || sessionLoading.value) return
  const nodeId = selectedNode.value.id
  const key = suggestionKey(nodeId)
  if (!force && suggestionsLoading.value && suggestionRequestKey === key) return
  const requestVersion = ++suggestionRequestVersion
  suggestionRequestKey = key
  suggestionsError.value = ''
  const cached = suggestionCache.get(key)
  if (!force && cached) { suggestions.value = cached; suggestionsLoading.value = false; return }
  suggestions.value = []
  suggestionsLoading.value = true
  try {
    const result = await notesApi.nodeSuggestions(sessionId.value, nodeId)
    if (requestVersion !== suggestionRequestVersion || selectedNode.value?.id !== nodeId || suggestionKey(nodeId) !== key) return
    suggestions.value = result.questions
    suggestionCache.set(key, result.questions)
  } catch {
    if (requestVersion === suggestionRequestVersion) suggestionsError.value = '暂时无法推荐问题，原问答仍可查看。'
  } finally {
    if (requestVersion === suggestionRequestVersion) suggestionsLoading.value = false
  }
}

async function selectTreeNode(node: KnowledgeNode | null) {
  historyNote.value = null
  const requestVersion = ++nodeRequestVersion
  ++suggestionRequestVersion
  suggestionRequestKey = ''
  suggestions.value = []
  suggestionsLoading.value = false
  suggestionsError.value = ''
  selectedNode.value = node
  nodeReviewError.value = ''
  if (!node) {
    nodeReview.value = null
    nodeReviewLoading.value = false
    clearSuggestions()
    return
  }
  nodeReview.value = { nodeId: node.id, title: node.title, messages: [] }
  nodeReviewLoading.value = true
  void loadSuggestions()
  if (!sessionId.value) return
  try {
    const result = await notesApi.nodeConversation(sessionId.value, node.id)
    if (requestVersion !== nodeRequestVersion) return
    nodeReview.value = result
  } catch {
    if (requestVersion === nodeRequestVersion) nodeReviewError.value = '无法读取原问答，请重试。'
  } finally {
    if (requestVersion === nodeRequestVersion) {
      nodeReviewLoading.value = false
      await nextTick()
      if (requestVersion === nodeRequestVersion) reviewPanel.value?.scrollToStart()
    }
  }
}

function returnToChat() {
  historyNote.value = null
  ++nodeRequestVersion
  nodeReview.value = null
  nodeReviewLoading.value = false
  nodeReviewError.value = ''
  void scrollToBottom()
}

async function openHistoricalNote() {
  if (!linkedNote.value || !hasHistoricalNote.value) return
  ++nodeRequestVersion
  nodeReview.value = null
  nodeReviewLoading.value = false
  nodeReviewError.value = ''
  historyNote.value = linkedNote.value
  await nextTick()
  reviewPanel.value?.scrollToStart()
}

function stopTreePolling() {
  clearTimeout(treeTimer)
  treeTimer = undefined
  ++treeRequestVersion
}

async function refreshLearningTree(expectedMessageId?: number) {
  if (!sessionId.value || deletedSessionIds.has(sessionId.value)) return
  stopTreePolling()
  const requestVersion = treeRequestVersion
  const version = sessionVersion
  const id = sessionId.value
  if (expectedMessageId) {
    expectedTreeMessageId = Math.max(expectedTreeMessageId || 0, expectedMessageId)
    treePollStarted = Date.now()
    treeState.value = { ...treeState.value, status: 'pending', error: null }
  }
  try {
    const state = await notesApi.learningTree(id)
    if (version !== sessionVersion || requestVersion !== treeRequestVersion) return
    linkedNote.value = state.note
    treeLoadFailed.value = false
    const awaitingReply = !!expectedTreeMessageId && (state.messageId ?? 0) < expectedTreeMessageId && state.status !== 'failed'
    if (!awaitingReply) expectedTreeMessageId = undefined
    treeState.value = awaitingReply ? { ...state, status: 'pending' } : state
    if (treeState.value.status === 'pending') {
      if (!treePollStarted) treePollStarted = Date.now()
      if (Date.now() - treePollStarted < 180_000) {
        treeTimer = setTimeout(() => { void refreshLearningTree() }, 1500)
      } else {
        treeLoadFailed.value = true
        treeState.value = { ...state, status: 'failed', error: '暂未取得整理结果，可以稍后重试。问答已保留。' }
      }
    } else {
      treePollStarted = 0
      if (!loading.value) void loadSuggestions()
    }
  } catch {
    if (version !== sessionVersion || requestVersion !== treeRequestVersion) return
    treeLoadFailed.value = true
    treeState.value = { ...treeState.value, status: 'failed', error: '无法读取问题目录，请重试。聊天可以继续。' }
  }
}

async function retryLearningTree() {
  if (!sessionId.value || treeRetrying.value) return
  stopTreePolling()
  const version = sessionVersion
  treeRetrying.value = true
  treePollStarted = Date.now()
  try {
    if (!treeLoadFailed.value) {
      const state = await notesApi.retryLearningTree(sessionId.value)
      if (version !== sessionVersion) return
      treeState.value = state
      linkedNote.value = state.note
    }
    if (version === sessionVersion) await refreshLearningTree()
  } catch {
    if (version === sessionVersion) treeState.value = { ...treeState.value, status: 'failed', error: '无法重新整理，请稍后重试。' }
  } finally {
    if (version === sessionVersion) treeRetrying.value = false
  }
}

function toggleAutomaticNotes() {
  automaticNotes.value = !automaticNotes.value
  localStorage.setItem(automaticNotesKey(), String(automaticNotes.value))
}

function continueFromNode(node: KnowledgeNode) {
  returnToChat()
  discussionNode.value = { id: node.id, title: node.title }
  void nextTick(() => inputArea.value?.focus())
}

function sendSuggestion(question: string, node: KnowledgeNode) {
  if (suggestionDisabledReason.value) return
  void send({ question, node })
}

async function loadResumes() {
  try {
    const all = await resumeApi.list()
    resumeList.value = all.filter(r => r.status === 'READY')
  } catch { /* ok */ }
}

async function setSessionResume(resumeId: number | null) {
  if (!sessionId.value || sessionLoading.value || sessionError.value || resumeSaving.value) return
  const id = sessionId.value
  const version = sessionVersion
  resumeSaving.value = true
  try {
    await ragApi.setSessionResume(id, resumeId)
    if (version !== sessionVersion) return
    sessionResumeId.value = resumeId
    ElMessage.success(resumeId ? '已关联简历' : '已取消简历关联')
  } catch { /* request interceptor reports errors */ }
  finally { if (version === sessionVersion) resumeSaving.value = false }
}

const placeholder = '输入问题，开始对话…'

onMounted(async () => {
  automaticNotes.value = localStorage.getItem(automaticNotesKey()) !== 'false'
  void loadResumes()
  if (route.query.new === '1') { await newSession(false); return }
  const saved = route.query.sessionId || localStorage.getItem(sessionStorageKey())
  if (saved && Number.isSafeInteger(Number(saved)) && Number(saved) > 0) await switchSession(Number(saved))
  else await newSession(false)
})

async function loadSessions() {
  try {
    const all = await ragApi.listSessions()
    sessions.value = all.filter(session => !deletedSessionIds.has(session.id))
  } catch { /* ok */ }
  showingSessions.value = true
}

async function deleteSession(id: number) {
  if (disposed || leaving || deletingSession.value) return
  const storageKey = sessionStorageKey()
  const version = sessionVersion
  deletingSession.value = true
  try {
    await ElMessageBox.confirm('确定删除此会话？删除后无法恢复。', '删除会话', {
      confirmButtonText: '删除', cancelButtonText: '取消', type: 'warning',
    })
    if (disposed || leaving || version !== sessionVersion) return
    const request = ragApi.deleteSession(id)
    pendingDeletion = { id, request }
    await request
    if (localStorage.getItem(storageKey) === String(id)) localStorage.removeItem(storageKey)
    if (disposed) return
    sessions.value = sessions.value.filter(session => session.id !== id)
    deletedSessionIds.add(id)
    if (leaving || version !== sessionVersion || sessionId.value !== id) return
    await replaceDeletedSession(id)
  } catch { /* Cancellation leaves the list intact. Request failures are reported by the interceptor. */ }
  finally {
    pendingDeletion = undefined
    if (!disposed) deletingSession.value = false
  }
}

async function replaceDeletedSession(id: number) {
  const nextSession = sessions.value[0]
  const replacement = nextSession ? switchSession(nextSession.id) : newSession(false)
  // Both replacement paths start a new session change before their first await.
  const version = sessionVersion
  await replacement
  if (disposed || leaving || version !== sessionVersion) return
  if (!nextSession && !sessionId.value && String(route.query.sessionId) === String(id)) {
    await router.replace({ path: '/ask' })
  }
}

async function switchSession(id: number) {
  if (disposed || leaving) return
  const version = beginSessionChange()
  sessionId.value = id; localStorage.setItem(sessionStorageKey(), String(id)); showingSessions.value = false
  try {
    const linkedSessionId = route.query.sessionId
    if (linkedSessionId != null && String(linkedSessionId) !== String(id)) {
      await router.replace({ path: '/ask', query: { sessionId: id } })
      if (disposed || version !== sessionVersion) return
    }
    const [msgs, all] = await Promise.all([ragApi.getMessages(id), ragApi.listSessions()])
    if (disposed || version !== sessionVersion) return
    messages.value = displayMessages(msgs)
    showHot.value = messages.value.length === 0
    const session = all.find(s => s.id === id)
    sessionResumeId.value = session?.resumeId ?? null
    void refreshLearningTree()
    if (route.query.sessionId == null) {
      const { messageId } = route.query
      const belongsToSession = typeof messageId === 'string'
        && messages.value.some(message => String(message.id) === messageId)
      await router.replace({ path: '/ask', query: belongsToSession ? { sessionId: id, messageId } : { sessionId: id } })
      if (disposed || version !== sessionVersion) return
    }
    sessionLoading.value = false
    await focusSourceMessage()
    if (disposed || version !== sessionVersion) return
  } catch {
    if (disposed || version !== sessionVersion) return
    sessionError.value = '无法加载会话，请重试或新建对话。'
    if (route.query.sessionId == null) {
      await router.replace({ path: '/ask', query: { sessionId: id } })
      if (disposed || version !== sessionVersion) return
    }
  } finally {
    if (!disposed && version === sessionVersion) sessionLoading.value = false
  }
}

function beginSessionChange() {
  followChat = true
  lastScrollTop = 0
  stopStreaming()
  stopTreePolling()
  expectedTreeMessageId = undefined
  treePollStarted = 0
  treeState.value = { note: null, status: 'idle', nodeId: null, messageId: null, error: null }
  treeRetrying.value = false
  treeLoadFailed.value = false
  discussionNode.value = null
  ++nodeRequestVersion
  nodeReview.value = null
  nodeReviewLoading.value = false
  nodeReviewError.value = ''
  selectedNode.value = null
  chatRevision = 0
  clearSuggestions()
  useKnowledgeBase.value = false
  sessionLoading.value = true
  sessionError.value = ''
  messages.value = []
  linkedNote.value = null
  historyNote.value = null
  sessionResumeId.value = null
  resumeSaving.value = false
  lastUsage.value = null
  showHot.value = false
  return ++sessionVersion
}

async function newSession(notify = true) {
  if (disposed || leaving) return
  const version = beginSessionChange()
  showingSessions.value = false
  sessionId.value = undefined
  try {
    const id = await ragApi.createSession()
    if (disposed || version !== sessionVersion) return
    sessionId.value = id
    localStorage.setItem(sessionStorageKey(), String(sessionId.value))
    showHot.value = true
    await router.replace({ path: '/ask', query: { sessionId: id } })
    if (disposed || version !== sessionVersion) return
    if (notify) ElMessage.success('新会话已创建')
  } catch {
    if (!disposed && version === sessionVersion) sessionError.value = '无法创建会话，请重试。'
  } finally {
    if (!disposed && version === sessionVersion) sessionLoading.value = false
  }
}

async function send(suggested?: { question: string; node: Pick<KnowledgeNode, 'id' | 'title'> }) {
  const text = suggested ? suggested.question : inputText.value.trim()
  if (!text || loading.value || sessionLoading.value || sessionError.value || !sessionId.value) return
  if (suggested && inputText.value.trim()) return
  const version = sessionVersion
  const id = sessionId.value
  const organizeNotes = automaticNotes.value
  const noteNodeId = suggested?.node.id ?? discussionNode.value?.id
  followChat = true
  returnToChat()
  ++chatRevision
  clearSuggestions()
  discussionNode.value = null
  showHot.value = false
  messages.value.push({ clientId: ++nextMessageId, role: 'user', content: text })
  inputText.value = ''
  loading.value = true
  scrollToBottom()

  let timeoutId: ReturnType<typeof setTimeout> | undefined
  const tcLog = reactive<ToolCallEntry[]>([])
  const assistantMessage = reactive<ChatMessage>({ clientId: ++nextMessageId, role: 'assistant', content: '', toolCalls: tcLog })
  messages.value.push(assistantMessage)
  const controller = new AbortController()
  abortCtrl.value = controller
  try {
    // Frontend-level timeout: 4.5min (slightly less than backend SseEmitter 5min)
    timeoutId = setTimeout(() => controller.abort(), 270_000)
    await connectSSE(
      '/api/agent/chat/stream',
      { message: text, sessionId: id, useKnowledgeBase: features.ragEnabled && useKnowledgeBase.value, organizeNotes,
        ...(noteNodeId ? { noteNodeId } : {}) },
      {
        onToken(content) {
          assistantMessage.content += content
          scrollToBottom()
        },
        onToolCall(tc: ToolCall) {
          tcLog.push({ name: tc.toolName, status: 'running' })
          scrollToBottom()
        },
        onToolResult(toolName: string, result: unknown) {
          const entry = tcLog.find(e => e.name === toolName && e.status === 'running')
          if (entry) { entry.status = 'completed'; entry.result = result }
          scrollToBottom()
        },
        onUsage(promptTokens, completionTokens, totalTokens) {
          if (abortCtrl.value === controller) {
            lastUsage.value = { prompt: promptTokens, completion: completionTokens, total: totalTokens }
          }
        },
        onStatus(status, message, messageId) {
          if (messageId) assistantMessage.id = messageId
          assistantMessage.status = status
          assistantMessage.error = message
        },
        onDone() {
          clearTimeout(timeoutId)
          if (assistantMessage.status !== 'completed') {
            if (!['stopped', 'failed', 'truncated'].includes(assistantMessage.status || '')) {
              assistantMessage.status = 'failed'
              assistantMessage.error = '连接已中断，回答未完成，请重新提问'
            }
            if (!assistantMessage.content) assistantMessage.content = responseStatus(assistantMessage)
            for (const tool of tcLog) {
              if (tool.status === 'running') tool.status = assistantMessage.status === 'stopped' ? 'stopped' : 'failed'
            }
            return
          }
          // If SSE ended with zero content and no tool calls, mark it
          if (assistantMessage.content.length === 0 && !assistantMessage.toolCalls?.length) {
            assistantMessage.content = '（助手未返回内容，请重试）'
          }
          if (organizeNotes && version === sessionVersion) void refreshLearningTree(assistantMessage.id)
        },
        onError(err: Error) {
          clearTimeout(timeoutId)
          assistantMessage.status = assistantMessage.status === 'truncated' ? 'truncated' : 'failed'
          assistantMessage.error = '请求失败: ' + err.message
          if (assistantMessage.content.length === 0) assistantMessage.content = assistantMessage.error
          for (const tool of tcLog) if (tool.status === 'running') tool.status = 'failed'
        },
      },
      controller.signal,
    )
  } catch (e) {
    clearTimeout(timeoutId)
    if (e instanceof Error && e.name === 'AbortError') {
      assistantMessage.status = 'stopped'
      if (!assistantMessage.content) assistantMessage.content = '已停止生成'
      for (const tool of tcLog) if (tool.status === 'running') tool.status = 'stopped'
      return
    }
    const message = e instanceof Error ? e.message : ''
    const err = message.includes('timeout') ? '请求超时' : message.includes('Network') ? '网络异常' : '请求失败：' + message
    if (abortCtrl.value === controller) ElMessage.error(err)
    assistantMessage.status = 'failed'
    assistantMessage.error = err
    assistantMessage.content = assistantMessage.content || '抱歉，' + err
    for (const tool of tcLog) if (tool.status === 'running') tool.status = 'failed'
  } finally {
    clearTimeout(timeoutId)
    if (abortCtrl.value === controller) {
      abortCtrl.value = null
      loading.value = false
      scrollToBottom()
      if (assistantMessage.status === 'completed' && treeState.value.status !== 'pending') void loadSuggestions()
    }
  }
}

function stopStreaming() {
  const message = messages.value[messages.value.length - 1]
  if (loading.value && message?.role === 'assistant') {
    message.status = 'stopped'
    if (!message.content) message.content = '已停止生成'
    for (const tool of message.toolCalls || []) if (tool.status === 'running') tool.status = 'stopped'
  }
  abortCtrl.value?.abort()
  abortCtrl.value = null
  loading.value = false
}

onBeforeRouteLeave(() => {
  leaving = true
  ++sessionVersion
})

async function resumeAfterNavigation(fromName: RouteLocationNormalized['name']) {
  if (!leaving || fromName !== 'AskAI' || router.currentRoute.value.name !== 'AskAI') return
  leaving = false
  resumeSaving.value = false
  treeRetrying.value = false
  const id = sessionId.value
  if (pendingDeletion && pendingDeletion.id === id) {
    // Let the in-flight deletion update the session list before resuming.
    const version = sessionVersion
    await pendingDeletion.request.catch(() => { /* The request interceptor reports errors. */ })
    if (disposed || leaving || version !== sessionVersion) return
  }
  if (id != null && deletedSessionIds.has(id)) {
    await replaceDeletedSession(id)
  } else if (sessionLoading.value) {
    if (id) void switchSession(id)
    else void newSession(false)
  } else {
    void refreshLearningTree()
  }
}

const removeAfterEach = router.afterEach((_to, from, failure) => {
  // A superseded navigation may still be followed by another pending leave.
  if (!isNavigationFailure(failure, NavigationFailureType.cancelled)) void resumeAfterNavigation(from.name)
})
const removeRouteError = router.onError((_error, _to, from) => { void resumeAfterNavigation(from.name) })

onBeforeUnmount(() => {
  disposed = true
  removeAfterEach()
  removeRouteError()
  ++sessionVersion
  ++nodeRequestVersion
  clearSuggestions()
  stopStreaming()
  stopTreePolling()
  if (scrollFrame !== undefined) cancelAnimationFrame(scrollFrame)
})

function scrollToBottom() {
  if (scrollFrame !== undefined || !followChat) return
  scrollFrame = requestAnimationFrame(() => {
    scrollFrame = undefined
    const el = chatArea.value
    if (!el || !followChat) return
    el.scrollTop = el.scrollHeight
    lastScrollTop = el.scrollTop
  })
}

function onChatScroll() {
  const el = chatArea.value
  if (!el) return
  if (el.scrollHeight - el.clientHeight - el.scrollTop <= 80) {
    if (!followChat) {
      followChat = true
      scrollToBottom()
    }
  } else if (el.scrollTop < lastScrollTop) followChat = false
  lastScrollTop = el.scrollTop
}

watch(inputText, () => {
  const input = inputArea.value
  if (!input) return
  const previousHeight = input.getBoundingClientRect().height
  input.style.transition = 'none'
  input.style.height = '0px'
  const height = Math.min(input.scrollHeight, 120)
  input.style.height = `${previousHeight}px`
  input.getBoundingClientRect()
  input.style.transition = ''
  input.style.height = `${height}px`
  scrollToBottom()
}, { flush: 'post' })

function onInputKeydown(event: KeyboardEvent) {
  if (event.key !== 'Enter' || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey || event.isComposing || event.keyCode === 229) return
  event.preventDefault()
  void send()
}

function retryMessage(index: number) {
  const original = messages.value[index - 1]
  if (original?.role !== 'user') return
  inputText.value = original.content
  void send()
}

/** Hide internal roles, preserving every character of user-facing message content. */
function displayMessages(msgs: ChatMessageDTO[]): ChatMessage[] {
  return msgs.filter(m => m.role === 'user' || (m.role === 'assistant' && !m.metadata?.includes('"tool_calls"'))).map(m => {
    let metadata: { response_status?: unknown; error_message?: unknown } | null = null
    if (m.metadata) {
      try { metadata = JSON.parse(m.metadata) } catch { /* Older metadata may be plain text. */ }
    }
    const status = metadata?.response_status
    const error = metadata?.error_message
    return { clientId: ++nextMessageId, id: m.id, role: m.role, content: m.content || '',
      status: typeof status === 'string' ? status : undefined, error: typeof error === 'string' ? error : undefined }
  }).filter(m => m.role === 'user' || m.content || m.status)
}

watch(() => [route.query.sessionId, route.query.new], ([id, startNew]) => {
  if (startNew === '1') { void newSession(false); return }
  const numeric = Number(id)
  if (Number.isSafeInteger(numeric) && numeric > 0 && numeric !== sessionId.value) void switchSession(numeric)
})
watch(() => route.query.messageId, () => { void focusSourceMessage() })
async function focusSourceMessage() {
  const version = sessionVersion
  if (!route.query.messageId) { scrollToBottom(); return }
  returnToChat()
  await nextTick()
  if (disposed || version !== sessionVersion) return
  const id = Number(route.query.messageId)
  const message = Number.isSafeInteger(id) && id > 0 ? document.getElementById(`chat-message-${id}`) : null
  if (message) {
    followChat = false
    message.scrollIntoView({ block: 'center' })
  }
}
</script>

<template>
  <div class="ask-layout">
    <ResumeSidebar v-model="sidebarOpen" :resume-list="resumeList" :session-resume-id="sessionResumeId"
      :disabled="resumeSaving || sessionLoading" @select="setSessionResume" />

    <div class="ask">
      <!-- Top bar -->
      <div class="ask-top" :class="{ 'with-resume-toggle': !sidebarOpen }">
        <span class="ask-title">AI 学习助手</span>
        <div class="sess-group">
          <span class="sess-id">会话 #{{ sessionId || '—' }}</span>
          <span v-if="lastUsage" class="sess-usage" title="本次对话累计消耗 token 数">↑{{ lastUsage.prompt }} ↓{{ lastUsage.completion }} = {{ lastUsage.total }}</span>
          <button class="sess-btn" :disabled="deletingSession" @click="loadSessions">切换</button>
          <button class="sess-btn sess-new" :disabled="deletingSession" @click="newSession()">+ 新对话</button>
          <button class="sess-btn tree-toggle" :aria-expanded="treeOpen" @click="treeOpen = !treeOpen">{{ treeOpen ? '收起目录' : '问题目录' }}</button>
        </div>
      </div>

      <SessionListDialog v-model="showingSessions" :sessions="sessions" :session-id="sessionId"
        :deleting="deletingSession" @select="switchSession" @delete="deleteSession" />

      <div v-if="linkedNote" class="linked-note">
        <span>正在学习：{{ linkedNote.title }}</span>
        <button v-if="hasHistoricalNote" class="sess-btn" :aria-pressed="!!historyNote" @click="openHistoricalNote">历史笔记</button>
      </div>

      <div v-if="sessionLoading" class="hot-zone" role="status">正在加载会话…</div>
      <div v-else-if="sessionError" class="hot-zone" role="alert">
        <p>{{ sessionError }}</p>
        <button class="sess-btn" @click="sessionId ? switchSession(sessionId) : newSession(false)">重试</button>
      </div>
      <SourceReviewPanel v-else-if="historyNote || nodeReview" ref="reviewPanel"
        :history-note="historyNote" :node-review="nodeReview" :node-review-loading="nodeReviewLoading"
        :node-review-error="nodeReviewError" :has-historical-note="hasHistoricalNote"
        @back="returnToChat" @retry="selectTreeNode(selectedNode)" @open-historical-note="openHistoricalNote" />
      <div v-else-if="showHot" class="hot-zone">
        <h2 class="hot-h2">今天想弄懂什么？</h2>
        <p class="hot-p">{{ automaticNotes ? '顺着问题聊下去，聊过的内容会自动整理成目录。' : '提问、追问，把没弄懂的地方讲清楚。' }}</p>
        <div class="hot-q">
          <button v-for="q in (['什么是 CAP 定理','ThreadLocal 内存泄漏','MyBatis 一二级缓存','Spring 循环依赖'])" :key="q"
            class="hq-item" @click="inputText = q; send()">{{ q }}</button>
        </div>
      </div>

      <!-- Chat messages -->
      <div v-else ref="chatArea" class="chat-zone" role="log" aria-live="polite" @scroll.passive="onChatScroll">
        <ChatMessageItem v-for="(msg, i) in messages" :key="msg.clientId" :message="msg"
          :latest="i === messages.length - 1" :loading="loading" @retry="retryMessage(i)" @stop="stopStreaming" />
      </div>

      <!-- Input -->
      <div class="inp-bar">
        <div v-if="discussionNode" class="discussion-context">
          <span>继续讨论 · {{ discussionNode.title }}</span>
          <button aria-label="取消指定知识点" @click="discussionNode = null">×</button>
        </div>
        <div class="inp-options">
          <button type="button" class="retrieval-toggle" role="switch" aria-label="自动整理" :aria-checked="automaticNotes"
            :disabled="loading || sessionLoading || !!sessionError || !sessionId" @click="toggleAutomaticNotes">
            <span class="retrieval-track" aria-hidden="true"><span></span></span>
            <span>自动整理</span>
          </button>
          <button v-if="features.ragEnabled" type="button" class="retrieval-toggle" role="switch" aria-label="知识库检索" :aria-checked="useKnowledgeBase"
            :disabled="loading || sessionLoading || !!sessionError || !sessionId" @click="useKnowledgeBase = !useKnowledgeBase">
            <span class="retrieval-track" aria-hidden="true"><span></span></span>
            <span>知识库检索</span>
          </button>
          <span v-if="treeState.status === 'pending' && !treeOpen" class="tree-inline-status" role="status">正在整理，可继续聊天</span>
          <button v-else-if="treeState.status === 'failed' && !treeOpen" class="tree-inline-error" @click="treeOpen = true">问题目录尚未更新 · 查看</button>
        </div>
        <div class="inp-pill">
          <textarea
            ref="inputArea"
            v-model="inputText"
            :placeholder="placeholder"
            class="inp-text"
            aria-label="对话内容"
            rows="1"
            :disabled="loading || sessionLoading || !!sessionError || !sessionId"
            @keydown="onInputKeydown"
            @transitionend.self="scrollToBottom"
          ></textarea>
          <button class="inp-send" aria-label="发送消息" :disabled="!inputText.trim() || loading || sessionLoading || !!sessionError || !sessionId" @click="send()">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M2 8L14 2L8 14L6 9L2 8Z" fill="currentColor"/></svg>
          </button>
        </div>
      </div>
    </div>
    <LearningTreePanel v-show="treeOpen" :key="sessionId" :note="linkedNote" :status="treeState.status"
      :updated-node-id="treeState.nodeId" :error="treeState.error" :automatic="automaticNotes" :busy="treeRetrying"
      :question-disabled="loading || sessionLoading || !!sessionError"
      :selected-node-id="selectedNode?.id ?? null" :suggestions="suggestions" :suggestions-loading="suggestionsLoading"
      :suggestions-error="suggestionsError" :suggestion-disabled-reason="suggestionDisabledReason"
      @close="treeOpen = false" @retry="retryLearningTree" @continue="continueFromNode"
      @select="selectTreeNode" @suggest="sendSuggestion" @retry-suggestions="loadSuggestions(true)" />
  </div>
</template>

<style scoped>
.linked-note { display: flex; align-items: baseline; flex-wrap: wrap; gap: 10px; padding: 10px 0 16px; color: var(--text-mut); font-size: 13px; overflow-wrap: anywhere; }

.ask-layout { display: flex; height: 100%; min-height: 0; position: relative; }

.ask {
  flex: 1; display: flex; flex-direction: column; min-width: 0; min-height: 0;
  padding: 0 12px 4px;
}

/* ====== Top ====== */
.ask-top { display: flex; justify-content: space-between; flex-wrap: wrap; gap: 12px; align-items: center; padding-bottom: 18px; }
.ask-top.with-resume-toggle { padding-left: 32px; }
.ask-title { font-weight: 700; font-size: 15px; font-family: var(--font-display); }
.sess-group { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.sess-id { font-size: 11px; color: var(--text-dim); font-feature-settings: "tnum"; font-family: var(--font-mono); }
.sess-usage { font-size: 10px; color: var(--text-dim); font-feature-settings: "tnum"; font-family: var(--font-mono); }
:deep(.sess-btn) { border: 1px solid var(--border); background: var(--bg-glass); color: var(--text-mut); padding: 4px 10px; border-radius: 6px; font-size: 11px; cursor: pointer; font-family: var(--font); backdrop-filter: blur(8px); transition: all 0.15s; }
:deep(.sess-btn:hover) { border-color: var(--border-active); color: var(--text); }
.sess-new { border-color: var(--accent); color: var(--accent); }
.sess-new:hover { background: var(--accent-glow); }

/* ====== Hot zone ====== */
.hot-zone {
  flex: 1; text-align: center; margin-top: 0;
  display: flex; flex-direction: column; align-items: center; justify-content: center;
  padding-bottom: 10vh;
}
.hot-h2 { font-family: var(--font-display); font-size: 26px; font-weight: 800; }
.hot-p { color: var(--text-mut); font-size: 13px; margin: 8px 0 32px; }
.hot-q { display: flex; flex-direction: column; gap: 8px; max-width: 440px; margin: 0 auto; }
.hq-item {
  padding: 14px 18px; background: var(--bg-glass); border: 1px solid var(--border);
  border-radius: var(--rad); cursor: pointer; font-size: 14px; transition: all 0.15s;
  backdrop-filter: blur(8px); color: var(--text);
}
.hq-item:hover { border-color: var(--border-active); background: var(--bg-hover); }

/* ====== Chat ====== */
.chat-zone { flex: 1; overflow-y: auto; overflow-anchor: none; padding: 8px 0 20px; display: flex; flex-direction: column; gap: 18px; }
/* ====== Input ====== */
.inp-bar { padding-top: 12px; }
.inp-options { display: flex; flex-wrap: wrap; gap: 8px 18px; align-items: center; margin-bottom: 10px; }
.tree-inline-status { font-size: 11px; color: var(--text-mut); }
.tree-inline-error { border: 0; background: none; padding: 0; font: 12px var(--font); color: var(--red); cursor: pointer; }
.discussion-context { display: flex; align-items: center; gap: 10px; color: var(--accent); font-size: 12px; margin-bottom: 10px; }
.discussion-context span { min-width: 0; overflow-wrap: anywhere; }
.discussion-context button { border: 0; background: none; color: var(--text-mut); font-size: 18px; cursor: pointer; padding: 0 5px; }
.retrieval-toggle { display: inline-flex; align-items: center; gap: 8px; border: 0; background: transparent; color: var(--text-mut); font: 13px var(--font); cursor: pointer; padding: 5px 0; }
.retrieval-toggle[aria-checked=true] { color: var(--accent); }
.retrieval-toggle:disabled { cursor: default; opacity: .55; }
.retrieval-toggle:focus-visible { outline: 2px solid var(--accent); outline-offset: 4px; border-radius: 3px; }
.retrieval-track { width: 30px; height: 18px; padding: 2px; border-radius: 10px; background: var(--text-dim); display: inline-flex; align-items: center; }
.retrieval-track>span { display: block; width: 14px; height: 14px; border-radius: 50%; background: var(--bg-panel); }
.retrieval-toggle[aria-checked=true] .retrieval-track { background: var(--accent); }
.retrieval-toggle[aria-checked=true] .retrieval-track>span { transform: translateX(12px); background: var(--on-accent); }
.inp-pill {
  display: flex; align-items: end; gap: 8px;
  background: var(--bg-glass); border: 1px solid var(--border);
  border-radius: 20px; padding: 6px 6px 6px 18px;
  backdrop-filter: blur(12px);
  transition: border-color 0.25s, box-shadow 0.25s;
}
.inp-pill:focus-within { border-color: var(--border-active); box-shadow: 0 0 0 4px var(--accent-glow); }
.inp-text {
  flex: 1; min-width: 0; background: none; border: none; color: var(--text); font-size: 14px;
  font-family: var(--font); resize: none; outline: none; line-height: 1.5;
  padding: 6px 0; min-height: 33px; max-height: 120px; transition: height 120ms ease-out;
}
@media (prefers-reduced-motion: reduce) { .inp-text { transition: none; } }
.inp-text::placeholder { color: var(--text-dim); }
.inp-send {
  width: 36px; height: 36px; border-radius: 50%; border: none;
  background: var(--accent); color: var(--on-accent); cursor: pointer; display: flex;
  align-items: center; justify-content: center; transition: all 0.2s; flex-shrink: 0;
}
.inp-send:hover:not(:disabled) { background: var(--accent-dim); transform: scale(1.05); }
.inp-send:disabled { opacity: 0.2; cursor: not-allowed; transform: none; }

.inp-text:focus-visible { outline: none; }
.inp-pill:focus-within { border-color: var(--accent); }

@media (max-width: 900px) {
  .ask-layout { flex-direction: column; overflow-y: auto; }
  .ask { flex: 0 0 auto; min-height: min(650px, 78vh); }
  .chat-zone { flex: 0 1 auto; max-height: 50vh; min-height: 150px; }
  .inp-bar { margin-top: auto; }
}
@media (max-width: 768px) {
  .ask { padding: 0 0 8px; }
  .ask-top { padding-bottom: 12px; align-items: flex-start; }
  .sb-open { top: 0; width: 28px; height: 28px; }
  .sess-group { width: 100%; }
  .sess-usage { flex-basis: 100%; order: 1; }
  .sess-id, .sess-usage, :deep(.sess-btn) { font-size: 12px; }
  .hot-zone { min-height: 0; overflow-y: auto; padding-bottom: 12px; justify-content: flex-start; padding-top: 24px; }
  .hot-h2 { font-size: 22px; }
  .hot-p { margin-bottom: 20px; }
  .hot-q { width: 100%; }
  .hq-item { padding: 12px; }
  .chat-zone { min-height: 0; }
  .inp-pill { padding-left: 12px; }
}
</style>

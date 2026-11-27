<script lang="ts">
export interface ToolCallEntry { name: string; status: string; result?: unknown }
export interface ChatMessage {
  clientId: number
  id?: number
  role: string
  content: string
  toolCalls?: ToolCallEntry[]
  status?: string
  error?: string
}

export function responseStatus(message: ChatMessage) {
  if (message.status === 'stopped') return '已停止生成'
  if (message.status === 'truncated') return message.error || '回答达到长度限制，内容未完整生成'
  if (message.status === 'failed') return message.error || '回答未完成，请重新提问'
  return ''
}
</script>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { renderMarkdown } from '@/utils/markdown'

const props = defineProps<{ message: ChatMessage; latest: boolean; loading: boolean }>()
const emit = defineEmits<{ retry: []; stop: [] }>()
const bubble = ref<HTMLDivElement>()
const html = computed(() => renderMarkdown(props.message.content))
const isAssistant = computed(() => props.message.role === 'assistant')
const streaming = computed(() => isAssistant.value && props.latest && props.loading)
const status = computed(() => responseStatus(props.message))

async function copyText(text: string) {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text)
      ElMessage.success('已复制')
      return
    } catch { /* Clipboard permission can be unavailable even on secure origins. */ }
  }

  const focus = document.activeElement
  const input = document.createElement('textarea')
  input.value = text
  input.readOnly = true
  input.className = 'clipboard-buffer'
  document.body.append(input)
  input.focus({ preventScroll: true })
  input.select()
  let copied = false
  try {
    copied = document.execCommand('copy')
  } catch { /* Some browsers disable the legacy clipboard command. */ }
  finally {
    input.remove()
    if (focus instanceof HTMLElement) focus.focus({ preventScroll: true })
  }
  if (copied) ElMessage.success('已复制')
  else ElMessage.error('复制失败，请手动选择文本复制')
}

watch([bubble, html], ([element]) => {
  for (const pre of element?.querySelectorAll('pre') ?? []) {
    if (pre.parentElement?.classList.contains('message-code')) continue
    const code = pre.querySelector('code') ?? pre
    const wrapper = document.createElement('div')
    wrapper.className = 'message-code'
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'copy-code'
    button.setAttribute('aria-label', '复制代码')
    button.addEventListener('click', () => { void copyText(code.textContent ?? '') })
    pre.before(wrapper)
    wrapper.append(pre, button)
  }
}, { flush: 'post' })
</script>

<template>
  <div :id="message.id ? `chat-message-${message.id}` : undefined"
    :class="['msg', message.role, { 'msg-latest': isAssistant && latest && !loading }]">
    <div class="msg-av" :class="{ 'av-ai': isAssistant, pulse: streaming }">{{ message.role === 'user' ? 'U' : 'AI' }}</div>
    <div class="msg-bd">
      <div v-if="message.content" ref="bubble" class="msg-bub" v-html="html"></div>
      <div v-else-if="streaming" class="think-dots" role="status" aria-label="正在生成回答"><span></span><span></span><span></span></div>

      <div v-if="message.toolCalls?.length" class="tcs">
        <div v-for="(tc, index) in message.toolCalls" :key="index" :class="['tcs-i', tc.status]">
          <span class="tcs-dot"></span>
          <span class="tcs-name">{{ tc.name }}</span>
          <span class="tcs-st">{{ tc.status === 'running' ? '执行中...' : tc.status === 'failed' ? '失败' : tc.status === 'stopped' ? '已停止' : '完成' }}</span>
          <span v-if="tc.status === 'completed' && tc.result" class="tcs-ok">✓</span>
        </div>
      </div>
      <div v-if="status && status !== message.content" class="response-status" role="status">{{ status }}</div>
      <div v-if="isAssistant" class="msg-actions">
        <button v-if="message.content && !streaming" type="button" class="sess-btn message-action" @click="copyText(message.content)">复制</button>
        <button v-if="message.status && message.status !== 'completed' && !loading" type="button"
          class="sess-btn message-action" @click="emit('retry')">重新提问</button>
        <button v-if="streaming" type="button" class="stop-btn" @click="emit('stop')">停止生成</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.msg { display: flex; gap: 12px; animation: msgIn 0.3s ease-out; }
.msg.user { flex-direction: row-reverse; }
@keyframes msgIn { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: translateY(0); } }
.msg-av {
  width: 28px; height: 28px; border-radius: 8px; background: var(--bg-glass);
  border: 1px solid var(--border); display: flex; align-items: center; justify-content: center;
  font-size: 10px; font-weight: 700; color: var(--text-mut); flex-shrink: 0;
  backdrop-filter: blur(8px);
}
.av-ai { border-color: rgba(56,189,248,0.15); box-shadow: 0 0 8px rgba(56,189,248,0.08); }
.msg-bd { min-width: 0; max-width: calc(100% - 40px); }
.msg-bub { padding: 12px 16px; border-radius: 14px; font-size: 14px; line-height: 1.7; word-break: break-word; }
.msg.user .msg-bub { background: var(--accent); color: var(--on-accent); border-bottom-right-radius: 6px; }
.msg:not(.user) .msg-bub {
  background: var(--bg-glass); border: 1px solid var(--border);
  border-bottom-left-radius: 6px; backdrop-filter: blur(8px);
}
.msg-bub :deep(p) { margin: 0 0 6px; }
.msg-bub :deep(pre) { background: var(--bg-code); color: var(--text); padding: 10px 14px; border-radius: 8px; overflow-x: auto; font-size: 12px; margin: 8px 0; }
.msg-bub :deep(code) { font-family: var(--font-mono); font-size: 12px; }
.msg-latest .av-ai { animation: glowPulse 2s ease-in-out infinite; }
@keyframes glowPulse { 0%,100% { box-shadow: 0 0 6px rgba(56,189,248,0.08); } 50% { box-shadow: 0 0 14px rgba(56,189,248,0.18); } }

/* ====== Thinking ====== */
.think-dots { display: flex; gap: 5px; padding: 12px 16px; background: var(--bg-glass); border: 1px solid var(--border); border-radius: 14px; backdrop-filter: blur(8px); }
.think-dots span { width: 5px; height: 5px; border-radius: 50%; background: var(--accent); animation: td 1.2s infinite ease-in-out; opacity: 0.4; }
.think-dots span:nth-child(2) { animation-delay: 0.2s; }
.think-dots span:nth-child(3) { animation-delay: 0.4s; }
@keyframes td { 0%,80%,100% { opacity: 0.2; transform: scale(0.7); } 40% { opacity: 1; transform: scale(1.2); } }
.stop-btn { margin-top: 6px; font-size: 11px; border: 1px solid var(--border); background: var(--bg-glass); color: var(--text-mut); padding: 4px 10px; border-radius: 6px; cursor: pointer; font-family: var(--font); transition: all 0.15s; }
.stop-btn:hover { border-color: var(--red); color: var(--red); }

/* ====== Tool calls ====== */
.tcs { margin-top: 8px; display: flex; flex-direction: column; gap: 3px; }
.tcs-i { display: flex; align-items: center; gap: 6px; padding: 4px 10px; background: var(--bg-glass); border: 1px solid var(--border); border-radius: 6px; font-size: 11px; backdrop-filter: blur(4px); }
.tcs-dot { width: 6px; height: 6px; border-radius: 50%; flex-shrink: 0; }
.tcs-i.running .tcs-dot { background: var(--amber); animation: pulse 1s infinite; }
.tcs-i.completed .tcs-dot { background: var(--green); }
.tcs-name { font-weight: 600; color: var(--text); }
.tcs-st { color: var(--text-dim); }
.tcs-ok { color: var(--green); font-size: 12px; margin-left: auto; }
@keyframes pulse { 0%,100% { opacity: 1; } 50% { opacity: 0.3; } }

.msg:target { outline: 1px solid var(--accent); }
.response-status { margin-top: 8px; color: var(--text-mut); font-size: 13px; }

.message-action { border: 1px solid var(--border); background: var(--bg-glass); color: var(--text-mut); padding: 4px 10px; border-radius: 6px; font-size: 11px; cursor: pointer; font-family: var(--font); backdrop-filter: blur(8px); transition: all 0.15s; }
.message-action:hover { border-color: var(--border-active); color: var(--text); }

.msg-actions { display: flex; gap: 6px; }
.message-action { margin-top: 6px; }
:global(.clipboard-buffer) { position: fixed; top: 0; left: 0; opacity: 0; pointer-events: none; }
.msg-bub :deep(.message-code) { position: relative; }
.msg-bub :deep(.message-code > pre) { padding-top: 33px; }
.msg-bub :deep(.copy-code) {
  position: absolute; top: 5px; right: 5px; padding: 2px 7px;
  border: 1px solid var(--border-active); border-radius: 5px; cursor: pointer;
  color: var(--text); background: var(--bg-panel); font: 11px/1.5 var(--font);
}
.msg-bub :deep(.copy-code)::before { content: '复制代码'; }
.msg-bub :deep(.copy-code:hover) { color: var(--accent); }

@media (max-width: 768px) {
  .msg { gap: 8px; }
  .msg-bd { max-width: calc(100% - 36px); }
  .msg-bub { padding: 10px 12px; }
}
</style>

import type { ToolCall } from '@/types'
import { handleSessionExpiry } from '@/utils/session-expiry'

export interface SSECallbacks {
  onToken?: (content: string, traceId?: string) => void
  onToolCall?: (toolCall: ToolCall) => void
  onToolResult?: (toolName: string, result: unknown) => void
  onUsage?: (promptTokens: number, completionTokens: number, totalTokens: number) => void
  onDone?: () => void
  onError?: (error: Error) => void
  onStatus?: (status: string, message?: string, messageId?: number) => void
}

export async function connectSSE(
  url: string,
  body: Record<string, unknown>,
  callbacks: SSECallbacks,
  signal?: AbortSignal,
): Promise<void> {
  const baseURL = import.meta.env.VITE_API_BASE_URL?.replace(/\/$/, '') || ''
  const endpoint = /^https?:\/\//i.test(url) ? url : baseURL + '/' + url.replace(/^\//, '')
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
    credentials: 'include',
  })

  if (!response.ok) {
    if (response.status === 401) {
      handleSessionExpiry()
      throw new Error('登录已过期，请重新登录后重试。')
    }
    throw new Error(`SSE connection failed: ${response.status}`)
  }

  const reader = response.body!.getReader()
  const decoder = new TextDecoder()
  let buffer = ''

  while (true) {
    const { done, value } = await reader.read()
    buffer += done ? decoder.decode() : decoder.decode(value, { stream: true })
    const events = buffer.split(/\r?\n\r?\n/)
    buffer = events.pop() || ''
    if (done && buffer) events.push(buffer)

    for (const rawEvent of events) {
      let eventType = ''
      const dataLines: string[] = []
      for (const line of rawEvent.split(/\r?\n/)) {
        if (line.startsWith('event:')) {
          eventType = line.slice(6).trim()
        } else if (line.startsWith('data:')) {
          dataLines.push(line.slice(5).replace(/^ /, ''))
        }
      }
      const raw = dataLines.join('\n')
      let data: unknown
      try { data = JSON.parse(raw) } catch {
        if (eventType !== 'error') continue
        data = { message: raw.trim() }
      }
      dispatchEvent(eventType, data, callbacks)
      if (eventType === 'error') {
        if (!done) await reader.cancel()
        return
      }
    }
    if (done) break
  }

  callbacks.onDone?.()
}

function dispatchEvent(eventType: string, data: any, cb: SSECallbacks) {
  switch (eventType) {
    case 'token':
      cb.onToken?.(data.content, data.traceId)
      break
    case 'tool_call':
      cb.onToolCall?.(data.toolCall)
      break
    case 'tool_result':
      cb.onToolResult?.(data.toolName, data.result)
      break
    case 'usage':
      cb.onUsage?.(data.promptTokens, data.completionTokens, data.totalTokens)
      break
    case 'error': {
      const message = data?.message || 'SSE stream failed'
      cb.onStatus?.(data?.status || 'failed', message)
      cb.onError?.(new Error(message))
      break
    }
    case 'status':
      cb.onStatus?.(data.status, data.message, Number.isSafeInteger(data.messageId) && data.messageId > 0 ? data.messageId : undefined)
      break
  }
}

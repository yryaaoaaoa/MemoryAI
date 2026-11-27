import { expect, test, type Page, type Route } from '@playwright/test'
import type { App } from 'vue'
import type { Router } from 'vue-router'

const timestamp = '2026-11-27T10:00:00'
const sessionsFixture = [
  { id: 10, title: '当前学习', updatedAt: timestamp },
  { id: 11, title: '历史学习', updatedAt: timestamp },
]

function ok(route: Route, data: unknown) {
  return route.fulfill({ json: { code: 200, data } })
}

async function mockApi(page: Page, fixture: (route: Route, path: string) => Promise<void> | undefined) {
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname
    if (!path.startsWith('/api/')) return route.continue()
    const response = fixture(route, path)
    if (response) return response
    if (path === '/api/auth/me') return ok(route, { id: 1, username: 'stage-two', role: 'user' })
    if (path === '/api/features') return ok(route, { ragEnabled: true })
    if (path === '/api/sessions') return ok(route, sessionsFixture)
    if (path.endsWith('/learning-tree')) return ok(route, { note: null, status: 'idle', nodeId: null, messageId: null, error: null })
    return ok(route, [])
  })
}

test('auth placeholder paints before auth resolves and pagination, table and loading retain their styles', async ({ page }) => {
  let authRequest: Route | undefined
  let listRequest: Route | undefined
  const sizes: Array<string | null> = []
  const kb = { id: 8, name: '测试知识库', description: '包含测试文档', documentCount: 1, chunkCount: 1 }
  await mockApi(page, (route, path) => {
    if (path === '/api/auth/me') {
      authRequest = route
      return Promise.resolve()
    }
    if (path === '/api/knowledge-bases') {
      sizes.push(new URL(route.request().url()).searchParams.get('size'))
      if (sizes.length === 1) {
        listRequest = route
        return Promise.resolve()
      }
      return ok(route, { records: [kb], total: 30 })
    }
  })

  await page.goto('/admin/knowledge-bases', { waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('status')).toHaveText('正在加载…')
  await expect(page.getByRole('textbox', { name: '用户名' })).toHaveCount(0)
  expect(authRequest).toBeDefined()
  await ok(authRequest!, { id: 1, username: 'stage-two', role: 'user' })

  const table = page.locator('.el-table')
  await expect(table.locator('.el-loading-mask')).toBeVisible()
  await expect(table.locator('.el-loading-mask')).toHaveCSS('position', 'absolute')
  await expect(table.locator('.el-loading-spinner svg')).toBeVisible()
  await ok(listRequest!, { records: [kb], total: 30 })
  await expect(table.getByText(kb.name)).toBeVisible()
  await expect(table.locator('table').first()).toHaveCSS('border-collapse', 'separate')
  const pagination = page.locator('.el-pagination')
  await expect(pagination).toHaveCSS('display', 'flex')
  await expect(pagination.getByRole('combobox')).toBeVisible()
  await pagination.locator('.el-select').click()
  const option = page.getByRole('option', { name: /50/ })
  await expect(option).toHaveCSS('cursor', 'pointer')
  await option.click()
  await expect.poll(() => sizes.at(-1)).toBe('50')
  await page.getByRole('button', { name: '新建知识库' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await expect(dialog.locator('.el-dialog')).toHaveCSS('border-radius', '14px')
  await expect(dialog.locator('.el-input')).toBeVisible()
})

type StreamEvent = { event: string; data: object; close?: boolean }
type ChatFixture = Window & { copied: string; mathParses: number; emitStreamEvent: (event: StreamEvent) => void }

test('streaming preserves rendered history, supports copying and follows the reader’s scroll position', async ({ page }) => {
  const markdown = '历史公式 $x^2$\n\n```java\npublic class Example {}\n```'
  await mockApi(page, (route, path) => path === '/api/sessions/10/messages' ? ok(route, [
    { id: 1, role: 'user', content: Array.from({ length: 45 }, (_, i) => `往期提问 ${i}`).join('\n\n') },
    { id: 2, role: 'assistant', content: markdown },
  ]) : undefined)

  await page.addInitScript(() => {
    const fixture = window as unknown as ChatFixture
    fixture.mathParses = 0
    const getRandomValues = crypto.getRandomValues.bind(crypto)
    crypto.getRandomValues = bytes => {
      fixture.mathParses++
      return getRandomValues(bytes)
    }
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined })
    document.execCommand = command => {
      const input = document.activeElement
      if (command !== 'copy' || !(input instanceof HTMLTextAreaElement)) return false
      fixture.copied = input.value.slice(input.selectionStart, input.selectionEnd)
      return true
    }
    const fetch = window.fetch.bind(window)
    window.fetch = (input, init) => {
      if (typeof input !== 'string' || !input.endsWith('/api/agent/chat/stream')) return fetch(input, init)
      return Promise.resolve(new Response(new ReadableStream<Uint8Array>({
        start(controller) {
          fixture.emitStreamEvent = ({ event, data, close }) => {
            controller.enqueue(new TextEncoder().encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`))
            if (close) controller.close()
          }
        },
      })))
    }
  })

  await page.goto('/ask?sessionId=10')
  const history = page.locator('#chat-message-2')
  await expect(history.locator('.katex')).toBeVisible()
  await expect(history.locator('pre code')).toHaveText('public class Example {}')
  const parseCount = () => page.evaluate(() => (window as unknown as ChatFixture).mathParses)
  const initialParses = await parseCount()
  expect(initialParses).toBeGreaterThan(0)
  const copied = () => page.evaluate(() => (window as unknown as ChatFixture).copied)
  await history.getByRole('button', { name: '复制代码', exact: true }).click()
  expect(await copied()).toBe('public class Example {}\n')
  await history.getByRole('button', { name: '复制', exact: true }).click()
  expect(await copied()).toBe(markdown)
  await expect(history.locator('.msg-bub')).not.toContainText('复制')

  const input = page.getByRole('textbox', { name: '对话内容' })
  const singleLineHeight = await input.evaluate(el => el.clientHeight)
  await input.fill('长问题\n'.repeat(12))
  await expect.poll(() => input.evaluate(el => el.clientHeight)).toBe(120)
  await input.fill('')
  await expect.poll(() => input.evaluate(el => el.clientHeight)).toBe(singleLineHeight)
  await input.fill('继续问一下\n请给例子')
  await page.getByRole('button', { name: '发送消息' }).click()
  await expect.poll(() => input.evaluate(el => el.clientHeight)).toBe(singleLineHeight)

  const chat = page.getByRole('log')
  const bottomGap = () => chat.evaluate(el => el.scrollHeight - el.clientHeight - el.scrollTop)
  const sendEvent = (event: StreamEvent) => page.evaluate(value => (window as unknown as ChatFixture).emitStreamEvent(value), event)
  await expect(page.getByRole('button', { name: '停止生成' })).toBeVisible()
  await expect.poll(bottomGap).toBeLessThanOrEqual(1)
  await chat.evaluate(el => { el.scrollTop = 0 })
  await expect.poll(bottomGap).toBeGreaterThan(80)
  await sendEvent({ event: 'token', data: { content: '第一段回复' } })
  const newest = page.locator('.msg.assistant').last()
  await expect(newest.locator('.msg-bub')).toHaveText('第一段回复')
  await sendEvent({ event: 'token', data: { content: '\n\n第二段回复' } })
  await expect(newest.locator('.msg-bub')).toContainText('第二段回复')
  await expect.poll(() => chat.evaluate(el => el.scrollTop)).toBe(0)

  await chat.evaluate(el => { el.scrollTop = el.scrollHeight })
  await expect.poll(bottomGap).toBeLessThanOrEqual(1)
  await sendEvent({ event: 'token', data: { content: '\n\n最后一段' } })
  await sendEvent({ event: 'status', data: { status: 'completed', messageId: 88 }, close: true })
  await expect(page.locator('#chat-message-88.msg-latest')).toContainText('最后一段')
  await expect.poll(bottomGap).toBeLessThanOrEqual(1)
  expect(await parseCount()).toBe(initialParses)
})

test('session list highlights the active chat, confirms deletion, then switches or creates a chat', async ({ page }) => {
  let sessions = [...sessionsFixture]
  const deleted: number[] = []
  await mockApi(page, (route, path) => {
    if (path === '/api/sessions') return ok(route, sessions)
    if (route.request().method() === 'DELETE') {
      const id = Number(path.split('/').at(-1))
      deleted.push(id)
      sessions = sessions.filter(session => session.id !== id)
      return ok(route, null)
    }
    if (path === '/api/chat/session') return ok(route, 12)
    if (path.endsWith('/messages')) return ok(route, [])
  })

  await page.goto('/ask?sessionId=10')
  const switchButton = page.getByRole('button', { name: '切换', exact: true })
  const list = page.getByRole('dialog', { name: '会话列表' })
  const confirm = page.locator('.el-message-box')
  const deleteCurrent = list.locator('.sess-entry.is-current').getByRole('button', { name: '删除会话' })
  await switchButton.click()
  await expect(list.locator('.sess-entry.is-current .sess-row')).toHaveText(/当前学习/)
  await expect(list.locator('.sess-row[aria-current="true"]')).toHaveCount(1)

  await expect(deleteCurrent).toHaveAccessibleDescription('当前学习')
  await deleteCurrent.click()
  await confirm.getByRole('button', { name: '取消', exact: true }).click()
  await expect(list.locator('.sess-row[aria-current="true"]')).toHaveText(/当前学习/)
  expect(deleted).toEqual([])
  await deleteCurrent.click()
  await confirm.getByRole('button', { name: '删除', exact: true }).click()
  await expect(page).toHaveURL(/sessionId=11$/)

  await switchButton.click()
  await expect(list.locator('.sess-row[aria-current="true"]')).toHaveText(/历史学习/)
  await expect(list.locator('.sess-row')).toHaveCount(1)
  await expect(deleteCurrent).toHaveAccessibleDescription('历史学习')
  await deleteCurrent.click()
  await confirm.getByRole('button', { name: '删除', exact: true }).click()
  await expect(page).toHaveURL(/sessionId=12$/)
  await expect(page.getByRole('textbox', { name: '对话内容' })).toBeEnabled()
  expect(deleted).toEqual([10, 11])
})

async function observeActiveSessionDeletion(page: Page) {
  await page.addInitScript(() => {
    const send = XMLHttpRequest.prototype.send
    XMLHttpRequest.prototype.send = function (body) {
      this.addEventListener('loadend', () => {
        if (this.responseURL.endsWith('/api/sessions/10') && this.status === 200) {
          // Wait for the browser to resume the pending deletion before asserting the URL.
          window.setTimeout(() => { document.documentElement.dataset.sessionDeleteFinished = 'true' }, 0)
        }
      }, { once: true })
      send.call(this, body)
    }
  })
}

async function confirmActiveSessionDeletion(page: Page) {
  await expect(page.getByRole('textbox', { name: '对话内容' })).toBeEnabled()
  await page.getByRole('button', { name: '切换', exact: true }).click()
  const list = page.getByRole('dialog', { name: '会话列表' })
  await list.locator('.sess-entry.is-current').getByRole('button', { name: '删除会话' }).click()
  await page.locator('.el-message-box').getByRole('button', { name: '删除', exact: true }).click()
  await list.locator('.el-dialog__headerbtn').click()
  await expect(list).toBeHidden()
}

function isQuizPageModule(url: URL) {
  return !url.search && /\/(?:src\/views\/quiz\/QuizPage\.vue|assets\/QuizPage-[^/]+\.js)$/.test(url.pathname)
}

test('deleting the active chat after leaving clears the saved chat before returning', async ({ page }) => {
  let deleteRequest: Route | undefined
  const chatRequests: string[] = []
  let sessions = sessionsFixture
  await mockApi(page, (route, path) => {
    if (path === '/api/sessions/10' && route.request().method() === 'DELETE') {
      deleteRequest = route
      return Promise.resolve()
    }
    if (path === '/api/sessions') return ok(route, sessions)
    if (path.endsWith('/messages') || path === '/api/chat/session') chatRequests.push(path)
    if (path === '/api/chat/session') return ok(route, 12)
    if (path === '/api/knowledge-bases') return ok(route, { records: [], total: 0 })
  })
  await observeActiveSessionDeletion(page)

  await page.goto('/ask?sessionId=10')
  await confirmActiveSessionDeletion(page)
  await expect.poll(() => Boolean(deleteRequest)).toBe(true)
  expect(await page.evaluate(() => localStorage.getItem('rag_session_id:1'))).toBe('10')
  await page.getByRole('link', { name: '刷题', exact: true }).click()
  await expect(page).toHaveURL(/\/quiz$/)
  await expect(page.getByRole('textbox', { name: /出题方向/ })).toBeVisible()

  sessions = sessions.filter(session => session.id !== 10)
  await ok(deleteRequest!, null)
  await expect(page.locator('html')).toHaveAttribute('data-session-delete-finished', 'true')
  await expect(page).toHaveURL(/\/quiz$/)
  expect(await page.evaluate(() => localStorage.getItem('rag_session_id:1'))).toBeNull()
  expect(chatRequests).toEqual(['/api/sessions/10/messages'])

  await page.getByRole('link', { name: 'AI 问答', exact: true }).click()
  await expect(page).toHaveURL(/\/ask\?sessionId=12$/)
  await expect(page.getByRole('textbox', { name: '对话内容' })).toBeEnabled()
  expect(chatRequests).toEqual(['/api/sessions/10/messages', '/api/chat/session'])
})

test('finishing deletion during the quiz lazy load preserves the pending navigation', async ({ page }) => {
  let deleteRequest: Route | undefined
  let quizModuleRequest: Route | undefined
  const replacementRequests: string[] = []
  await mockApi(page, (route, path) => {
    if (path === '/api/sessions/10' && route.request().method() === 'DELETE') {
      deleteRequest = route
      return Promise.resolve()
    }
    if (path === '/api/sessions/11/messages' || path === '/api/chat/session') replacementRequests.push(path)
    if (path === '/api/knowledge-bases') return ok(route, { records: [], total: 0 })
  })
  await page.route(isQuizPageModule, async route => {
    if (!quizModuleRequest) {
      quizModuleRequest = route
      return
    }
    await route.continue()
  })
  await observeActiveSessionDeletion(page)

  await page.goto('/ask?sessionId=10')
  await confirmActiveSessionDeletion(page)
  await expect.poll(() => Boolean(deleteRequest)).toBe(true)
  await page.getByRole('link', { name: '刷题', exact: true }).click()
  await expect.poll(() => Boolean(quizModuleRequest)).toBe(true)
  await expect(page.locator('.ask-layout')).toBeVisible()
  await expect(page).toHaveURL(/\/ask\?sessionId=10$/)

  await ok(deleteRequest!, null)
  await expect(page.locator('html')).toHaveAttribute('data-session-delete-finished', 'true')
  await quizModuleRequest!.continue()
  await expect(page).toHaveURL(/\/quiz$/)
  await expect(page.getByRole('textbox', { name: /出题方向/ })).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('rag_session_id:1'))).toBeNull()
  expect(replacementRequests).toEqual([])
})

test('a failed navigation from /ask/ recovers when the active chat deletion finishes', async ({ page }) => {
  let deleteRequest: Route | undefined
  let sessions = sessionsFixture
  let deletedChatTreeRequests = 0
  let createRequests = 0
  await mockApi(page, (route, path) => {
    if (path === '/api/sessions/10' && route.request().method() === 'DELETE') {
      deleteRequest = route
      return Promise.resolve()
    }
    if (path === '/api/sessions') return ok(route, sessions)
    if (path === '/api/sessions/10/learning-tree') deletedChatTreeRequests++
    if (path === '/api/chat/session' && route.request().method() === 'POST') {
      createRequests++
      return ok(route, 12)
    }
  })
  let quizModuleAborted = false
  await page.route(isQuizPageModule, async route => {
    quizModuleAborted = true
    await route.abort()
  })

  await page.goto('/ask/?sessionId=10')
  await confirmActiveSessionDeletion(page)
  await expect.poll(() => Boolean(deleteRequest)).toBe(true)
  await expect.poll(() => deletedChatTreeRequests).toBe(1)

  // Await the router's rejection so DELETE completes after its error handlers run.
  const navigationFailed = await page.evaluate(async () => {
    const app = document.querySelector<HTMLElement & { __vue_app__?: App }>('#app')?.__vue_app__
    if (!app) throw new Error('Vue app is not mounted')
    const router = app.config.globalProperties.$router as Router
    return router.push('/quiz').then(() => false, () => true)
  })
  expect(quizModuleAborted).toBe(true)
  expect(navigationFailed).toBe(true)
  await expect(page).toHaveURL(/\/ask\/\?sessionId=10$/)

  sessions = sessions.filter(session => session.id !== 10)
  await ok(deleteRequest!, null)
  await expect(page).toHaveURL(/\/ask\?sessionId=11$/)
  await expect(page.getByRole('textbox', { name: '对话内容' })).toBeEnabled()
  expect(deletedChatTreeRequests).toBe(1)
  expect(createRequests).toBe(0)

  await page.getByRole('button', { name: '+ 新对话', exact: true }).click()
  await expect(page).toHaveURL(/\/ask\?sessionId=12$/)
  expect(createRequests).toBe(1)
})

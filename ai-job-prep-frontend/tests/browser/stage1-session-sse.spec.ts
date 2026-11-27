import { test, expect, type Page, type Route } from '@playwright/test'

async function ok(route: Route, data: unknown) {
  await route.fulfill({ json: { code: 200, data } })
}

async function mockApi(
  page: Page,
  handler: (route: Route, path: string) => Promise<boolean>,
) {
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname
    if (!path.startsWith('/api/')) return route.continue()
    if (await handler(route, path)) return
    if (path === '/api/auth/me') return ok(route, { id: 1, username: 'member', role: 'user' })
    if (path === '/api/features') return ok(route, { ragEnabled: true })
    if (path === '/api/chat/session') return ok(route, 10)
    if (path === '/api/knowledge-bases') return ok(route, { records: [], total: 0 })
    return ok(route, [])
  })
  await page.route('https://api.fontshare.com/**', route => route.abort())
}

test('admin-only routes redirect members while RAG knowledge management remains accessible', async ({ page }) => {
  const adminRequests: string[] = []
  await mockApi(page, async (_route, path) => {
    if (path.startsWith('/api/admin/es') || path.startsWith('/api/settings')) adminRequests.push(path)
    return false
  })

  for (const path of ['/admin/es', '/admin/es/knowledge_chunk', '/admin/settings', '/missing/page']) {
    await page.goto(path)
    await expect(page).toHaveURL(/\/ask(?:\?|$)/)
    await expect(page).toHaveTitle('AI 问答 · MemorAI')
  }
  await page.getByRole('link', { name: '知识库管理', exact: true }).click()
  await expect(page).toHaveURL(/\/admin\/knowledge-bases$/)
  await expect(page).toHaveTitle('知识库管理 · MemorAI')
  await expect(page.getByRole('heading', { name: '知识库管理', exact: true })).toBeVisible()
  expect(adminRequests).toEqual([])
})

test('a guest opening an unknown route reaches login and gets the default title', async ({ page }) => {
  await mockApi(page, async (route, path) => {
    if (path !== '/api/auth/me') return false
    await route.fulfill({ status: 401, json: { code: 401, message: '未登录' } })
    return true
  })
  await page.goto('/missing/page')
  await expect(page).toHaveURL(/\/login$/)
  await expect(page).toHaveTitle('MemorAI')
})

for (const loginReturnsUser of [true, false]) {
  test(`register uses the login response when available (user returned: ${loginReturnsUser})`, async ({ page }) => {
    const user = { id: 2, username: 'registered-member', role: 'user' }
    let loggedIn = false
    let meRequests = 0
    await mockApi(page, async (route, path) => {
      if (path === '/api/auth/me') {
        meRequests++
        if (loggedIn) await ok(route, user)
        else await route.fulfill({ status: 401, json: { code: 401, message: '未登录' } })
      } else if (path === '/api/auth/register') {
        await ok(route, user)
      } else if (path === '/api/auth/login') {
        loggedIn = true
        await ok(route, loginReturnsUser ? user : null)
      } else return false
      return true
    })

    await page.goto('/login')
    await page.getByRole('button', { name: '立即注册' }).click()
    await page.getByLabel('用户名').fill(user.username)
    await page.getByLabel('密码').fill('fixture-password')
    await page.getByRole('button', { name: '创建账号', exact: true }).click()
    await expect(page).toHaveURL(/\/ask(?:\?|$)/)
    await expect(page.getByText(user.username, { exact: true })).toBeVisible()
    expect(meRequests).toBe(loginReturnsUser ? 1 : 2)
  })
}

test('logging out clears the interview and reloads the feature flags for the next account', async ({ page }) => {
  let featureRequests = 0
  await mockApi(page, async (route, path) => {
    if (path === '/api/features') await ok(route, { ragEnabled: ++featureRequests === 1 })
    else if (path === '/api/auth/login') await ok(route, { id: 2, username: 'second-member', role: 'user' })
    else if (path === '/api/interview/sessions/old-interview') {
      await ok(route, { sessionId: 'old-interview', status: 'IN_PROGRESS', questions: [], currentQuestionIndex: 0 })
    } else if (path === '/api/interview/sessions/old-interview/report') await ok(route, { sessionId: 'old-interview' })
    else return false
    return true
  })

  await page.goto('/ask')
  await expect(page.getByRole('link', { name: '知识库管理' })).toBeVisible()
  const interviewStorePath = '/src/stores/interview.store.ts'
  const previousState = await page.evaluate(async path => {
    const { useInterviewStore } = await import(path)
    const store = useInterviewStore()
    await store.load('old-interview')
    await store.loadReport('old-interview')
    return [store.session?.sessionId, store.report?.sessionId]
  }, interviewStorePath)
  expect(previousState).toEqual(['old-interview', 'old-interview'])

  await page.getByRole('button', { name: '退出', exact: true }).click()
  await expect(page).toHaveURL(/\/login$/)
  const cleared = await page.evaluate(async path => {
    const { useInterviewStore } = await import(path)
    const store = useInterviewStore()
    return [store.session, store.report, store.loading]
  }, interviewStorePath)
  expect(cleared).toEqual([null, null, false])

  await page.getByLabel('用户名').fill('second-member')
  await page.getByLabel('密码').fill('fixture-password')
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await expect(page.getByText('second-member', { exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: '知识库管理' })).toHaveCount(0)
  expect(featureRequests).toBe(2)
})

test('SSE joins CRLF data lines across byte chunks and dispatches the final status at EOF', async ({ page }) => {
  await mockApi(page, async () => false)
  await page.goto('/ask')
  const events = await page.evaluate(async path => {
    const { connectSSE } = await import(path)
    const fetch = window.fetch
    const bytes = new TextEncoder().encode(
      'event: token\r\ndata: {"content":\r\ndata: "跨块中文"}\r\n\r\n'
      + 'event: status\ndata: {"status":"completed","messageId":24}',
    )
    window.fetch = async () => new Response(new ReadableStream({
      start(controller) {
        for (const byte of bytes) controller.enqueue(Uint8Array.of(byte))
        controller.close()
      },
    }))
    const calls: unknown[] = []
    try {
      await connectSSE('/unused', {}, {
        onToken: (content: string) => calls.push(content),
        onStatus: (status: string, _message: string, id: number) => calls.push([status, id]),
        onDone: () => calls.push('done'),
      })
    } finally {
      window.fetch = fetch
    }
    return calls
  }, '/src/api/sse.ts')
  expect(events).toEqual(['跨块中文', ['completed', 24], 'done'])
})

test('an unterminated SSE error invokes onError without onDone', async ({ page }) => {
  await mockApi(page, async (route, path) => {
    if (path !== '/api/stream-fixture') return false
    await route.fulfill({ contentType: 'text/event-stream',
      body: 'event: token\r\ndata: {"content":"部分回答"}\r\n\r\nevent: error\r\ndata: {"message":"生成中断"}' })
    return true
  })
  await page.goto('/ask')
  const events = await page.evaluate(async path => {
    const { connectSSE } = await import(path)
    const calls: string[] = []
    await connectSSE('/api/stream-fixture', {}, {
      onToken: (content: string) => calls.push(content),
      onStatus: (status: string) => calls.push(status),
      onError: (error: Error) => calls.push(error.message),
      onDone: () => calls.push('done'),
    })
    return calls
  }, '/src/api/sse.ts')
  expect(events).toEqual(['部分回答', 'failed', '生成中断'])
})

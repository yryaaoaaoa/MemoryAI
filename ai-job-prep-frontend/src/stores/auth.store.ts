import { ref, computed } from 'vue'
import { defineStore } from 'pinia'
import { isAxiosError } from 'axios'
import { authApi } from '@/api/auth.api'
import type { UserVO } from '@/api/auth.api'
import router from '@/router'
import { useFeaturesStore } from './features.store'
import { useInterviewStore } from './interview.store'
import { useKnowledgeBaseStore } from './knowledge-base.store'

type BeforeLogoutGuard = () => boolean | Promise<boolean>

export const useAuthStore = defineStore('auth', () => {
  const user = ref<UserVO | null>(null)
  const checked = ref(false)
  const beforeLogout = new Set<BeforeLogoutGuard>()

  const userId = computed(() => user.value?.id ?? null)
  const isLoggedIn = computed(() => user.value !== null)

  async function checkAuth() {
    try {
      user.value = await authApi.me()
    } catch {
      user.value = null
    } finally {
      checked.value = true
    }
  }

  function resetSessionStores() {
    useKnowledgeBaseStore().reset()
    useInterviewStore().clear()
    useFeaturesStore().reset()
  }

  async function login(username: string, password: string) {
    const loggedIn = await authApi.login(username, password)
    resetSessionStores()
    user.value = loggedIn
    router.push('/ask')
  }

  async function register(username: string, password: string) {
    await authApi.register(username, password)
    const loggedIn = (await authApi.login(username, password)) ?? (await authApi.me())
    resetSessionStores()
    user.value = loggedIn
    router.push('/ask')
  }

  function clearSession() {
    resetSessionStores()
    user.value = null
    checked.value = true
  }

  function registerBeforeLogout(guard: BeforeLogoutGuard) {
    beforeLogout.add(guard)
    return () => { beforeLogout.delete(guard) }
  }

  async function logout() {
    for (const guard of beforeLogout) {
      if (!(await guard())) return
    }
    try { await authApi.logout() } catch (error) {
      // An expired session is already logged out; other failures must keep the page intact.
      if (!isAxiosError(error) || error.response?.status !== 401) return
    }
    clearSession()
    await router.push('/login')
  }

  return { user, checked, userId, isLoggedIn, checkAuth, login, register, logout, clearSession, registerBeforeLogout }
})

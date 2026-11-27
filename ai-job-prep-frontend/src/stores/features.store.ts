import { ref } from 'vue'
import { defineStore } from 'pinia'
import request from '@/api/request'

export const useFeaturesStore = defineStore('features', () => {
  const ragEnabled = ref(false)
  let loaded = false
  let pending: Promise<void> | undefined
  function load() {
    if (loaded) return Promise.resolve()
    if (pending) return pending
    const loadRequest = request.get<any, { ragEnabled: boolean }>('/api/features')
      .then(data => {
        if (pending !== loadRequest) return
        ragEnabled.value = data.ragEnabled === true
        loaded = true
      })
      .catch(() => { /* The next navigation can retry. */ })
      .finally(() => { if (pending === loadRequest) pending = undefined })
    pending = loadRequest
    return pending
  }

  function reset() {
    ragEnabled.value = false
    loaded = false
    pending = undefined
  }

  return { ragEnabled, load, reset }
})

import { computed, ref } from 'vue'

export type ThemePreference = 'light' | 'dark' | 'system'
const key = 'pacebase-theme'
const preference = ref<ThemePreference>('system')
const systemDark = ref(false)
let initialized = false

function applyTheme() {
  document.documentElement.dataset.theme = preference.value === 'system'
    ? systemDark.value ? 'dark' : 'light'
    : preference.value
}

export function useTheme() {
  if (!initialized && typeof window !== 'undefined') {
    initialized = true
    try {
      const saved = localStorage.getItem(key)
      if (saved === 'light' || saved === 'dark' || saved === 'system') preference.value = saved
    } catch { /* Storage may be disabled; the in-memory preference still works. */ }
    const media = window.matchMedia?.('(prefers-color-scheme: dark)')
    systemDark.value = media?.matches ?? false
    media?.addEventListener('change', (event) => {
      systemDark.value = event.matches
      if (preference.value === 'system') applyTheme()
    })
    applyTheme()
  }
  const setPreference = (value: ThemePreference) => {
    preference.value = value
    try { localStorage.setItem(key, value) } catch { /* Keep the current selection for this session. */ }
    applyTheme()
  }
  return { preference, resolvedTheme: computed(() => preference.value === 'system' ? systemDark.value ? 'dark' : 'light' : preference.value), setPreference }
}

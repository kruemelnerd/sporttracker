import { beforeEach, describe, expect, it, vi } from 'vitest'

describe('theme preference', () => {
  let matches = false
  let change: ((event: MediaQueryListEvent) => void) | undefined

  beforeEach(() => {
    vi.resetModules()
    localStorage.clear()
    delete document.documentElement.dataset.theme
    matches = false
    change = undefined
    vi.stubGlobal('matchMedia', vi.fn(() => ({
      get matches() { return matches },
      addEventListener: (_: string, listener: (event: MediaQueryListEvent) => void) => { change = listener },
    })))
  })

  it('uses the system by default, persists explicit choices, and follows system changes only in system mode', async () => {
    const { useTheme } = await import('./theme')
    const theme = useTheme()
    expect(theme.preference.value).toBe('system')
    expect(document.documentElement.dataset.theme).toBe('light')

    matches = true
    change?.({ matches: true } as MediaQueryListEvent)
    expect(document.documentElement.dataset.theme).toBe('dark')

    theme.setPreference('light')
    expect(localStorage.getItem('pacebase-theme')).toBe('light')
    change?.({ matches: false } as MediaQueryListEvent)
    expect(document.documentElement.dataset.theme).toBe('light')

    theme.setPreference('system')
    expect(localStorage.getItem('pacebase-theme')).toBe('system')
    expect(document.documentElement.dataset.theme).toBe('light')
  })

  it('restores a saved theme preference', async () => {
    localStorage.setItem('pacebase-theme', 'dark')
    const { useTheme } = await import('./theme')
    expect(useTheme().preference.value).toBe('dark')
    expect(document.documentElement.dataset.theme).toBe('dark')
  })
})

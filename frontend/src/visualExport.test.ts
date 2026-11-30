import { expect, it, vi } from 'vitest'
import { withExportDeadline } from './visualExport'

it('rejects a stalled renderer so the export can be retried', async () => {
  vi.useFakeTimers()
  try {
    const result = withExportDeadline(new Promise(() => {}))
    const rejected = expect(result).rejects.toThrow('Timed out')
    await vi.runAllTimersAsync()
    await rejected
  } finally {
    vi.useRealTimers()
  }
})

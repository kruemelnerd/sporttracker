import { expect, it, vi } from 'vitest'
import { trainingFilename, withExportDeadline } from './visualExport'

it('rounds the download distance down and uses zero for missing distance', () => {
  const date = '2026-12-04T12:00:00'
  expect(trainingFilename(date, 10999.9)).toBe('training_2026-12-04_10km')
  expect(trainingFilename(date, null)).toBe('training_2026-12-04_0km')
})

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

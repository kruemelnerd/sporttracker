import { expect, it, vi } from 'vitest'
import { createExportPages, trainingFilename, withExportDeadline } from './visualExport'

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

it('includes the self assessment section in visual exports', () => {
  const source = document.createElement('section')
  source.innerHTML = `
    <header class="detail-heading"><h1>Lauf</h1><p class="activity-summary">Heute</p></header>
    <dl class="metrics"></dl>
    <section data-testid="self-assessment"><h2>Selbsteinschätzung</h2><dl><dt>Gefühl</dt><dd>💪 Stark</dd></dl></section>
    <details data-testid="activity-statistics"><summary>Statistik</summary></details>
    <section aria-labelledby="charts-heading"><h2>Verlauf</h2><p>Keine Werte</p></section>
    <section data-testid="laps"><h2>Runden</h2><p>Keine Runden</p></section>`

  const report = createExportPages(source, [], { steps: [], intervals: [], laps: [] })
  try {
    expect(report.pages[0].textContent).toContain('Selbsteinschätzung')
    expect(report.pages[0].textContent).toContain('💪 Stark')
  } finally {
    report.host.remove()
  }
})

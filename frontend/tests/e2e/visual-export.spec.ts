import { expect, test, type Page } from '@playwright/test'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { resolve } from 'node:path'
import { unzipSync } from 'fflate'
import type { ActivityDetail } from '../../src/api'

test.use({ locale: 'de-DE', timezoneId: 'Europe/Berlin' })

const name = 'Testlauf <b>am See</b>'
const phase = 'Schnell <b>am Berg</b>'
const latitude = 48.123456789
const longitude = 11.987654321
const lapCount = 84
const detail: ActivityDetail = {
  activity: {
    id: 947, sport: 'running', subSport: 'trail_running', startTime: '2026-10-11T22:30:00Z',
    distanceMeters: lapCount * 250 + 999, elapsedSeconds: lapCount * 80, averageHeartRate: 148, ascentMeters: 420,
  },
  movingSeconds: lapCount * 78, averageSpeedMetersPerSecond: 3.2,
  maximumHeartRate: 178, averageCadence: 82, calories: 900,
  garminActivityMetrics: { activityName: name, averageSpeedMetersPerSecond: 3.2 },
  garminTrainingMetrics: { aerobicTrainingEffect: 3.7, anaerobicTrainingEffect: 1.3, trainingLoad: 118 },
  pauses: [{ startElapsedSeconds: 380, endElapsedSeconds: 440 }],
  records: Array.from({ length: lapCount * 4 + 1 }, (_, i) => ({
    elapsedSeconds: i * 20, distanceMeters: i * 62.5, latitude: latitude + i * .000001, longitude,
    altitudeMeters: 80 + i % 45, speedMetersPerSecond: 2.5 + (i % 11) / 8,
    heartRate: 130 + i % 49, cadence: 80 + i % 8, stepLengthMeters: 1 + (i % 7) / 10,
    verticalOscillationCentimeters: 7 + i % 4, verticalRatioPercent: 7 + i % 3,
    groundContactTimeMilliseconds: 210 + i % 42, groundContactBalancePercent: 48 + i % 5,
    temperatureCelsius: 15 + i % 4, powerWatts: i < lapCount * 3 ? null : 170 + i % 110,
  })),
  laps: Array.from({ length: lapCount }, (_, i) => ({
    lapNumber: i + 1, durationSeconds: 80, distanceMeters: 250, averageSpeedMetersPerSecond: 3.125,
    averageHeartRate: 140 + i % 39, averageCadence: 81, ascentMeters: 7, descentMeters: 3,
    workoutStepIndex: i % 2, startElapsedSeconds: i * 80, endElapsedSeconds: (i + 1) * 80,
    startDistanceMeters: i * 250, endDistanceMeters: (i + 1) * 250,
  })),
  workoutSteps: [
    { stepIndex: 0, name: phase, durationType: 'distance', plannedDistanceMeters: 250, plannedDurationSeconds: null,
      repeatFromStepIndex: null, repeatCount: null, intensity: 'active', targetType: 'speed', targetLow: 3.3, targetHigh: 3.6, targetUnit: 'm/s' },
    { stepIndex: 1, name: 'Erholung', durationType: 'time', plannedDistanceMeters: null, plannedDurationSeconds: 80,
      repeatFromStepIndex: null, repeatCount: null, intensity: 'recovery', targetType: 'power', targetLow: 70, targetHigh: 90, targetUnit: '% FTP' },
    { stepIndex: 2, name: 'Wiederholungsblock', durationType: 'repeat_until_steps_cmplt', plannedDistanceMeters: null,
      plannedDurationSeconds: null, repeatFromStepIndex: 0, repeatCount: 42, intensity: null },
    { stepIndex: 3, name: 'Nicht ausgeführtes Ziel', durationType: 'time', plannedDistanceMeters: null,
      plannedDurationSeconds: 99, repeatFromStepIndex: null, repeatCount: null, intensity: 'cooldown', targetType: 'custom', targetLow: 8, targetUnit: 'eigene Einheit' },
  ],
}

type CapturedPage = {
  text: string
  chartFingerprints: number[]
  plottedCharts: boolean[]
  rows: { title: string; values: string[] }[]
  fits: boolean
  onlyChartImages: boolean
  theme: string
}

async function openActivity(page: Page) {
  await page.route('https://tile.openstreetmap.org/**', (route) => route.abort())
  await page.route('**/api/activities/947', (route) => route.fulfill({ json: detail }))
  await page.goto('/activities/947')
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible()
  await expect(page.getByRole('img', { name: 'Laufleistung-Diagramm' })).toBeAttached()
}

test('downloads every PNG row and chart, including while zoomed, without route data', async ({ page }, testInfo) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 390, height: 844 })
  await openActivity(page)
  await page.getByRole('combobox', { name: 'Darstellung' }).selectOption('dark')
  await expect(page.getByTestId('activity-statistics')).not.toHaveAttribute('open', '')
  await expect(page.getByLabel('Karte mit GPS-Track')).toBeVisible()
  await page.getByTestId('workout-intervals').locator('tbody tr').first().click()
  await expect(page.getByTestId('workout-intervals').locator('tbody tr').first()).toHaveAttribute('aria-selected', 'true')

  const captures: CapturedPage[] = []
  await page.exposeFunction('captureVisualExportPage', (capture: CapturedPage) => captures.push(capture))
  await page.evaluate(() => {
    const original = HTMLCanvasElement.prototype.toBlob
    HTMLCanvasElement.prototype.toBlob = function (callback, ...args) {
      const body = document.querySelector<HTMLElement>('.visual-export-body')!
      const images = Array.from(body.querySelectorAll('img'))
      const raster = this.getContext('2d')!
      const page = body.parentElement!.getBoundingClientRect()
      const scale = this.width / page.width
      void (window as Window & { captureVisualExportPage: (capture: CapturedPage) => Promise<void> })
        .captureVisualExportPage({
          text: body.textContent ?? '',
          fits: body.scrollHeight <= body.clientHeight && body.scrollWidth <= body.clientWidth,
          chartFingerprints: images.map(({ src }) => {
            let hash = 0
            for (let i = 0; i < src.length; i++) hash = Math.imul(hash, 31) + src.charCodeAt(i) | 0
            return hash
          }),
          plottedCharts: images.map((image) => {
            const box = image.getBoundingClientRect()
            // Inspect the data area in the right half of the exported plot. The power chart
            // has data only late in the session and no absolute target or reference line.
            const { data } = raster.getImageData(
              (box.left - page.left + 325) * scale, (box.top - page.top + 50) * scale,
              230 * scale, 160 * scale,
            )
            let colored = 0
            for (let i = 0; i < data.length; i += 4) {
              if (data[i + 2] > data[i] + 45 && data[i + 2] > data[i + 1] + 15) colored++
            }
            return colored > 40
          }),
          onlyChartImages: images.every((image) => image.src.startsWith('data:image/png;base64,')) &&
            !body.querySelector('a, iframe, .leaflet-container, [data-interval-id]'),
          theme: body.parentElement?.parentElement?.getAttribute('data-theme') ?? '',
          rows: Array.from(body.querySelectorAll('tbody tr'), (row) => ({
            title: row.closest('section')?.querySelector('h3')?.textContent ?? '',
            values: Array.from(row.querySelectorAll('td'), (cell) => cell.textContent ?? ''),
          })),
        }).then(() => original.call(this, callback, ...args))
    }
  })

  const download = async (format: 'PDF' | 'PNG') => {
    await page.getByText('Herunterladen', { exact: true }).click()
    const [file] = await Promise.all([
      page.waitForEvent('download', { timeout: 45_000 }),
      page.getByRole('button', { name: `Als ${format} herunterladen` }).click(),
    ]).catch(async (error) => {
      const status = await page.locator('[role="alert"], [role="status"]').allTextContents()
      throw new Error(`${format}: ${captures.length} pages rasterized; ${status.join(' · ')}`, { cause: error })
    })
    const path = testInfo.outputPath(file.suggestedFilename())
    await file.saveAs(path)
    return { path, bytes: await readFile(path), name: file.suggestedFilename() }
  }
  const assertPages = (exported: CapturedPage[]) => {
    const allText = exported.map((item) => item.text).join('\n')
    const tables = exported.flatMap((item) => item.rows)
    expect(tables.filter((item) => item.title === 'Runden').map((item) => Number(item.values[0])))
      .toEqual(Array.from({ length: lapCount }, (_, i) => i + 1))
    expect(tables.filter((item) => item.title === 'Workout-Intervalle')).toHaveLength(lapCount)
    expect(tables.find((item) => item.title === 'Workout-Intervalle')?.values.at(-1)).toBe('00:00:00 – 00:01:20')
    expect(tables.find((item) => item.title === 'Workout-Ziele' && item.values[1] === 'Wiederholungsblock')?.values.at(-1))
      .toBe('Ab Schritt 1 · 42×')
    expect(tables.find((item) => item.title === 'Workout-Ziele' && item.values[1] === 'Nicht ausgeführtes Ziel')?.values)
      .toContain('00:01:39')
    expect(exported.flatMap((item) => item.chartFingerprints)).toHaveLength(11)
    expect(exported.flatMap((item) => item.plottedCharts).at(-1)).toBe(true)
    for (const label of [name, phase, 'trail_running', 'Oktober', 'Durchschnittsgeschwindigkeit',
      'Timer-Pausen', 'Trainingsbelastung', 'Trainingsziel', 'Workout-Ziele', 'm/s', '% FTP']) {
      expect(allText).toContain(label)
    }
    for (const excluded of ['Laufstrecke', String(latitude), String(longitude), 'OpenStreetMap', 'Für ChatGPT kopieren']) {
      expect(allText).not.toContain(excluded)
    }
    expect(exported.every((item) => item.fits && item.onlyChartImages)).toBe(true)
    expect(exported.every((item) => item.theme === 'dark')).toBe(true)
  }

  const png = await download('PNG')
  expect(png.name).toBe('training_2026-10-12_21km-png.zip')
  assertPages(captures)
  await expect(page.getByTestId('workout-intervals').locator('tbody tr').first()).toHaveAttribute('aria-selected', 'true')
  await page.getByRole('button', { name: 'Gesamtes Training anzeigen' }).click()

  const images = Object.entries(unzipSync(png.bytes))
  expect(images).toHaveLength(captures.length)
  for (const [index, [filename, bytes]] of images.entries()) {
    expect(filename).toBe(`training_2026-10-12_21km-${String(index + 1).padStart(2, '0')}.png`)
    const image = Buffer.from(bytes)
    expect(image.subarray(1, 4).toString()).toBe('PNG')
    expect(image.readUInt32BE(16)).toBe(1985)
    expect(image.readUInt32BE(20)).toBe(2807)
    expect(image.includes(Buffer.from(String(longitude)))).toBe(false)
  }
  await expect(page.getByTestId('workout-intervals').locator('tbody tr').first()).toHaveAttribute('aria-selected', 'false')
  await expect(page.locator('.visual-export-host')).toHaveCount(0)
})

test('shows a retryable error when the browser cannot encode the export', async ({ page }) => {
  test.setTimeout(75_000)
  await openActivity(page)
  await page.evaluate(() => {
    const original = HTMLCanvasElement.prototype.toBlob
    HTMLCanvasElement.prototype.toBlob = function (callback) {
      HTMLCanvasElement.prototype.toBlob = original
      callback(null)
    }
  })
  await page.getByText('Herunterladen', { exact: true }).click()
  await page.getByRole('button', { name: 'Als PNG herunterladen' }).click()
  await expect(page.getByRole('alert')).toContainText('Der Export konnte nicht erstellt werden')
  await expect(page.locator('.visual-export-host')).toHaveCount(0)
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Als PNG herunterladen' }).click()
  expect((await download).suggestedFilename()).toBe('training_2026-10-12_21km-png.zip')
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('downloads the server PDF and retries after a server error', async ({ page }) => {
  await openActivity(page)
  const pdf = Buffer.from('%PDF-1.4\n')
  let requests = 0
  await page.route('**/api/activities/947/pdf?*', (route) => {
    expect(route.request().method()).toBe('POST')
    expect(route.request().headers()['x-pacebase-pdf']).toBe('1')
    expect(new URL(route.request().url()).searchParams.get('timeZone')).toBe('Europe/Berlin')
    return route.fulfill(++requests === 1 ? { status: 503 } : {
      contentType: 'application/pdf', body: pdf, headers: {
        'Content-Disposition': 'attachment; filename="training_2026-10-12_21km.pdf"',
      },
    })
  })
  await page.getByText('Herunterladen', { exact: true }).click()
  const button = page.getByRole('button', { name: 'Als PDF herunterladen' })
  await button.click()
  await expect(page.getByRole('alert')).toContainText('Der Export konnte nicht erstellt werden')
  const [file] = await Promise.all([page.waitForEvent('download'), button.click()])
  expect(file.suggestedFilename()).toBe('training_2026-10-12_21km.pdf')
  expect(await readFile(await file.path())).toEqual(pdf)
})

test('downloads a PDF for a legacy FIT import without writing repaired altitude', async ({ request }, testInfo) => {
  const fixture = resolve(import.meta.dirname, '../../../backend/src/test/resources/fit/synthetic-running.fit')
  const imported = await request.post('/api/imports', { multipart: {
    files: { name: 'synthetic-running.fit', mimeType: 'application/octet-stream', buffer: await readFile(fixture) },
  } })
  expect(imported.ok()).toBe(true)
  const { activityId } = (await imported.json()).outcomes[0]
  expect(Number.isSafeInteger(activityId) && activityId > 0).toBe(true)
  const { TEST_COMPOSE_PROJECT: project, TEST_DATABASE_NAME: db, TEST_RUN_ID: run } = process.env
  const repo = resolve(import.meta.dirname, '../../..')
  const psql = (sql: string) => promisify(execFile)('docker', [
    'compose', '-p', project!, '-f', `${repo}/compose.test.yaml`, 'exec', '-T', 'db',
    'psql', '-XAt', '-v', 'ON_ERROR_STOP=1', '-U', db!, '-d', db!, '-c', sql,
  ])
  await psql(`DO $$ BEGIN
    IF current_database() <> '${db}' OR current_user <> '${db}' OR
      (SELECT shobj_description(oid, 'pg_database') FROM pg_database WHERE datname = current_database())
        IS DISTINCT FROM 'sporttracker-test:${run}:${project}' THEN
      RAISE EXCEPTION 'Unexpected PDF test database';
    END IF;
    UPDATE activity_record SET altitude_meters = NULL WHERE activity_id = ${activityId};
  END $$;`)
  const pdf = await request.post(`/api/activities/${activityId}/pdf?timeZone=Europe%2FBerlin`, {
    headers: { 'X-Pacebase-PDF': '1' },
  })
  expect(pdf.ok()).toBe(true)
  expect(pdf.headers()).toMatchObject({
    'content-type': 'application/pdf', 'cache-control': 'no-store',
    'content-disposition': 'attachment; filename="training_2024-01-01_5km.pdf"',
  })
  const body = await pdf.body()
  expect(body.subarray(0, 5).toString()).toBe('%PDF-')
  await mkdir(testInfo.outputDir, { recursive: true })
  const output = testInfo.outputPath('fit-report.pdf')
  await writeFile(output, body)
  const { stdout } = await promisify(execFile)('pdftotext', ['-layout', output, '-'])
  expect(stdout).toMatch(/Minimum \(aus Records\)\s+10 m/)
  const altitude = await psql(`SELECT count(altitude_meters) FROM activity_record WHERE activity_id = ${activityId}`)
  expect(altitude.stdout.trim()).toBe('0')
})

test('prints the full report in sandboxed Chromium without a network', async ({}, testInfo) => {
  const image = process.env.TEST_PDF_IMAGE
  expect(image, 'Run via scripts/test-all.sh').toBeTruthy()
  const repo = resolve(import.meta.dirname, '../../..')
  const output = testInfo.outputPath('server-report.pdf')
  const args = ['run', '--rm', '-i', '--init', `--name=${process.env.TEST_COMPOSE_PROJECT}-renderer`,
    `--label=local.sporttracker.test-run=${process.env.TEST_RUN_ID}`, '--network=none', '--read-only', '--cap-drop=ALL',
    '--security-opt=no-new-privileges', `--security-opt=seccomp=${repo}/docker/chromium-seccomp.json`,
    '--tmpfs=/tmp:rw,noexec,nosuid,size=64m,mode=1777', '--memory=512m', '--pids-limit=128',
    '-e', 'HOME=/tmp', '--entrypoint=node', image!, '/app/pdf/render-pdf.mjs', 'Europe/Berlin']
  const renderer = promisify(execFile)('docker', args, { encoding: 'buffer', maxBuffer: 16 * 1024 * 1024, timeout: 25_000 })
  renderer.child.stdin!.end(JSON.stringify(detail))
  const { stdout: bytes } = await renderer
  expect(bytes.subarray(0, 5).toString()).toBe('%PDF-')
  await testInfo.attach('Server PDF', { body: bytes, contentType: 'application/pdf' })
  await mkdir(testInfo.outputDir, { recursive: true })
  await writeFile(output, bytes)
  const { stdout } = await promisify(execFile)('pdftotext', ['-layout', output, '-'])
  for (const label of [name, phase, 'Trainingsanalyse', 'Alle Statistiken', 'Trainingsverlauf', 'Workout-Intervalle',
    'Workout-Ziele', 'Nicht ausgeführtes Ziel', 'Timer-Pausen', '00:01:39', 'Runden', '01:52:00']) {
    expect(stdout).toContain(label)
  }
  for (const excluded of ['Laufstrecke', String(latitude), String(longitude), 'OpenStreetMap', 'Für ChatGPT kopieren']) {
    expect(stdout).not.toContain(excluded)
  }
  expect(bytes.toString('latin1').match(/\/Subtype \/Image\b/g)?.length).toBeGreaterThanOrEqual(11)
  const pages = stdout.trim().split('\f')
  expect(pages.length).toBeGreaterThan(4)
  pages.forEach((text, index) => expect(text).toContain(`${index + 1} / ${pages.length}`))
})

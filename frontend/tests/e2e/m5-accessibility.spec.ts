import { expect, test, type Page } from '@playwright/test'
import { mkdir } from 'node:fs/promises'

const activity = {
  id: 31,
  sport: 'running',
  subSport: 'trail_run',
  startTime: new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString(),
  elapsedSeconds: 1800,
  distanceMeters: 5000,
  averageHeartRate: 145,
  ascentMeters: 20,
}

const detail = {
  activity,
  movingSeconds: 1750,
  averageSpeedMetersPerSecond: 2.78,
  maximumHeartRate: 160,
  averageCadence: 84,
  calories: 300,
  garminTrainingMetrics: { aerobicTrainingEffect: null, anaerobicTrainingEffect: null, trainingLoad: null },
  garminActivityMetrics: { activityName: null, averageSpeedMetersPerSecond: null },
  records: [
    { elapsedSeconds: 0, distanceMeters: 0, latitude: 50, longitude: 8, altitudeMeters: 100, speedMetersPerSecond: 2.5, heartRate: 130, cadence: 70 },
    { elapsedSeconds: 300, distanceMeters: 1000, latitude: 50.001, longitude: 8.001, altitudeMeters: 105, speedMetersPerSecond: 3.3, heartRate: 140, cadence: 82 },
    { elapsedSeconds: 600, distanceMeters: 2000, latitude: 50.002, longitude: 8.002, altitudeMeters: 110, speedMetersPerSecond: 3.3, heartRate: 145, cadence: 84 },
  ],
  laps: [{ lapNumber: 1, durationSeconds: 1800, distanceMeters: 5000, averageSpeedMetersPerSecond: 2.78, averageHeartRate: 145, averageCadence: 84, ascentMeters: 20, descentMeters: 5 }],
}

async function routeData(page: Page) {
  await page.route('**/api/activities?*', (route) => route.fulfill({ json: [activity] }))
  await page.route('**/api/activities/31', (route) => route.fulfill({ json: detail }))
  await page.route('https://tile.openstreetmap.org/**', (route) => route.abort())
}

async function noPageOverflow(page: Page, width: number) {
  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth)
  if (scrollWidth > width) {
    const diagnostic = await page.evaluate(() => ({
      fonts: document.fonts.status,
      readyState: document.readyState,
      elements: [...document.querySelectorAll<HTMLElement>('body *')]
        .map((element) => {
          const style = getComputedStyle(element)
          const rect = element.getBoundingClientRect()
          return {
            selector: `${element.tagName.toLowerCase()}${element.id ? `#${element.id}` : ''}${typeof element.className === 'string' && element.className ? `.${element.className.trim().replace(/\s+/g, '.')}` : ''}`,
            rect: { left: rect.left, right: rect.right, width: rect.width },
            scrollWidth: element.scrollWidth,
            clientWidth: element.clientWidth,
            minWidth: style.minWidth,
            maxWidth: style.maxWidth,
            whiteSpace: style.whiteSpace,
            overflow: style.overflow,
            display: style.display,
            gridTemplateColumns: style.gridTemplateColumns,
            flex: style.flex,
          }
        })
        .filter((element) => element.rect.right > window.innerWidth || element.scrollWidth > element.clientWidth)
        .sort((a, b) => b.rect.right - a.rect.right),
    }))
    console.error(`Mobile overflow at ${width}px (scrollWidth ${scrollWidth})`, JSON.stringify(diagnostic))
  }
  expect(scrollWidth).toBeLessThanOrEqual(width)
}

test('all M5 views fit target widths and capture visual checkpoints', async ({ page }) => {
  await routeData(page)
  await mkdir('/tmp/opencode/sporttracker-m5', { recursive: true })

  for (const width of [320, 375, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 })

    await page.goto('/')
    await expect(page.getByRole('heading', { name: 'Letzte sechs Wochen' })).toBeVisible()
    await expect(page.getByTestId('total-distance')).toBeVisible()
    await expect(page.getByTestId('total-distance')).toHaveText('5.00 km')
    await noPageOverflow(page, width)
    if (width === 375 || width === 1440) {
      await page.screenshot({ path: `/tmp/opencode/sporttracker-m5/dashboard-${width}.png`, fullPage: true })
    }

    await page.goto('/import')
    await expect(page.getByRole('heading', { name: 'FIT-Dateien importieren' })).toBeVisible()
    await expect(page.getByLabel('FIT-Dateien auswählen')).toBeVisible()
    await noPageOverflow(page, width)
    if (width === 375 || width === 1440) {
      await page.screenshot({ path: `/tmp/opencode/sporttracker-m5/import-${width}.png`, fullPage: true })
    }

    await page.goto('/activities/31')
    await expect(page.getByTestId('pace-chart')).toBeVisible()
    await expect(page.locator('.leaflet-container')).toBeVisible()
    await expect(page.getByRole('table')).toBeVisible()
    await noPageOverflow(page, width)
    if (width === 375 || width === 1440) {
      await page.screenshot({ path: `/tmp/opencode/sporttracker-m5/detail-${width}.png`, fullPage: true })
    }
  }
})

test('keyboard navigation, import activation, error announcements and reduced motion work', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await routeData(page)
  await page.goto('/')
  await page.keyboard.press('Tab')
  await expect(page.getByRole('link', { name: 'Zum Inhalt springen' })).toBeFocused()
  await expect(page.getByRole('link', { name: 'Zum Inhalt springen' })).toHaveCSS('outline-style', 'solid')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: 'Menü öffnen' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: 'Menü schließen' })).toHaveAttribute('aria-expanded', 'true')
  await expect(page.getByRole('link', { name: 'Übersicht', exact: true })).toHaveAttribute('aria-current', 'page')

  await page.goto('/import')
  const chooserPromise = page.waitForEvent('filechooser')
  await page.getByTestId('fit-drop-zone').focus()
  await page.getByTestId('fit-drop-zone').press('Enter')
  await (await chooserPromise).setFiles({ name: 'keyboard.fit', mimeType: 'application/octet-stream', buffer: Buffer.from([1]) })
  await expect(page.getByTestId('selection-count')).toContainText('1 Datei ausgewählt')

  await page.route('**/api/activities?*', (route) => route.fulfill({ status: 500, body: 'error' }))
  await page.goto('/')
  await expect(page.getByRole('alert')).toBeVisible()

  await page.emulateMedia({ reducedMotion: 'reduce' })
  const duration = await page.getByRole('link', { name: 'FIT-Dateien importieren' }).evaluate((element) => getComputedStyle(element).transitionDuration)
  expect(Number.parseFloat(duration)).toBeLessThanOrEqual(0.001)
})

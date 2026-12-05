import { expect, test } from '@playwright/test'

test('switches themes immediately and restores the choice after reload on desktop and mobile', async ({ page }, testInfo) => {
  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto('/')
  const selector = page.getByRole('combobox', { name: 'Darstellung' })
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await selector.selectOption('dark')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect.poll(() => page.evaluate(() => localStorage.getItem('pacebase-theme'))).toBe('dark')
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect(selector).toHaveValue('dark')
  await selector.selectOption('system')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await page.emulateMedia({ colorScheme: 'dark' })
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')

  for (const [size, viewport] of [['desktop', { width: 1280, height: 900 }], ['mobile', { width: 390, height: 844 }]] as const) {
    await page.setViewportSize(viewport)
    for (const [theme, routes] of [['light', ['/', '/import', '/training-plan']], ['dark', ['/', '/import', '/training-plan']]] as const) {
      await selector.selectOption(theme)
      const canvas = theme === 'dark' ? 'rgb(23, 29, 38)' : 'rgb(247, 249, 252)'
      for (const route of routes) {
        await page.goto(route)
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
        await expect(page.locator('body')).toHaveCSS('background-color', canvas)
        await expect(page.getByRole('combobox', { name: 'Darstellung' })).toBeVisible()
        await page.screenshot({ path: testInfo.outputPath(`${size}-${theme}-${route === '/' ? 'dashboard' : route.slice(1)}.png`), fullPage: true })
      }
    }
  }
})

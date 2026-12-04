import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'

const origin = 'https://report.invalid'
const types = { js: 'text/javascript', css: 'text/css' }
const csp = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src data:; connect-src 'self'; base-uri 'none'; form-action 'none'"
const assets = new URL('./dist/', import.meta.url)

async function render(activity, timezoneId, sort = 'execution', direction = 'asc') {
  const documentUrl = `${origin}/pdf.html?${new URLSearchParams({ sort, direction })}`
  const browser = await chromium.launch({
    executablePath: process.env.PDF_CHROMIUM_EXECUTABLE || undefined,
    chromiumSandbox: true,
    timeout: 10_000,
    args: ['--disable-setuid-sandbox', '--host-resolver-rules=MAP * ~NOTFOUND', '--renderer-process-limit=2'],
  })
  try {
    const context = await browser.newContext({
      locale: 'de-DE', timezoneId, offline: true, serviceWorkers: 'block', acceptDownloads: false,
    })
    await context.routeWebSocket('**/*', (socket) => socket.close())
    await context.route('**/*', async (route) => {
      const request = route.request()
      const url = new URL(request.url())
      if (request.method() !== 'GET' || url.origin !== origin) return route.abort()
      if (url.href === documentUrl && request.resourceType() === 'document') {
        return route.fulfill({
          contentType: 'text/html', headers: { 'Content-Security-Policy': csp },
          body: await readFile(new URL('pdf.html', assets)),
        })
      }
      if (url.search) return route.abort()
      if (url.pathname === '/activity.json' && request.resourceType() === 'fetch') {
        return route.fulfill({ contentType: 'application/json', body: activity })
      }
      const asset = url.pathname.match(/^\/assets\/[\w.-]+\.(js|css)$/)
      if (asset) {
        return route.fulfill({ contentType: types[asset[1]], body: await readFile(new URL(url.pathname.slice(1), assets)) })
      }
      return route.abort()
    })
    const page = await context.newPage()
    page.setDefaultTimeout(20_000)
    await page.goto(documentUrl, { waitUntil: 'domcontentloaded' })
    await page.waitForFunction(() => document.documentElement.hasAttribute('data-pdf'))
    if (await page.locator('html').getAttribute('data-pdf') !== 'ready') throw new Error('Report layout failed')
    return await page.pdf({ preferCSSPageSize: true, printBackground: true })
  } finally {
    await browser.close()
  }
}

try {
  const input = []
  let length = 0
  for await (const chunk of process.stdin) {
    length += chunk.length
    if (length > 32 * 1024 * 1024) throw new Error('Report input limit exceeded')
    input.push(chunk)
  }
  const [zone, sort, direction] = process.argv.slice(2)
  const pdf = await render(Buffer.concat(input), zone, sort, direction)
  if (pdf.length > 16 * 1024 * 1024) throw new Error('PDF size limit exceeded')
  process.stdout.write(pdf)
} catch (error) {
  // Browser diagnostics may include activity content.
  console.error(error.name === 'TimeoutError' ? 'PDF rendering timed out' : 'PDF rendering failed')
  process.exitCode = error.name === 'TimeoutError' ? 2 : 1
}

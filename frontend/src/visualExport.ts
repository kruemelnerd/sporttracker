import type { ECharts } from 'echarts/core'
import type { Lap, WorkoutStep } from './api'
import { formatDuration } from './activityDetail'
import { formatWorkoutTarget, workoutPhaseName } from './workoutIntervals'
import './visualExport.css'

export type VisualExportFormat = 'pdf' | 'png'

type Section = {
  title?: string
  columns?: string[]
  columnWidths?: number[]
  rows: (string[] | HTMLElement)[]
  lead?: HTMLElement
}

type ElapsedBounds = Pick<Lap, 'startElapsedSeconds' | 'endElapsedSeconds'>
type TrainingDetails = {
  steps: WorkoutStep[]
  intervals: ElapsedBounds[]
  laps: ElapsedBounds[]
}

export function trainingFilename(startTime: string, distanceMeters: number | null) {
  const date = new Date(startTime)
  const year = String(date.getFullYear()).padStart(4, '0')
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `training_${year}-${month}-${day}_${Math.floor(Math.max(0, distanceMeters ?? 0) / 1000)}km`
}

const width = 794
const height = 1123
const pixelRatio = 2.5

function element<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string) {
  const node = document.createElement(tag)
  if (text !== undefined) node.textContent = text
  return node
}

function text(node: Element | null) {
  return node?.textContent ?? ''
}

function lines(source: Element, selector: string, tag: 'p' | 'li') {
  return Array.from(source.querySelectorAll(selector), (node) => element(tag, text(node)))
}

function metricRows(source: Element) {
  return Array.from(source.querySelectorAll('dt'), (node) => [text(node), text(node.nextElementSibling)])
}

function chartLegend(source: Element) {
  const items = source.querySelectorAll('.phase-legend > li')
  if (!items.length) return undefined
  const legend = element('ul')
  legend.className = 'visual-export-legend'
  items.forEach((item) => {
    const row = element('li')
    const swatch = element('span')
    const style = getComputedStyle(item.querySelector('span')!)
    swatch.style.backgroundColor = style.backgroundColor
    swatch.style.borderBottom = style.borderTop
    row.append(swatch, text(item))
    legend.append(row)
  })
  return legend
}

function chartImage(host: HTMLElement, create: (target: HTMLElement) => ECharts) {
  const target = element('div')
  target.style.width = '714px'
  target.style.height = '270px'
  host.append(target)
  let chart: ECharts | undefined
  try {
    chart = create(target)
    const image = element('img')
    image.width = 714
    image.height = 270
    image.src = chart.getDataURL({ type: 'png', pixelRatio, backgroundColor: host.dataset.theme === 'dark' ? '#222b36' : '#ffffff' })
    if (!image.src.startsWith('data:image/png;base64,')) throw new Error('Chart could not be rendered')
    return image
  } finally {
    chart?.dispose()
    target.remove()
  }
}

function exportSections(
  source: HTMLElement, host: HTMLElement,
  charts: ((target: HTMLElement) => ECharts)[], trainingDetails: TrainingDetails,
): Section[] {
  // Only these fields enter the report. Copy text, never source markup, attributes or map elements.
  const heading = source.querySelector(':scope > .detail-heading')!
  const overview = source.querySelector(':scope > .metrics')!
  const sections: Section[] = [
    { rows: [element('h1', text(heading.querySelector('h1'))), element('p', text(heading.querySelector('.activity-summary')))] },
    { title: 'Laufkennzahlen', rows: metricRows(overview) },
  ]
  const training = source.querySelector(':scope > [data-testid="garmin-training-metrics"]')
  if (training) sections.push({ title: text(training.querySelector('h2')), rows: metricRows(training) })
  const selfAssessment = source.querySelector(':scope > [data-testid="self-assessment"]')
  if (selfAssessment) sections.push({ title: text(selfAssessment.querySelector('h2')), rows: metricRows(selfAssessment) })

  const statistics = source.querySelector(':scope > [data-testid="activity-statistics"]')!
  const groups = statistics.querySelectorAll('.statistics-group')
  sections.push({ rows: [element('h2', text(statistics.querySelector('summary')))] })
  groups.forEach((group) => sections.push({ title: text(group.querySelector('h3')), rows: metricRows(group) }))

  const chartSection = source.querySelector(':scope > [aria-labelledby="charts-heading"]')!
  sections.push({
    title: text(chartSection.querySelector('h2')),
    lead: chartLegend(chartSection),
    rows: charts.length ? charts.map((create) => chartImage(host, create)) : lines(chartSection, ':scope > p', 'p'),
  })

  const appendTable = (tableSection: Element, bounds: ElapsedBounds[], columnWidths: number[]) => {
    const title = text(tableSection.querySelector('h2'))
    const columns = Array.from(tableSection.querySelectorAll('thead th'), (column) =>
      text(column) === 'Wiederholung' ? 'Wdh.' : text(column))
    const rows = Array.from(tableSection.querySelectorAll<HTMLTableRowElement>('tbody tr'), (row) => Array.from(row.cells, text))
    const hasBounds = bounds.some(({ startElapsedSeconds, endElapsedSeconds }) => startElapsedSeconds != null || endElapsedSeconds != null)
    if (hasBounds) {
      columns.push('Start–Ende\nverstrichen')
      rows.forEach((row, index) => {
        const range = bounds[index]
        row.push(`${formatDuration(range?.startElapsedSeconds ?? null)} – ${formatDuration(range?.endElapsedSeconds ?? null)}`)
      })
    }
    const notes = lines(tableSection, ':scope > p', 'p')
    sections.push(rows.length
      ? { title, columns, columnWidths: columnWidths.slice(0, columns.length), rows, lead: notes[0] }
      : { title, rows: notes })
  }
  const intervals = source.querySelector<HTMLElement>(':scope > [data-testid="workout-intervals"]')
  if (intervals) appendTable(intervals, trainingDetails.intervals, [5, 17, 7, 9, 10, 11, 9, 20, 12])
  if (trainingDetails.steps.length) {
    const rows = trainingDetails.steps.map((step) => [
      String(step.stepIndex + 1),
      step.name ?? workoutPhaseName(step),
      formatWorkoutTarget(step) ?? [step.targetType, step.targetLow, step.targetHigh, step.targetZone].filter((value) => value != null).join(' · '),
      step.targetUnit ?? '–',
      [
        step.plannedDurationSeconds == null ? '' : formatDuration(step.plannedDurationSeconds),
        step.plannedDistanceMeters == null ? '' : `${step.plannedDistanceMeters} m`,
      ].filter(Boolean).join(' · ') || '–',
      [
        step.repeatFromStepIndex == null ? '' : `Ab Schritt ${step.repeatFromStepIndex + 1}`,
        step.repeatCount == null ? '' : `${step.repeatCount}×`,
      ].filter(Boolean).join(' · ') || '–',
    ])
    sections.push({
      title: 'Workout-Ziele', columns: ['Schritt', 'Trainingsphase', 'Trainingsziel', 'Ziel-Einheit', 'Vorgabe', 'Wiederholung'],
      columnWidths: [8, 24, 29, 12, 12, 15], rows,
    })
  }
  const pauses = source.querySelector(':scope > [data-testid="timer-pauses"]')
  if (pauses) sections.push({ title: text(pauses.querySelector('h2')), rows: lines(pauses, 'ul > li', 'p') })
  appendTable(source.querySelector(':scope > [data-testid="laps"]')!, trainingDetails.laps, [8, 10, 12, 13, 9, 15, 13, 20])
  return sections
}

function paginate(host: HTMLElement, sections: Section[], maxPages: number) {
  const pages: HTMLElement[] = []
  const newPage = () => {
    if (pages.length === maxPages) throw new Error('Report page limit exceeded')
    const page = element('article')
    page.className = 'visual-export-page'
    const body = element('div')
    body.className = 'visual-export-body'
    page.append(body)
    host.append(page)
    pages.push(page)
    return body
  }
  let body = newPage()
  for (const { title, columns, columnWidths, rows, lead } of sections) {
    const startSection = () => {
      const block = element('section')
      if (title) block.append(element('h3', title))
      if (lead) block.append(lead.cloneNode(true))
      body.append(block)
      if (!Array.isArray(rows[0])) return { block, content: block }
      const table = element('table')
      if (columns?.length) {
        table.className = 'visual-export-table'
        if (columnWidths) {
          const colgroup = element('colgroup')
          const total = columnWidths.reduce((sum, value) => sum + value, 0)
          columnWidths.forEach((value) => {
            const column = element('col')
            column.style.width = `${value / total * 100}%`
            colgroup.append(column)
          })
          table.append(colgroup)
        }
        const header = table.createTHead().insertRow()
        columns.forEach((label) => header.append(element('th', label)))
      } else {
        table.className = 'visual-export-metrics'
      }
      block.append(table)
      return { block, content: table.createTBody() }
    }
    if (!rows.length) continue
    let segment = startSection()
    let accepted = 0
    for (const row of rows) {
      const node = Array.isArray(row) ? element('tr') : row
      if (Array.isArray(row)) row.forEach((cell) => node.append(element('td', cell)))
      segment.content.append(node)
      if (body.scrollHeight > body.clientHeight) {
        node.remove()
        if (accepted === 0) segment.block.remove()
        if (body.childElementCount > 0) body = newPage()
        segment = startSection()
        segment.content.append(node)
        // shortcut: exceptionally long single values are fitted to one page, split text across pages if such values become typical.
        const blockHeight = segment.block.getBoundingClientRect().height
        if (blockHeight > body.clientHeight) segment.block.style.zoom = String((body.clientHeight - 2) / blockHeight)
        accepted = 0
      }
      accepted++
    }
  }
  pages.forEach((page, index) => page.append(element('footer', `${index + 1} / ${pages.length}`)))
  return pages
}

export function download(name: string, file: Blob) {
  const url = URL.createObjectURL(file)
  const link = element('a')
  link.href = url
  link.download = name
  try {
    document.body.append(link)
    link.click()
  } finally {
    link.remove()
    // Some browsers start reading the URL asynchronously after the click.
    window.setTimeout(() => URL.revokeObjectURL(url), 30_000)
  }
}

export async function withExportDeadline<T>(result: Promise<T>): Promise<T> {
  let timer: number | undefined
  try {
    const deadline = new Promise<never>((_, reject) => {
      timer = window.setTimeout(() => reject(new Error('Timed out rendering export page')), 25_000)
    })
    return await Promise.race([result, deadline])
  } finally {
    window.clearTimeout(timer)
  }
}

export function createExportPages(
  source: HTMLElement,
  charts: ((target: HTMLElement) => ECharts)[],
  trainingDetails: TrainingDetails,
  maxPages = Infinity,
) {
  const host = element('div')
  host.className = 'visual-export-host'
  host.dataset.theme = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'
  document.body.append(host)
  try {
    const pages = paginate(host, exportSections(source, host, charts, trainingDetails), maxPages)
    return { host, pages }
  } catch (error) {
    host.remove()
    throw error
  }
}

export async function downloadPng(
  filename: string,
  source: HTMLElement,
  charts: ((target: HTMLElement) => ECharts)[],
  trainingDetails: TrainingDetails,
  isCurrent: () => boolean,
) {
  const { host, pages } = createExportPages(source, charts, trainingDetails)
  host.setAttribute('aria-hidden', 'true')
  try {
    const { toCanvas } = await import('html-to-image')
    const images: Blob[] = []
    for (const page of pages) {
      if (!isCurrent()) return
      await withExportDeadline(Promise.all(Array.from(page.querySelectorAll('img'), (image) => image.decode())))
      const canvas = await withExportDeadline(toCanvas(page, { width, height, pixelRatio, skipFonts: true, backgroundColor: host.dataset.theme === 'dark' ? '#222b36' : '#ffffff' }))
      try {
        const blob = await withExportDeadline(new Promise<Blob>((resolve, reject) => canvas.toBlob(
          (image) => image ? resolve(image) : reject(new Error('Page could not be encoded')), 'image/png',
        )))
        images.push(blob)
      } finally {
        canvas.width = canvas.height = 0
        page.remove()
      }
    }
    if (!isCurrent()) return
    if (images.length === 1) {
      download(`${filename}.png`, images[0])
    } else {
      const { zipSync } = await import('fflate')
      const digits = Math.max(2, String(images.length).length)
      const entries = await Promise.all(images.map(async (image, index) => [
        `${filename}-${String(index + 1).padStart(digits, '0')}.png`, new Uint8Array(await image.arrayBuffer()),
      ] as const))
      const zip = zipSync(Object.fromEntries(entries), { level: 0, mtime: new Date(2000, 0, 1) })
      if (isCurrent()) download(`${filename}-png.zip`, new Blob([new Uint8Array(zip)], { type: 'application/zip' }))
    }
  } finally {
    host.remove()
  }
}

<template>
  <section ref="detailElement" class="detail">
    <RouterLink v-if="!pdfDetail" class="back-link" to="/">← Zurück zum Dashboard</RouterLink>
    <p v-if="loading" role="status">Laufdetails werden geladen …</p>
    <p v-else-if="error" role="alert">{{ error }}</p>
    <template v-if="detail && !loading && !error">
      <header class="detail-heading">
        <div>
          <h1>{{ detail.garminActivityMetrics.activityName ?? 'Lauf' }}</h1>
          <p class="activity-summary">{{ detail.activity.subSport ?? detail.activity.sport }} · {{ date(detail.activity.startTime) }}</p>
        </div>
        <details v-if="!pdfDetail" ref="exportMenu" class="visual-download">
          <summary>Herunterladen</summary>
          <div class="download-options">
            <button type="button" data-format="pdf" :disabled="exporting" @click="downloadActivity('pdf')">Als PDF herunterladen</button>
            <button type="button" data-format="png" :disabled="exporting" @click="downloadActivity('png')">Als PNG herunterladen</button>
            <small>Mehrere PNG-Seiten werden als ZIP heruntergeladen.</small>
          </div>
        </details>
      </header>
      <p v-if="exporting" role="status">Export wird erstellt …</p>
      <p v-if="exportError" role="alert">{{ exportError }}</p>
      <dl class="metrics" aria-label="Laufkennzahlen">
        <MetricCard label="Distanz" :value="distance(detail.activity.distanceMeters)" />
        <MetricCard label="Gesamtzeit" :value="duration(detail.activity.elapsedSeconds)" />
        <MetricCard label="Ø Pace" :value="paceForRun" />
        <MetricCard label="Ø Herzfrequenz" :value="bpm(detail.activity.averageHeartRate)" />
        <MetricCard label="Höhenanstieg" :value="meters(activityAscentMeters(detail))" />
      </dl>

      <section v-if="garminMetricsPresent" class="detail-panel" aria-labelledby="garmin-training-heading" data-testid="garmin-training-metrics">
        <h2 id="garmin-training-heading">Trainingsanalyse</h2>
        <dl class="metrics training-metrics">
          <MetricCard v-if="detail.garminTrainingMetrics.aerobicTrainingEffect !== null" label="Aerober Training Effect" :value="garminValue(detail.garminTrainingMetrics.aerobicTrainingEffect)" />
          <MetricCard v-if="detail.garminTrainingMetrics.anaerobicTrainingEffect !== null" label="Anaerober Training Effect" :value="garminValue(detail.garminTrainingMetrics.anaerobicTrainingEffect)" />
          <MetricCard v-if="detail.garminTrainingMetrics.trainingLoad !== null" label="Trainingsbelastung" :value="garminValue(detail.garminTrainingMetrics.trainingLoad)" />
        </dl>
      </section>

      <section v-if="selfAssessmentPresent" class="detail-panel" aria-labelledby="self-assessment-heading" data-testid="self-assessment">
        <h2 id="self-assessment-heading">Selbsteinschätzung</h2>
        <dl class="metrics training-metrics">
          <MetricCard v-if="detail.selfAssessment?.feel != null" label="Gefühl" :value="`${feelIcon(detail.selfAssessment.feel)} ${feelLabel(detail.selfAssessment.feel)}`" />
          <MetricCard v-if="detail.selfAssessment?.perceivedEffort != null" label="Empfundene Anstrengung" :value="`${detail.selfAssessment.perceivedEffort}/10 – ${effortLabel(detail.selfAssessment.perceivedEffort)}`" />
        </dl>
      </section>

      <section v-if="!pdfDetail" class="detail-panel" aria-labelledby="map-heading">
        <h2 id="map-heading">Laufstrecke</h2>
        <div v-if="routeVisible" ref="mapElement" class="map" aria-label="Karte mit GPS-Track"></div>
        <p v-if="!routeVisible">Für diesen Lauf sind keine GPS-Trackpunkte vorhanden.</p>
      </section>

      <section class="detail-panel" aria-labelledby="charts-heading">
        <h2 id="charts-heading">Trainingsverlauf</h2>
        <ul v-if="workoutLegend.length || hasChartTargets || hasChartReferences" class="phase-legend" aria-label="Trainingsphasen und Diagrammreferenzen">
          <li v-for="phase in workoutLegend" :key="phase.label">
            <span :style="{ backgroundColor: phase.color }" aria-hidden="true"></span>{{ phase.label }}
          </li>
          <li v-if="hasChartTargets" class="target-legend"><span aria-hidden="true"></span>Trainingsziel</li>
          <li v-if="hasAverageReference" class="average-legend"><span aria-hidden="true"></span>Messwert · Durchschnittsreferenz</li>
          <li v-if="hasBalanceReference" class="balance-legend"><span aria-hidden="true"></span>Bodenkontaktbalance · 50/50</li>
        </ul>
        <p v-if="!charts.pace.length">Für diesen Lauf sind keine Messpunkte vorhanden.</p>
        <div v-else class="charts">
          <div v-if="hasValues(charts.pace)" ref="paceElement" class="chart" data-testid="pace-chart" role="img" :aria-label="`Pace-Diagramm (${charts.pace.filter(([, value]) => value !== null).length} Werte)`"></div>
          <div v-if="hasValues(charts.heartRate)" ref="heartElement" class="chart" data-testid="heart-rate-chart" role="img" aria-label="Herzfrequenz-Diagramm"></div>
          <div v-if="hasValues(charts.elevation)" ref="elevationElement" class="chart" data-testid="elevation-chart" role="img" :aria-label="`Höhenprofil-Diagramm (${charts.elevation.filter(([, value]) => value !== null).length} Werte)`"></div>
          <div v-if="hasValues(charts.cadence)" ref="cadenceElement" class="chart" data-testid="cadence-chart" role="img" aria-label="Kadenz-Diagramm"></div>
          <div v-if="hasValues(charts.stepLength)" ref="stepLengthElement" class="chart" data-testid="step-length-chart" role="img" aria-label="Schrittlänge-Diagramm"></div>
          <div v-if="hasValues(charts.verticalOscillation)" ref="verticalOscillationElement" class="chart" data-testid="vertical-oscillation-chart" role="img" aria-label="Vertikale Bewegung-Diagramm"></div>
          <div v-if="hasValues(charts.verticalRatio)" ref="verticalRatioElement" class="chart" data-testid="vertical-ratio-chart" role="img" aria-label="Vertikales Verhältnis-Diagramm"></div>
          <div v-if="hasValues(charts.groundContactTime)" ref="groundContactTimeElement" class="chart" data-testid="ground-contact-time-chart" role="img" aria-label="Bodenkontaktzeit-Diagramm"></div>
          <div v-if="hasValues(charts.groundContactBalance)" ref="groundContactBalanceElement" class="chart" data-testid="ground-contact-balance-chart" role="img" aria-label="Bodenkontaktbalance-Diagramm"></div>
          <div v-if="hasValues(charts.temperature)" ref="temperatureElement" class="chart" data-testid="temperature-chart" role="img" aria-label="Temperatur-Diagramm"></div>
          <div v-if="hasValues(charts.power)" ref="powerElement" class="chart" data-testid="power-chart" role="img" aria-label="Laufleistung-Diagramm"></div>
        </div>
      </section>

      <section v-if="intervalRows.length" class="detail-panel" aria-labelledby="intervals-heading" data-testid="workout-intervals">
        <h2 id="intervals-heading">Workout-Intervalle</h2>
        <div class="sort-controls">
          <label>Sortieren nach
            <select v-model="intervalSort" aria-label="Workout sortieren nach">
              <option value="execution">Ausführungsreihenfolge</option>
              <option value="step">Workout-Schritt</option>
              <option value="duration">Dauer</option>
              <option value="distance">Distanz</option>
              <option value="pace">Ø Pace</option>
            </select>
          </label>
          <label>Richtung
            <select v-model="intervalDirection" aria-label="Sortierrichtung">
              <option value="asc">Aufsteigend</option>
              <option value="desc">Absteigend</option>
            </select>
          </label>
        </div>
        <p v-if="unmatchedStepCount" class="muted">{{ unmatchedStepCount }} Workout-Schritt(e) ohne zugeordnete Ausführungsrunde werden nicht als ausgeführt dargestellt.</p>
        <div class="table-wrap" role="region" aria-label="Workout-Intervalltabelle; horizontal scrollbar auf kleinen Bildschirmen" tabindex="0">
          <table>
            <thead><tr><th>Nr.</th><th>Trainingsphase</th><th>Wiederholung</th><th>Distanz</th><th>Dauer</th><th>Ø Pace</th><th>Ø HF</th><th>Trainingsziel</th></tr></thead>
            <tbody><tr v-for="interval in sortedIntervalRows" :key="interval.id"
              :data-interval-id="interval.id" :class="{ selected: selectedIntervalId === interval.id }"
              :aria-selected="selectedIntervalId === interval.id" tabindex="0"
              @click="selectInterval(interval.id)" @keydown.enter.prevent="selectInterval(interval.id)"
              @keydown.space.prevent="selectInterval(interval.id)">
              <td>{{ interval.executionOrder + 1 }}</td>
              <td>{{ interval.phaseName }}</td>
              <td>{{ interval.repetitionNumber === null ? '–' : `${interval.repetitionNumber}${interval.repeatBlockCount === null ? '' : ` von ${interval.repeatBlockCount}`}` }}</td>
              <td>{{ distance(interval.distanceMeters) }}</td>
              <td>{{ formatWorkoutDuration(interval.durationSeconds) }}</td>
              <td>{{ formatPace(interval.averagePaceSecondsPerKm) }}</td>
              <td>{{ bpm(interval.averageHeartRate) }}</td>
              <td>{{ formatWorkoutTarget(interval.target) ?? '–' }}</td>
            </tr></tbody>
          </table>
        </div>
        <button type="button" class="reset-zoom" aria-label="Gesamtes Training anzeigen" @click="resetWorkoutSelection">
          Gesamtes Training anzeigen
        </button>
      </section>

      <section v-if="detail.pauses?.length" class="detail-panel" aria-labelledby="pauses-heading" data-testid="timer-pauses">
        <h2 id="pauses-heading">Timer-Pausen</h2>
        <ul><li v-for="(pause, index) in detail.pauses" :key="index">{{ elapsedClock(pause.startElapsedSeconds) }}–{{ elapsedClock(pause.endElapsedSeconds) }}</li></ul>
      </section>

      <section class="detail-panel" aria-labelledby="laps-heading" data-testid="laps">
        <h2 id="laps-heading">Runden</h2>
        <p v-if="!laps.length">Für diesen Lauf sind keine Runden oder zuverlässig ableitbaren Kilometer-Splits vorhanden.</p>
        <div v-else class="table-wrap" role="region" aria-label="Rundentabelle; horizontal scrollbar auf kleinen Bildschirmen" tabindex="0">
          <table>
            <thead><tr><th>Runde</th><th>Distanz</th><th>Dauer</th><th>Ø Pace</th><th>Ø HF</th><th>Höhenmeter +/−</th><th>Ø Kadenz</th></tr></thead>
            <tbody><tr v-for="lap in laps" :key="lap.lapNumber">
              <td>{{ lap.lapNumber }} <small v-if="lap.source === 'derived'">(abgeleitet)</small></td>
              <td>{{ distance(lap.distanceMeters) }}</td><td>{{ duration(lap.durationSeconds) }}</td>
              <td>{{ formatPace(lapPaceSecondsPerKm(lap)) }}</td>
              <td>{{ bpm(lap.averageHeartRate) }}</td><td>{{ meters(lap.ascentMeters) }} / {{ meters(lap.descentMeters) }}</td><td>{{ displayCadence(lap.averageCadence) }}</td>
            </tr></tbody>
          </table>
        </div>
      </section>

      <ActivityStatistics :detail="detail" />
      <TrainingSummaryExport v-if="!pdfDetail" :detail="detail" />
    </template>
  </section>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { connect, init, use as echartsUse, type ECharts } from 'echarts/core'
import { LineChart } from 'echarts/charts'
import { DataZoomComponent, GridComponent, MarkAreaComponent, MarkLineComponent, TitleComponent, TooltipComponent } from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'
import { getActivity, type ActivityDetail } from '../api'
import { activityAscentMeters, activityPaceSpeed, chartSeries, displayCadence, formatDuration, formatPace, garminEffortLabel, garminFeelIcon, garminFeelLabel, lapPaceSecondsPerKm, lapRows, paceAxis, recordStatistics } from '../activityDetail'
import { createWorkoutIntervals, formatWorkoutDuration, formatWorkoutTarget, normalizeWorkoutTarget, sortWorkoutIntervals, workoutLegend as getWorkoutLegend, workoutPhaseAreas, workoutTargetMarks, workoutTooltipLabel, workoutZoomExtent, type WorkoutDirection, type WorkoutMetric, type WorkoutSort } from '../workoutIntervals'
import ActivityStatistics from '../components/ActivityStatistics.vue'
import MetricCard from '../components/MetricCard.vue'
import TrainingSummaryExport from '../components/TrainingSummaryExport.vue'
import { useTheme } from '../theme'
import type { VisualExportFormat } from '../visualExport'

echartsUse([LineChart, DataZoomComponent, GridComponent, MarkAreaComponent, MarkLineComponent, TitleComponent, TooltipComponent, CanvasRenderer])

const props = defineProps<{ pdfDetail?: ActivityDetail; pdfSort?: WorkoutSort; pdfDirection?: WorkoutDirection }>()
const { resolvedTheme } = useTheme()
const currentRoute = props.pdfDetail ? null : useRoute()
const detail = ref<ActivityDetail | null>(null)
const loading = ref(true)
const error = ref<string | null>(null)
const detailElement = ref<HTMLElement | null>(null)
const exportMenu = ref<HTMLDetailsElement | null>(null)
const exporting = ref(false)
const exportError = ref('')
const mapElement = ref<HTMLElement | null>(null)
const paceElement = ref<HTMLElement | null>(null)
const heartElement = ref<HTMLElement | null>(null)
const elevationElement = ref<HTMLElement | null>(null)
const cadenceElement = ref<HTMLElement | null>(null)
const stepLengthElement = ref<HTMLElement | null>(null)
const verticalOscillationElement = ref<HTMLElement | null>(null)
const verticalRatioElement = ref<HTMLElement | null>(null)
const groundContactTimeElement = ref<HTMLElement | null>(null)
const groundContactBalanceElement = ref<HTMLElement | null>(null)
const temperatureElement = ref<HTMLElement | null>(null)
const powerElement = ref<HTMLElement | null>(null)
const intervalSort = ref<WorkoutSort>(props.pdfSort ?? 'execution')
const intervalDirection = ref<WorkoutDirection>(props.pdfDirection ?? 'asc')
const selectedIntervalId = ref<string | null>(null)
let map: ReturnType<typeof L.map> | null = null
let chartInstances: ECharts[] = []
const chartMetrics = new WeakMap<ECharts, WorkoutMetric | null>()
let exportCharts: ((element: HTMLElement) => ECharts)[] = []
let chartResizeObserver: ResizeObserver | null = null
let requestId = 0

const routePoints = computed(() => (detail.value?.records ?? []).filter((record) => record.latitude !== null && record.longitude !== null))
const routeCoords = computed(() => routePoints.value.map((point) => [Number(point.latitude), Number(point.longitude)] as [number, number]))
const routeVisible = computed(() => routeCoords.value.length >= 2)
const routePointsForMap = computed(() => routeVisible.value ? routeCoords.value : [])
const charts = computed(() => chartSeries(detail.value?.records ?? []))
const laps = computed(() => lapRows(detail.value?.laps ?? [], detail.value?.records ?? []))
const workoutData = computed(() => createWorkoutIntervals(detail.value?.workoutSteps ?? [], detail.value?.laps ?? []))
const intervalRows = computed(() => workoutData.value.intervals)
const sortedIntervalRows = computed(() => sortWorkoutIntervals(intervalRows.value, intervalSort.value, intervalDirection.value))
const unmatchedStepCount = computed(() => workoutData.value.unmatchedStepCount)
const workoutLegend = computed(() => getWorkoutLegend(intervalRows.value))
const intervalAreas = computed(() => workoutPhaseAreas(intervalRows.value, charts.value.coordinate === 'distance' ? 'distance' : 'time'))
const chartAxis = computed(() => charts.value.coordinate === 'distance' ? 'distance' as const : 'time' as const)
const chartDomain = computed(() => {
  const values = (detail.value?.records ?? []).map((record) =>
    chartAxis.value === 'distance' ? record.distanceMeters : record.elapsedSeconds)
    .filter((value): value is number => value !== null && Number.isFinite(value))
  return values.length ? values.reduce((domain, value) => ({
    start: Math.min(domain.start, value),
    end: Math.max(domain.end, value),
  }), { start: values[0], end: values[0] }) : null
})
const selectedInterval = computed(() => intervalRows.value.find(({ id }) => id === selectedIntervalId.value) ?? null)
const hasChartTargets = computed(() => intervalRows.value.some((interval) => {
  const target = normalizeWorkoutTarget(interval.target)
  return target?.metric !== null && target?.metric !== undefined && (target.low !== null || target.high !== null)
}))
const intervalAt = (x: number) => [...intervalRows.value].reverse().find((interval) => {
  const start = charts.value.coordinate === 'distance' ? interval.startDistanceMeters : interval.startElapsedSeconds
  const end = charts.value.coordinate === 'distance' ? interval.endDistanceMeters : interval.endElapsedSeconds
  return start !== null && end !== null && x >= start && x <= end
})
const paceSpeed = computed(() => detail.value ? activityPaceSpeed(detail.value) : { averageSpeedMetersPerSecond: null, movingSpeedMetersPerSecond: null, maximumSpeedMetersPerSecond: null, averagePaceSecondsPerKm: null, movingPaceSecondsPerKm: null, bestPaceSecondsPerKm: null })
const paceForRun = computed(() => {
  return formatPace(paceSpeed.value.averagePaceSecondsPerKm)
})
const garminMetricsPresent = computed(() => Object.values(detail.value?.garminTrainingMetrics ?? {}).some((value) => value !== null))
const selfAssessmentPresent = computed(() => detail.value?.selfAssessment?.feel != null || detail.value?.selfAssessment?.perceivedEffort != null)
const feelLabel = garminFeelLabel
const feelIcon = garminFeelIcon
const effortLabel = garminEffortLabel
const hasValues = (series: [number, number | null][]) => series.some(([, value]) => value !== null)
const chartReferences = computed(() => {
  const current = detail.value
  const empty = { pace: [], heartRate: [], cadence: [], stepLength: [], verticalOscillation: [], verticalRatio: [], groundContactTime: [], groundContactBalance: [], temperature: [] }
  if (!current) return empty
  const dynamics = recordStatistics(current.records)
  const averageLine = (value: number | null) =>
    value !== null && Number.isFinite(value) ? [{ name: 'Durchschnitt', value }] : []
  const balanceAverage = averageLine(dynamics.averageGroundContactBalancePercent)
  const balance = hasValues(charts.value.groundContactBalance)
    ? balanceAverage[0]?.value === 50
      ? [{ name: 'Durchschnitt · 50/50', value: 50 }]
      : [...balanceAverage, { name: '50/50', value: 50 }]
    : []
  return {
    pace: hasValues(charts.value.pace) ? averageLine(paceSpeed.value.averagePaceSecondsPerKm) : [],
    heartRate: hasValues(charts.value.heartRate) ? averageLine(current.activity.averageHeartRate) : [],
    cadence: hasValues(charts.value.cadence) && current.averageCadence !== null && Number.isFinite(current.averageCadence)
      ? averageLine(current.averageCadence * 2) : [],
    stepLength: hasValues(charts.value.stepLength) ? averageLine(dynamics.averageStepLengthMeters) : [],
    verticalOscillation: hasValues(charts.value.verticalOscillation) ? averageLine(dynamics.averageVerticalOscillationCentimeters) : [],
    verticalRatio: hasValues(charts.value.verticalRatio) ? averageLine(dynamics.averageVerticalRatioPercent) : [],
    groundContactTime: hasValues(charts.value.groundContactTime) ? averageLine(dynamics.averageGroundContactTimeMilliseconds) : [],
    groundContactBalance: balance,
    temperature: hasValues(charts.value.temperature) ? averageLine(dynamics.averageTemperatureCelsius) : [],
  }
})
const hasChartReferences = computed(() => Object.values(chartReferences.value).some((references) => references.length > 0))
const hasAverageReference = computed(() => Object.values(chartReferences.value).some((references) =>
  references.some(({ name }) => name.includes('Durchschnitt'))))
const hasBalanceReference = computed(() => chartReferences.value.groundContactBalance.some(({ name }) => name.includes('50/50')))

function selectInterval(id: string, scrollIntoView = false) {
  const interval = intervalRows.value.find(({ id: intervalId }) => intervalId === id)
  if (!interval) return
  selectedIntervalId.value = id
  const extent = chartDomain.value ? workoutZoomExtent(interval, chartAxis.value, chartDomain.value) : null
  if (extent) chartInstances.forEach((chart) => chart.dispatchAction({ type: 'dataZoom', startValue: extent.start, endValue: extent.end }))
  updateChartHighlights()
  if (scrollIntoView) void nextTick(() => {
    const row = document.querySelector<HTMLElement>(`[data-interval-id="${id}"]`)
    if (!row) return
    const bounds = row.getBoundingClientRect()
    if (bounds.top < 0 || bounds.bottom > window.innerHeight) row.scrollIntoView({ block: 'nearest' })
  })
}

function resetWorkoutSelection() {
  selectedIntervalId.value = null
  if (chartDomain.value) chartInstances.forEach((chart) => chart.dispatchAction({
    type: 'dataZoom', startValue: chartDomain.value!.start, endValue: chartDomain.value!.end,
  }))
  updateChartHighlights()
}

function targetMarkAreas(metric: WorkoutMetric | null, includeSelection = true) {
  const areas: Array<unknown> = intervalAreas.value.map(({ start, end, color }) =>
    [{ xAxis: start, itemStyle: { color } }, { xAxis: end }])
  if (metric) workoutTargetMarks(intervalRows.value, chartAxis.value, metric)
    .filter(({ low, high }) => low !== high)
    .forEach(({ start, end, low, high }) => areas.push([
      { xAxis: start, yAxis: low, itemStyle: { color: 'rgba(107, 114, 128, 0.10)' } },
      { xAxis: end, yAxis: high },
    ]))
  const selected = includeSelection ? selectedInterval.value : null
  if (selected) {
    const start = chartAxis.value === 'distance' ? selected.startDistanceMeters : selected.startElapsedSeconds
    const end = chartAxis.value === 'distance' ? selected.endDistanceMeters : selected.endElapsedSeconds
    if (start !== null && end !== null) areas.push([
      { xAxis: start, yAxis: 'min', itemStyle: { color: 'rgba(37, 99, 235, 0.10)' } },
      { xAxis: end, yAxis: 'max' },
    ])
  }
  return areas
}

function targetMarkLines(metric: WorkoutMetric | null) {
  if (!metric) return []
  return workoutTargetMarks(intervalRows.value, chartAxis.value, metric).flatMap(({ start, end, low, high }) =>
    [...new Set([low, high])].map((value) => [
      { coord: [start, value] },
      { coord: [end, value] },
    ]))
}

function updateChartHighlights() {
  chartInstances.forEach((chart) => {
    chart.setOption({ series: [{ markArea: { data: targetMarkAreas(chartMetrics.get(chart) ?? null) } }] })
  })
}

const distance = (meters: number | null) => meters === null ? '–' : `${(meters / 1000).toFixed(2)} km`
const duration = formatDuration
const meters = (value: number | null) => value === null ? '–' : `${Math.round(value)} m`
const bpm = (value: number | null) => value === null ? '–' : `${value} bpm`
const garminValue = (value: number) => new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1 }).format(value)
const date = (value: string) => new Intl.DateTimeFormat(undefined, { dateStyle: 'full', timeStyle: 'short' }).format(new Date(value))

function updateChartTheme() {
  const styles = getComputedStyle(document.documentElement)
  const label = styles.getPropertyValue('--color-chart-label').trim()
  const grid = styles.getPropertyValue('--color-chart-grid').trim()
  chartInstances.forEach((chart) => chart.setOption({
    textStyle: { color: label },
    title: { textStyle: { color: label } },
    xAxis: { axisLabel: { color: label }, splitLine: { lineStyle: { color: grid } } },
    yAxis: { axisLabel: { color: label }, splitLine: { lineStyle: { color: grid } } },
    tooltip: { backgroundColor: styles.getPropertyValue('--color-surface').trim(), borderColor: styles.getPropertyValue('--color-border').trim(), textStyle: { color: styles.getPropertyValue('--color-text').trim() } },
  }))
}
const elapsedClock = (seconds: number) => formatDuration(Math.max(0, seconds))

async function downloadActivity(format: VisualExportFormat) {
  if (exporting.value || !detailElement.value || !detail.value) return
  const currentRequest = requestId
  exporting.value = true
  exportError.value = ''
  try {
    const { download, downloadPng, trainingFilename } = await import('../visualExport')
    if (currentRequest !== requestId || !detailElement.value || !detail.value) return
    const { id, startTime, distanceMeters } = detail.value.activity
    if (format === 'pdf') {
      const query = new URLSearchParams({
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        sort: intervalSort.value, direction: intervalDirection.value,
      })
      const response = await fetch(`/api/activities/${id}/pdf?${query}`, {
        method: 'POST', headers: { 'X-Pacebase-PDF': '1' }, signal: AbortSignal.timeout(45_000),
      })
      const filename = response.headers.get('Content-Disposition')?.match(/^attachment; filename="(training_\d{4}-\d{2}-\d{2}_\d+km\.pdf)"$/)?.[1]
      if (!response.ok || !filename) throw new Error('PDF download failed')
      const pdf = await response.blob()
      if (currentRequest === requestId) download(filename, pdf)
    } else {
      await downloadPng(trainingFilename(startTime, distanceMeters), detailElement.value,
        exportCharts, exportTrainingDetails(), () => currentRequest === requestId)
    }
    if (currentRequest === requestId && exportMenu.value) {
      exportMenu.value.open = false
      exportMenu.value.querySelector('summary')?.focus()
    }
  } catch {
    if (currentRequest === requestId) {
      exportError.value = 'Der Export konnte nicht erstellt werden. Bitte versuche es erneut.'
    }
  } finally {
    exporting.value = false
  }
}

function exportTrainingDetails() {
  return { steps: detail.value?.workoutSteps ?? [], intervals: sortedIntervalRows.value, laps: laps.value }
}

async function loadActivity(id?: string) {
  const currentRequest = ++requestId
  disposeVisuals()
  selectedIntervalId.value = null
  loading.value = true
  error.value = null
  exportError.value = ''
  try {
    const activity = props.pdfDetail ?? await getActivity(id!)
    if (currentRequest !== requestId) return
    detail.value = activity
    loading.value = false
    await nextTick()
    if (currentRequest !== requestId) return
    if (!props.pdfDetail && routePointsForMap.value.length >= 2 && mapElement.value) {
      map = L.map(mapElement.value).fitBounds(routePointsForMap.value, { padding: [20, 20] })
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' }).addTo(map)
      L.polyline(routePointsForMap.value, { color: '#2563eb', weight: 4 }).addTo(map)
      L.marker(routePointsForMap.value[0]).addTo(map).bindTooltip('Start')
      L.marker(routePointsForMap.value.at(-1)!).addTo(map).bindTooltip('Ziel')
    }
    if (charts.value.pace.length) {
      if (paceElement.value) addChart(paceElement.value, 'Pace', charts.value.pace, 'min/km', 'pace', true, chartReferences.value.pace)
      if (heartElement.value) addChart(heartElement.value, 'Herzfrequenz', charts.value.heartRate, 'bpm', 'heartRate', false, chartReferences.value.heartRate)
      if (elevationElement.value) addChart(elevationElement.value, 'Höhenprofil', charts.value.elevation, 'm')
      if (cadenceElement.value) addChart(cadenceElement.value, 'Kadenz', charts.value.cadence.map(([x, value]) => [x, value === null ? null : value * 2]), 'steps/min', 'cadence', false, chartReferences.value.cadence)
      if (stepLengthElement.value) addChart(stepLengthElement.value, 'Schrittlänge', charts.value.stepLength, 'm', null, false, chartReferences.value.stepLength)
      if (verticalOscillationElement.value) addChart(verticalOscillationElement.value, 'Vertikale Bewegung', charts.value.verticalOscillation, 'cm', null, false, chartReferences.value.verticalOscillation)
      if (verticalRatioElement.value) addChart(verticalRatioElement.value, 'Vertikales Verhältnis', charts.value.verticalRatio, '%', null, false, chartReferences.value.verticalRatio)
      if (groundContactTimeElement.value) addChart(groundContactTimeElement.value, 'Bodenkontaktzeit', charts.value.groundContactTime, 'ms', null, false, chartReferences.value.groundContactTime)
      if (groundContactBalanceElement.value) addChart(groundContactBalanceElement.value, 'Bodenkontaktbalance', charts.value.groundContactBalance, '%', null, false, chartReferences.value.groundContactBalance)
      if (temperatureElement.value) addChart(temperatureElement.value, 'Temperatur', charts.value.temperature, '°C', null, false, chartReferences.value.temperature)
      if (powerElement.value) addChart(powerElement.value, 'Laufleistung', charts.value.power, 'W', 'power')
      if (props.pdfDetail) return
      if (chartInstances.length > 1) connect(chartInstances)
      chartResizeObserver = new ResizeObserver((entries) => {
        const changedElements = new Set(entries.map(({ target }) => target))
        chartInstances.filter((chart) => changedElements.has(chart.getDom())).forEach((chart) => chart.resize())
      })
      chartInstances.forEach((chart) => chartResizeObserver?.observe(chart.getDom()))
    }
  } catch (requestError) {
    if (currentRequest !== requestId) return
    error.value = requestError instanceof Error ? requestError.message : 'Laufdetails konnten nicht geladen werden.'
  } finally {
    if (currentRequest === requestId) loading.value = false
  }
}

function addChart(
  element: HTMLElement, name: string, data: [number, number | null][], unit: string,
  metric: WorkoutMetric | null = null, inverse = false, references: Array<{ name: string; value: number }> = [],
) {
  exportCharts.push((target) => makeChart(target, name, data, unit, metric, inverse, references, true))
  if (!props.pdfDetail) chartInstances.push(makeChart(element, name, data, unit, metric, inverse, references, false))
}

function makeChart(
  element: HTMLElement,
  name: string,
  data: [number, number | null][],
  unit: string,
  metric: WorkoutMetric | null,
  inverse: boolean,
  references: Array<{ name: string; value: number }>,
  forExport: boolean,
) {
  const chart = forExport ? init(element, undefined, { devicePixelRatio: 2.5 }) : init(element)
  const coordinate = charts.value.coordinate
  const targetValues = forExport && metric
    ? workoutTargetMarks(intervalRows.value, chartAxis.value, metric).flatMap(({ low, high }) => [low, high])
    : []
  const minimumTarget = targetValues.reduce((min, value) => Math.min(min, value), Infinity)
  const maximumTarget = targetValues.reduce((max, value) => Math.max(max, value), -Infinity)
  try {
    chart.setOption({
      textStyle: { color: getComputedStyle(document.documentElement).getPropertyValue('--color-chart-label').trim() || '#52657b' },
      animation: false,
      title: { text: name, left: 12, top: 8, textStyle: { fontSize: 15, color: getComputedStyle(document.documentElement).getPropertyValue('--color-chart-label').trim() || '#52657b' } },
      grid: forExport ? { left: 72, right: 145, top: 48, bottom: 52 } : { left: 58, right: 20, top: 42, bottom: 32 },
      tooltip: forExport ? undefined : {
        backgroundColor: getComputedStyle(document.documentElement).getPropertyValue('--color-surface').trim(),
        borderColor: getComputedStyle(document.documentElement).getPropertyValue('--color-border').trim(),
        textStyle: { color: getComputedStyle(document.documentElement).getPropertyValue('--color-text').trim() },
        trigger: 'axis', axisPointer: { type: 'cross' },
        formatter: (items: Array<{ data: [number, number | null] }>) => {
          const [x, y] = items[0].data
          const interval = intervalAt(x)
          const phase = interval ? workoutTooltipLabel(interval) : null
          const target = interval ? normalizeWorkoutTarget(interval.target) : null
          let targetLabel = target?.label ?? null
          if (target?.metric === 'pace' && target.low !== null && target.high !== null) {
            const low = formatPace(target.low).replace(' min/km', '')
            const high = formatPace(target.high).replace(' min/km', '')
            targetLabel = low === high ? `${low} min/km` : `${low}–${high} min/km`
          } else if (targetLabel?.includes(': ')) {
            targetLabel = targetLabel.slice(targetLabel.indexOf(': ') + 2)
          }
          const actual = y === null ? '–' : unit === 'min/km' ? formatPace(y) : `${y} ${unit}`
          const referenceText = references.map(({ name: label, value }) => {
            const formatted = unit === 'min/km' ? formatPace(value) : `${new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1 }).format(value)} ${unit}`
            return `<br>Referenz: ${label.includes('Durchschnitt') ? `Ø ${name}: ${formatted}${label.includes('50/50') ? ' · 50/50' : ''}` : `${label}: ${formatted}`}`
          }).join('')
          const position = coordinate === 'distance' ? `${(x / 1000).toFixed(2)} km` : elapsedClock(x)
          const phaseText = phase ? `<br>${escapeTooltipText(phase)}` : ''
          const targetText = target && target.metric === metric && targetLabel ? `<br>Ziel: ${escapeTooltipText(targetLabel)}` : ''
          return `${position}${phaseText}<br>Ist: ${actual} (${name})${targetText}${referenceText}`
        },
      },
      xAxis: {
        type: 'value', name: charts.value.axisName,
        ...(forExport ? { nameLocation: 'middle', nameGap: 31 } : {}),
        axisLabel: { color: getComputedStyle(document.documentElement).getPropertyValue('--color-chart-label').trim() || '#52657b', formatter: (value: number) => coordinate === 'distance' ? (value / 1000).toFixed(1) : elapsedClock(value) },
        splitLine: { lineStyle: { color: getComputedStyle(document.documentElement).getPropertyValue('--color-chart-grid').trim() || '#dde5ed' } },
      },
      yAxis: {
        type: 'value', name: unit, inverse, scale: true,
        ...(forExport ? { nameLocation: 'middle', nameGap: 52 } : {}),
        axisLabel: { color: getComputedStyle(document.documentElement).getPropertyValue('--color-chart-label').trim() || '#52657b', formatter: (value: number) => unit === 'min/km'
          ? (forExport ? paceAxis(value).replace(' min/km', '') : paceAxis(value)) : value },
        splitLine: { lineStyle: { color: getComputedStyle(document.documentElement).getPropertyValue('--color-chart-grid').trim() || '#dde5ed' } },
        ...(targetValues.length ? {
          min: ({ min, max }: { min: number; max: number }) =>
            Math.min(min, minimumTarget) - Math.max(1, (Math.max(max, maximumTarget) - Math.min(min, minimumTarget)) * .05),
          max: ({ min, max }: { min: number; max: number }) =>
            Math.max(max, maximumTarget) + Math.max(1, (Math.max(max, maximumTarget) - Math.min(min, minimumTarget)) * .05),
        } : {}),
      },
      dataZoom: forExport ? [] : [{ type: 'inside', xAxisIndex: 0 }, { type: 'slider', xAxisIndex: 0, height: 16, bottom: 4 }],
      series: [{
        type: 'line', name, data, sampling: 'lttb', showSymbol: false, connectNulls: false, smooth: false, lineStyle: { width: 2 },
        markArea: { silent: true, itemStyle: { opacity: 1 }, data: targetMarkAreas(metric, !forExport) },
        markLine: {
          silent: true, symbol: 'none',
          lineStyle: { color: '#6B7280', type: 'dashed', width: 1 },
          data: [
            ...references.map(({ name, value }) => ({
              name,
              yAxis: value,
              label: { formatter: name },
              lineStyle: { color: name.includes('50/50') ? '#6B7280' : '#2563eb', type: name.includes('50/50') ? 'dotted' : 'dashed' },
            })),
            ...targetMarkLines(metric),
          ],
        },
      }],
    })
  } catch (error) {
    chart.dispose()
    throw error
  }
  if (forExport) return chart
  chartMetrics.set(chart, metric)
  chart.getZr().on('click', (event) => {
    if (!chart.containPixel({ gridIndex: 0 }, [event.offsetX, event.offsetY])) return
    const [x] = chart.convertFromPixel({ gridIndex: 0 }, [event.offsetX, event.offsetY]) as number[]
    if (Number.isFinite(x)) {
      const interval = intervalAt(x)
      if (interval) selectInterval(interval.id, true)
    }
  })
  return chart
}

function escapeTooltipText(value: string) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

function disposeVisuals() {
  chartResizeObserver?.disconnect()
  chartResizeObserver = null
  map?.remove()
  map = null
  chartInstances.forEach((chart) => chart.dispose())
  chartInstances = []
  exportCharts = []
}

onMounted(async () => {
  if (currentRoute) {
    await loadActivity(String(currentRoute.params.id))
    return
  }
  try {
    await loadActivity()
    if (error.value || !detailElement.value) throw new Error('PDF view unavailable')
    const { createExportPages } = await import('../visualExport')
    const { host } = createExportPages(detailElement.value, exportCharts, exportTrainingDetails(), 100)
    await Promise.all(Array.from(host.querySelectorAll('img'), (image) => image.decode()))
    disposeVisuals()
    document.getElementById('app')?.remove()
    document.documentElement.dataset.pdf = 'ready'
  } catch {
    document.documentElement.dataset.pdf = 'failed'
  }
})
if (currentRoute) watch(() => currentRoute.params.id, (id) => id && loadActivity(String(id)))
watch(resolvedTheme, updateChartTheme)
onUnmounted(() => { requestId++; disposeVisuals() })
</script>

<style scoped>
.detail { display: grid; gap: 1.5rem; min-width: 0; }
.back-link { min-height: 44px; display: inline-flex; align-items: center; width: fit-content; }
.detail-heading { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: start; gap: .75rem; }
.detail-heading h1 { margin: 0; color: var(--color-ink); font-size: clamp(1.5rem, 3vw, 2rem); line-height: 1.2; }
.visual-download { display: grid; justify-items: end; }
.visual-download summary, .download-options button { box-sizing: border-box; min-height: 44px; padding: .625rem .75rem; border: 1px solid var(--color-border); border-radius: var(--radius-control); background: var(--color-surface); color: var(--color-ink); font: inherit; cursor: pointer; }
.visual-download summary { width: fit-content; margin-inline-start: auto; }
.download-options { display: grid; gap: .4rem; width: min(15rem, calc(100vw - 3rem)); margin-top: .4rem; padding: .5rem; background: var(--color-surface); border: 1px solid var(--color-border); border-radius: var(--radius-control); }
.download-options button:disabled { cursor: wait; }
@media (max-width: 480px) { .visual-download summary { margin-inline-start: 0; } }
.activity-summary { margin: .5rem 0 0; color: var(--color-muted); }
.activity-summary strong { color: var(--color-ink); font-size: 1.125rem; }
.metrics { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: .75rem; margin: 0; }
.detail-panel { min-width: 0; padding: 1.25rem; background: var(--color-surface); border: 1px solid var(--color-border); border-radius: var(--radius-card); }
.detail-panel h2 { margin: 0 0 1rem; color: var(--color-ink); font-size: 1.125rem; }
.map { width: 100%; min-height: 24rem; border-radius: var(--radius-control); }
.charts { display: grid; grid-template-columns: 1fr; gap: 1rem; }
.phase-legend { display: flex; flex-wrap: wrap; gap: .5rem 1rem; list-style: none; margin: 0 0 1rem; padding: 0; }
.phase-legend li { display: inline-flex; align-items: center; gap: .4rem; color: var(--color-muted); font-size: .875rem; }
.phase-legend span { width: .9rem; height: .9rem; border: 1px solid var(--color-border); border-radius: 2px; }
.phase-legend .target-legend span { background: rgba(107, 114, 128, .1); border: 1px dashed #6b7280; }
.phase-legend .average-legend span { height: 0; border: 0; border-top: 2px dashed #2563eb; }
.phase-legend .balance-legend span { height: 0; border: 0; border-top: 2px dotted #6b7280; }
.chart { width: 100%; min-width: 0; height: 17rem; }
.sort-controls { display: flex; flex-wrap: wrap; gap: .75rem; margin-bottom: 1rem; }
.sort-controls label { display: grid; gap: .25rem; color: var(--color-muted); font-size: .875rem; }
.sort-controls select { min-height: 2.75rem; max-width: 100%; padding: .5rem; border: 1px solid var(--color-border); border-radius: var(--radius-control); background: var(--color-surface); color: var(--color-ink); }
.reset-zoom { min-height: 2.75rem; margin-top: 1rem; padding: .5rem .75rem; border: 1px solid var(--color-border); border-radius: var(--radius-control); background: var(--color-surface); color: var(--color-ink); cursor: pointer; }
tbody tr { cursor: pointer; }
tbody tr:hover, tbody tr:focus-visible { background: var(--color-info-subtle); outline: 2px solid var(--color-info); outline-offset: -2px; }
tbody tr.selected { background: var(--color-row-selected); }
.muted { color: var(--color-muted); }
.table-wrap { max-width: 100%; overflow-x: auto; }
table { width: 100%; border-collapse: collapse; }
th, td { padding: .75rem; text-align: left; border-bottom: 1px solid var(--color-border); white-space: nowrap; }
th { color: var(--color-muted); font-size: .8125rem; }
@media (min-width: 1024px) { .metrics { grid-template-columns: repeat(7, minmax(0, 1fr)); } }
@media (max-width: 767px) {
  .metrics { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .detail-panel { padding: 1rem; }
  .map { min-height: 18rem; }
  .chart { height: 15rem; }
}
</style>

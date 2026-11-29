<template>
  <details class="detail-panel statistics-panel" aria-label="Alle Statistiken" data-testid="activity-statistics">
    <summary>Alle Statistiken</summary>
    <div class="statistics-grid">
      <section v-for="group in groups" :key="group.label" class="statistics-group">
        <h3>{{ group.label }}</h3>
        <dl>
          <div v-for="row in group.rows" :key="row.label">
            <dt>{{ row.label }}</dt>
            <dd>{{ row.value }}</dd>
          </div>
        </dl>
      </section>
    </div>
  </details>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import type { ActivityDetail } from '../api'
import { activityAscentMeters, activityPaceSpeed, descendedMeters, formatDuration, formatPace, recordExtrema, recordStatistics } from '../activityDetail'

const props = defineProps<{ detail: ActivityDetail }>()
const number = (value: number, digits = 1) => new Intl.NumberFormat('de-DE', { maximumFractionDigits: digits }).format(value)
const rows = (...entries: Array<[string, string | null]>) =>
  entries.flatMap(([label, value]) => value === null ? [] : [{ label, value }])
const value = (label: string, input: number | null, format: (input: number) => string) =>
  input !== null && Number.isFinite(input) ? [label, format(input)] as [string, string] : [label, null] as [string, null]
const distance = (input: number | null) => input !== null && Number.isFinite(input) ? `${number(input / 1000, 2)} km` : null
const meters = (input: number | null) => input !== null && Number.isFinite(input) ? `${number(input)} m` : null
const kmh = (input: number) => `${number(input * 3.6)} km/h`
const pace = (input: number | null) => input !== null && Number.isFinite(input) && input > 0 ? formatPace(input) : null
const duration = (input: number | null) => input !== null && Number.isFinite(input) && input >= 0 ? formatDuration(input) : null

const groups = computed(() => {
  const detail = props.detail
  const speeds = activityPaceSpeed(detail)
  const records = recordStatistics(detail.records)
  const extrema = recordExtrema(detail.records)
  const ascent = activityAscentMeters(detail)
  const descent = detail.laps.length && detail.laps.every((lap) => lap.descentMeters !== null && Number.isFinite(lap.descentMeters))
    ? detail.laps.reduce((sum, lap) => sum + lap.descentMeters!, 0)
    : descendedMeters(detail.records)
  const pauses = detail.pauses?.length
    ? detail.pauses.map(({ startElapsedSeconds, endElapsedSeconds }) =>
      `${formatDuration(startElapsedSeconds)}–${formatDuration(endElapsedSeconds)}`).join(' · ')
    : null
  const cadence = detail.averageCadence !== null && Number.isFinite(detail.averageCadence)
    ? `${number(detail.averageCadence * 2)} spm`
    : null
  const maxCadence = extrema.maximumCadenceStepsPerMinute === null
    ? null
    : `${number(extrema.maximumCadenceStepsPerMinute)} spm`
  const garmin = detail.garminTrainingMetrics
  const groups = [
    {
      label: 'Zeit und Distanz',
      rows: rows(
        value('Distanz', detail.activity.distanceMeters, (input) => distance(input)!),
        value('Gesamtzeit', detail.activity.elapsedSeconds, (input) => formatDuration(input)),
        value('Bewegungszeit', detail.movingSeconds, (input) => formatDuration(input)),
        ['Timer-Pausen', pauses],
      ),
    },
    {
      label: 'Pace und Geschwindigkeit',
      rows: rows(
        value('Durchschnittspace', speeds.averagePaceSecondsPerKm, (input) => formatPace(input)),
        value('Bewegungspace', speeds.movingPaceSecondsPerKm, (input) => formatPace(input)),
        value('Beste Pace (aus Records)', speeds.bestPaceSecondsPerKm, (input) => formatPace(input)),
        value('Durchschnittsgeschwindigkeit', speeds.averageSpeedMetersPerSecond, kmh),
        value('Bewegungsgeschwindigkeit', speeds.movingSpeedMetersPerSecond, kmh),
        value('Maximalgeschwindigkeit (aus Records)', speeds.maximumSpeedMetersPerSecond, kmh),
      ),
    },
    {
      label: 'Herzfrequenz',
      rows: rows(
        value('Durchschnitt', detail.activity.averageHeartRate, (input) => `${number(input)} bpm`),
        value('Maximum', detail.maximumHeartRate, (input) => `${number(input)} bpm`),
      ),
    },
    {
      label: 'Training Effect',
      rows: rows(
        value('Aerob', garmin.aerobicTrainingEffect, (input) => number(input)),
        value('Anaerob', garmin.anaerobicTrainingEffect, (input) => number(input)),
        value('Trainingsbelastung', garmin.trainingLoad, (input) => number(input)),
      ),
    },
    {
      label: 'Laufeffizienz',
      rows: rows(
        ['Durchschnittliche Kadenz', cadence],
        ['Maximale Kadenz (aus Records)', maxCadence],
        value('Schrittlänge (aus Records)', records.averageStepLengthMeters, (input) => `${number(input, 2)} m`),
        value('Vertikale Bewegung (aus Records)', records.averageVerticalOscillationCentimeters, (input) => `${number(input)} cm`),
        value('Vertikales Verhältnis (aus Records)', records.averageVerticalRatioPercent, (input) => `${number(input)} %`),
        value('Bodenkontaktzeit (aus Records)', records.averageGroundContactTimeMilliseconds, (input) => `${number(input)} ms`),
        value('Bodenkontaktbalance (FIT, aus Records)', records.averageGroundContactBalancePercent, (input) => `${number(input)} %`),
      ),
    },
    {
      label: 'Höhe',
      rows: rows(
        value('Anstieg', ascent, (input) => meters(input)!),
        value('Abstieg', descent, (input) => meters(input)!),
        value('Minimum (aus Records)', extrema.minimumAltitudeMeters, (input) => meters(input)!),
        value('Maximum (aus Records)', extrema.maximumAltitudeMeters, (input) => meters(input)!),
      ),
    },
    {
      label: 'Kalorien und Flüssigkeit',
      rows: rows(value('Gesamtkalorien', detail.calories, (input) => `${number(input, 0)} kcal`)),
    },
    {
      label: 'Temperatur',
      rows: rows(
        value('Durchschnitt (aus Records)', records.averageTemperatureCelsius, (input) => `${number(input)} °C`),
        value('Minimum (aus Records)', records.minimumTemperatureCelsius, (input) => `${number(input)} °C`),
        value('Maximum (aus Records)', records.maximumTemperatureCelsius, (input) => `${number(input)} °C`),
      ),
    },
  ]
  return groups.filter((group) => group.rows.length > 0)
})
</script>

<style scoped>
.statistics-panel > summary {
  min-height: 44px;
  display: flex;
  align-items: center;
  cursor: pointer;
  font-weight: 700;
}
.statistics-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 18rem), 1fr));
  gap: 1rem;
  padding-top: 1rem;
}
.statistics-group { min-width: 0; }
.statistics-group h3 { margin: 0 0 .5rem; font-size: 1rem; }
.statistics-group dl { display: grid; gap: .375rem; margin: 0; }
.statistics-group dl > div { display: flex; justify-content: space-between; gap: 1rem; }
.statistics-group dt { color: var(--color-muted); overflow-wrap: anywhere; }
.statistics-group dd { margin: 0; text-align: right; font-weight: 600; font-variant-numeric: tabular-nums; }
</style>

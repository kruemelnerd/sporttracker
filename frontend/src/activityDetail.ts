import type { ActivityDetail, ActivityRecord, Lap } from './api'

const MAX_CHART_PACE_SECONDS_PER_KM = 17 * 60

export function formatDuration(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) return '–'
  const total = Math.round(seconds)
  return `${String(Math.floor(total / 3600)).padStart(2, '0')}:${String(Math.floor(total / 60) % 60).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
}

export type RecordStatistics = {
  averageStepLengthMeters: number | null
  averageVerticalOscillationCentimeters: number | null
  averageVerticalRatioPercent: number | null
  averageGroundContactTimeMilliseconds: number | null
  averageGroundContactBalancePercent: number | null
  averageTemperatureCelsius: number | null
  minimumTemperatureCelsius: number | null
  maximumTemperatureCelsius: number | null
}

export function recordStatistics(records: ActivityRecord[]): RecordStatistics {
  const intervals = records.slice(1).flatMap((record, index) => {
    const previous = records[index]
    const elapsed = record.elapsedSeconds !== null && previous.elapsedSeconds !== null
      ? record.elapsedSeconds - previous.elapsedSeconds
      : null
    return elapsed !== null && Number.isFinite(elapsed) && elapsed > 0
      ? [{ previous, record, elapsed }]
      : []
  })
  const sortedIntervals = intervals.map(({ elapsed }) => elapsed).sort((a, b) => a - b)
  const middle = Math.floor(sortedIntervals.length / 2)
  const medianInterval = sortedIntervals.length
    ? sortedIntervals.length % 2
      ? sortedIntervals[middle]
      : (sortedIntervals[middle - 1] + sortedIntervals[middle]) / 2
    : null
  const average = (metric: keyof Pick<ActivityRecord,
    'stepLengthMeters' | 'verticalOscillationCentimeters' | 'verticalRatioPercent'
    | 'groundContactTimeMilliseconds' | 'groundContactBalancePercent' | 'temperatureCelsius'>): number | null => {
    if (medianInterval === null) return null
    let weightedTotal = 0
    let totalSeconds = 0
    let contributingIntervals = 0
    for (const { previous, record, elapsed } of intervals) {
      const before = previous[metric]
      const after = record[metric]
      if (elapsed > medianInterval * 2
        || typeof before !== 'number' || !Number.isFinite(before)
        || typeof after !== 'number' || !Number.isFinite(after)) continue
      weightedTotal += (before + after) / 2 * elapsed
      totalSeconds += elapsed
      contributingIntervals++
    }
    return contributingIntervals >= 2 ? weightedTotal / totalSeconds : null
  }
  const temperatures = records.map(({ temperatureCelsius }) => temperatureCelsius)
    .filter((value): value is number => typeof value === 'number' && Number.isFinite(value))
  const temperatureRange = temperatures.reduce<[number | null, number | null]>(
    ([minimum, maximum], value) => [
      minimum === null ? value : Math.min(minimum, value),
      maximum === null ? value : Math.max(maximum, value),
    ],
    [null, null],
  )
  return {
    averageStepLengthMeters: average('stepLengthMeters'),
    averageVerticalOscillationCentimeters: average('verticalOscillationCentimeters'),
    averageVerticalRatioPercent: average('verticalRatioPercent'),
    averageGroundContactTimeMilliseconds: average('groundContactTimeMilliseconds'),
    averageGroundContactBalancePercent: average('groundContactBalancePercent'),
    averageTemperatureCelsius: average('temperatureCelsius'),
    minimumTemperatureCelsius: temperatureRange[0],
    maximumTemperatureCelsius: temperatureRange[1],
  }
}

export function formatPace(secondsPerKm: number | null): string {
  if (secondsPerKm === null || !Number.isFinite(secondsPerKm) || secondsPerKm <= 0) return '–'
  const seconds = Math.round(secondsPerKm)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')} min/km`
}

export function activityPaceSpeed(detail: ActivityDetail) {
  const distance = detail.activity.distanceMeters
  const positive = (value: number | null | undefined): value is number =>
    value !== null && value !== undefined && Number.isFinite(value) && value > 0
  const averageSpeedMetersPerSecond = [
    detail.garminActivityMetrics?.averageSpeedMetersPerSecond,
    detail.averageSpeedMetersPerSecond,
    positive(distance) && positive(detail.activity.elapsedSeconds) ? distance / detail.activity.elapsedSeconds : null,
  ].find(positive) ?? null
  const movingSpeed = positive(distance) && positive(detail.movingSeconds)
    ? distance / detail.movingSeconds : null
  const movingSpeedMetersPerSecond = positive(movingSpeed) ? movingSpeed : null
  const speeds = detail.records.map(({ speedMetersPerSecond }) => speedMetersPerSecond)
    .filter((speed): speed is number => speed !== null && Number.isFinite(speed) && speed > 0)
  const maximumSpeedMetersPerSecond = speeds.length ? speeds.reduce((maximum, speed) => Math.max(maximum, speed), 0) : null
  return {
    averageSpeedMetersPerSecond,
    movingSpeedMetersPerSecond,
    maximumSpeedMetersPerSecond,
    averagePaceSecondsPerKm: positive(averageSpeedMetersPerSecond) ? 1000 / averageSpeedMetersPerSecond : null,
    movingPaceSecondsPerKm: positive(movingSpeedMetersPerSecond) ? 1000 / movingSpeedMetersPerSecond : null,
    bestPaceSecondsPerKm: positive(maximumSpeedMetersPerSecond) ? 1000 / maximumSpeedMetersPerSecond : null,
  }
}

export function descendedMeters(records: ActivityRecord[]): number | null {
  let total = 0
  let previous: number | null = null
  let pairs = 0
  for (const record of records) {
    if (record.altitudeMeters === null) { previous = null; continue }
    if (previous !== null) { total += Math.max(0, previous - record.altitudeMeters); pairs++ }
    previous = record.altitudeMeters
  }
  return pairs ? total : null
}

export function activityAscentMeters(detail: Pick<ActivityDetail, 'activity' | 'laps'>): number | null {
  const activityAscent = detail.activity.ascentMeters
  if (activityAscent !== null && Number.isFinite(activityAscent)) return activityAscent
  return detail.laps.length && detail.laps.every((lap) => lap.ascentMeters !== null && Number.isFinite(lap.ascentMeters))
    ? detail.laps.reduce((total, lap) => total + lap.ascentMeters!, 0)
    : null
}

export function recordExtrema(records: ActivityRecord[]) {
  const altitudes = records.map(({ altitudeMeters }) => altitudeMeters).filter((value): value is number => value !== null && Number.isFinite(value))
  const cadences = records.map(({ cadence }) => cadence).filter((value): value is number => value !== null && Number.isFinite(value))
  return {
    minimumAltitudeMeters: altitudes.length ? altitudes.reduce((minimum, value) => Math.min(minimum, value), Number.POSITIVE_INFINITY) : null,
    maximumAltitudeMeters: altitudes.length ? altitudes.reduce((maximum, value) => Math.max(maximum, value), Number.NEGATIVE_INFINITY) : null,
    maximumCadenceStepsPerMinute: cadences.length ? cadences.reduce((maximum, value) => Math.max(maximum, value), 0) * 2 : null,
  }
}

export function paceAxis(value: number): string {
  return formatPace(value)
}

export function displayCadence(value: number | null): string {
  return value === null ? '–' : `${value * 2} steps/min`
}

const GARMIN_FEEL_LABELS: Record<number, string> = { 0: 'Sehr schwach', 25: 'Schwach', 50: 'Normal', 75: 'Gut', 100: 'Stark' }
const GARMIN_FEEL_ICONS: Record<number, string> = { 0: '😫', 25: '😕', 50: '😐', 75: '🙂', 100: '💪' }
const GARMIN_EFFORT_LABELS: Record<number, string> = {
  1: 'Sehr leicht', 2: 'Leicht', 3: 'Mäßig', 4: 'Etwas anstrengend', 5: 'Anstrengend',
  6: 'Anstrengend', 7: 'Sehr anstrengend', 8: 'Sehr anstrengend', 9: 'Sehr anstrengend', 10: 'Maximal',
}
export const garminFeelLabel = (value: number) => GARMIN_FEEL_LABELS[value] ?? ''
export const garminFeelIcon = (value: number) => GARMIN_FEEL_ICONS[value] ?? ''
export const garminEffortLabel = (value: number) => GARMIN_EFFORT_LABELS[value] ?? ''

export function chartSeries(records: ActivityRecord[]) {
  const distanceAxis = records.length > 0
    && records.every((record, index) => record.distanceMeters !== null
      && Number.isFinite(record.distanceMeters)
      && (index === 0 || record.distanceMeters >= records[index - 1].distanceMeters!))
  const coordinate = (record: ActivityRecord) => distanceAxis ? record.distanceMeters : record.elapsedSeconds
  const ordered = records.filter((record) => coordinate(record) !== null && Number.isFinite(coordinate(record)))
  const stride = Math.max(1, Math.ceil(ordered.length / 1500))
  const indices = new Set<number>([0, ordered.length - 1])
  for (let index = 0; index < ordered.length; index += stride) indices.add(index)
  const metrics = ['speedMetersPerSecond', 'heartRate', 'altitudeMeters', 'cadence', 'stepLengthMeters',
    'verticalOscillationCentimeters', 'verticalRatioPercent', 'groundContactTimeMilliseconds',
    'groundContactBalancePercent', 'temperatureCelsius', 'powerWatts'] as const
  for (const metric of metrics) {
    for (let index = 0; index < ordered.length; index++) {
      if ((ordered[index][metric] === null) !== (ordered[index - 1]?.[metric] === null)) indices.add(index)
    }
  }
  const reduced = ordered.filter((_, index) => indices.has(index))
  const pace = ordered.map((record, index) => {
    let secondsPerKm: number | null = null
    if (record.speedMetersPerSecond !== null && Number.isFinite(record.speedMetersPerSecond) && record.speedMetersPerSecond > 0) {
      secondsPerKm = 1000 / record.speedMetersPerSecond
    } else {
      const previous = ordered[index - 1]
      if (previous && record.distanceMeters !== null && previous.distanceMeters !== null && record.elapsedSeconds !== null && previous.elapsedSeconds !== null) {
        const distance = record.distanceMeters - previous.distanceMeters
        const elapsed = record.elapsedSeconds - previous.elapsedSeconds
        if (distance > 0 && elapsed > 0) secondsPerKm = 1000 * elapsed / distance
      }
    }
    return secondsPerKm !== null && Number.isFinite(secondsPerKm) && secondsPerKm <= MAX_CHART_PACE_SECONDS_PER_KM ? secondsPerKm : null
  })
  const reducedPace = [...indices].sort((a, b) => a - b).map((index) => pace[index])
  const points = <K extends typeof metrics[number]>(metric: K) =>
    reduced.map((record) => [coordinate(record)!, record[metric] ?? null] as [number, number | null])
  return {
    coordinate: distanceAxis ? 'distance' as const : 'time' as const,
    axisName: distanceAxis ? 'Distanz (km)' : 'Zeit',
    pace: reduced.map((record, index) => [coordinate(record)!, reducedPace[index]] as [number, number | null]),
    heartRate: points('heartRate'),
    elevation: points('altitudeMeters'),
    cadence: points('cadence'),
    stepLength: points('stepLengthMeters'),
    verticalOscillation: points('verticalOscillationCentimeters'),
    verticalRatio: points('verticalRatioPercent'),
    groundContactTime: points('groundContactTimeMilliseconds'),
    groundContactBalance: points('groundContactBalancePercent'),
    temperature: points('temperatureCelsius'),
    power: points('powerWatts'),
  }
}

export type LapRow = Lap & { source: 'recorded' | 'derived' }

export function lapPaceSecondsPerKm(lap: Pick<Lap, 'distanceMeters' | 'durationSeconds' | 'averageSpeedMetersPerSecond'>): number | null {
  if (lap.averageSpeedMetersPerSecond !== null && Number.isFinite(lap.averageSpeedMetersPerSecond) && lap.averageSpeedMetersPerSecond > 0) return 1000 / lap.averageSpeedMetersPerSecond
  return lap.distanceMeters !== null && lap.durationSeconds !== null && Number.isFinite(lap.distanceMeters) && Number.isFinite(lap.durationSeconds) && lap.distanceMeters > 0 && lap.durationSeconds > 0
    ? 1000 * lap.durationSeconds / lap.distanceMeters
    : null
}

export function lapRows(laps: Lap[], records: ActivityRecord[]): LapRow[] {
  if (laps.length) return laps.map((lap) => ({ ...lap, source: 'recorded' }))
  if (records.length < 2 || records.some((record) => record.distanceMeters === null || record.elapsedSeconds === null)) return []
  const ordered = [...records].sort((a, b) => a.distanceMeters! - b.distanceMeters!)
  if (ordered.some((record, index) => index > 0 && (record.distanceMeters! < ordered[index - 1].distanceMeters! || record.elapsedSeconds! < ordered[index - 1].elapsedSeconds!))) return []
  const rows: LapRow[] = []
  const interpolate = (distance: number) => {
    for (let index = 1; index < ordered.length; index++) {
      const before = ordered[index - 1]
      const after = ordered[index]
      if (distance <= after.distanceMeters!) {
        const fraction = (distance - before.distanceMeters!) / (after.distanceMeters! - before.distanceMeters!)
        return before.elapsedSeconds! + fraction * (after.elapsedSeconds! - before.elapsedSeconds!)
      }
    }
    return ordered.at(-1)!.elapsedSeconds!
  }
  const start = ordered[0].distanceMeters!
  const end = ordered.at(-1)!.distanceMeters!
  let boundary = (Math.floor(start / 1000) + 1) * 1000
  let previousDistance = start
  let previousTime = ordered[0].elapsedSeconds!
  while (boundary <= end) {
    const time = interpolate(boundary)
    const distance = boundary - previousDistance
    rows.push({ lapNumber: rows.length + 1, distanceMeters: distance, durationSeconds: time - previousTime, averageSpeedMetersPerSecond: time > previousTime ? distance / (time - previousTime) : null, averageHeartRate: null, averageCadence: null, ascentMeters: null, descentMeters: null, startElapsedSeconds: previousTime, endElapsedSeconds: time, source: 'derived' })
    previousDistance = boundary
    previousTime = time
    boundary += 1000
  }
  if (end > previousDistance && ordered.at(-1)!.elapsedSeconds! > previousTime) {
    const distance = end - previousDistance
    const duration = ordered.at(-1)!.elapsedSeconds! - previousTime
    rows.push({ lapNumber: rows.length + 1, distanceMeters: distance, durationSeconds: duration, averageSpeedMetersPerSecond: distance / duration, averageHeartRate: null, averageCadence: null, ascentMeters: null, descentMeters: null, startElapsedSeconds: previousTime, endElapsedSeconds: ordered.at(-1)!.elapsedSeconds!, source: 'derived' })
  }
  return rows
}

export type TrainingSummarySplit = {
  lap_number: number
  distance_km: number
  duration_sec: number
  avg_pace_sec_per_km?: number
  avg_heart_rate_bpm?: number
  source: 'recorded' | 'derived'
}

export type TrainingSummary = {
  schema_version: 1
  sport: string
  date?: string
  distance_km?: number
  elapsed_sec?: number
  moving_sec?: number
  avg_pace_sec_per_km?: number
  heart_rate_bpm?: { avg?: number; max?: number }
  cadence_steps_per_min?: number
  ascent_m?: number
  garmin?: { aerobic_training_effect?: number; anaerobic_training_effect?: number; training_load?: number }
  self_assessment?: { feel?: { score: number; label: string }; perceived_effort?: { value: number; label: string } }
  splits?: TrainingSummarySplit[]
}

const rounded = (value: number | null, digits = 0): number | undefined => {
  if (value === null || !Number.isFinite(value)) return undefined
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}

function localDate(value: string): string | undefined {
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return undefined
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

export function createTrainingSummary(detail: ActivityDetail, includeSplits = false): TrainingSummary {
  const { activity } = detail
  const distanceKm = rounded(activity.distanceMeters !== null && activity.distanceMeters > 0 ? activity.distanceMeters / 1000 : null, 2)
  const elapsed = rounded(detail.activity.elapsedSeconds)
  const splitRows = includeSplits ? lapRows(detail.laps, detail.records).flatMap((lap): TrainingSummarySplit[] => {
    const distance = rounded(lap.distanceMeters !== null && lap.distanceMeters > 0 ? lap.distanceMeters / 1000 : null, 2)
    const duration = rounded(lap.durationSeconds)
    if (distance === undefined || duration === undefined || duration < 0) return []
    const pace = lapPaceSecondsPerKm(lap)
    const heartRate = lap.source === 'recorded' ? rounded(lap.averageHeartRate) : undefined
    return [{
      lap_number: lap.lapNumber,
      distance_km: distance,
      duration_sec: duration,
      ...(pace !== null && Number.isFinite(pace) && pace > 0 ? { avg_pace_sec_per_km: Math.round(pace) } : {}),
      ...(heartRate !== undefined ? { avg_heart_rate_bpm: heartRate } : {}),
      source: lap.source,
    }]
  }) : undefined
  const heartRate = {
    ...(rounded(activity.averageHeartRate) !== undefined ? { avg: rounded(activity.averageHeartRate) } : {}),
    ...(rounded(detail.maximumHeartRate) !== undefined ? { max: rounded(detail.maximumHeartRate) } : {}),
  }
  const metrics = detail.garminTrainingMetrics
  const assessment = detail.selfAssessment
  const garmin = {
    ...(rounded(metrics.aerobicTrainingEffect, 1) !== undefined ? { aerobic_training_effect: rounded(metrics.aerobicTrainingEffect, 1) } : {}),
    ...(rounded(metrics.anaerobicTrainingEffect, 1) !== undefined ? { anaerobic_training_effect: rounded(metrics.anaerobicTrainingEffect, 1) } : {}),
    ...(metrics.trainingLoad !== null && Number.isFinite(metrics.trainingLoad) ? { training_load: metrics.trainingLoad } : {}),
  }
  const pace = activity.elapsedSeconds !== null && Number.isFinite(activity.elapsedSeconds) && activity.elapsedSeconds > 0
    && activity.distanceMeters !== null && Number.isFinite(activity.distanceMeters) && activity.distanceMeters > 0
    ? rounded(activity.elapsedSeconds / (activity.distanceMeters / 1000))
    : undefined

  return {
    schema_version: 1,
    sport: activity.sport.toLowerCase(),
    ...(localDate(activity.startTime) ? { date: localDate(activity.startTime) } : {}),
    ...(distanceKm !== undefined ? { distance_km: distanceKm } : {}),
    ...(elapsed !== undefined ? { elapsed_sec: elapsed } : {}),
    ...(rounded(detail.movingSeconds) !== undefined ? { moving_sec: rounded(detail.movingSeconds) } : {}),
    ...(pace !== undefined ? { avg_pace_sec_per_km: pace } : {}),
    ...(Object.keys(heartRate).length ? { heart_rate_bpm: heartRate } : {}),
    ...(detail.averageCadence !== null && Number.isFinite(detail.averageCadence) ? { cadence_steps_per_min: Math.round(detail.averageCadence * 2) } : {}),
    ...(rounded(activity.ascentMeters) !== undefined ? { ascent_m: rounded(activity.ascentMeters) } : {}),
    ...(Object.keys(garmin).length ? { garmin } : {}),
    ...(assessment && (assessment.feel !== null || assessment.perceivedEffort !== null) ? {
      self_assessment: {
        ...(assessment.feel !== null && garminFeelLabel(assessment.feel) ? { feel: { score: assessment.feel, label: garminFeelLabel(assessment.feel) } } : {}),
        ...(assessment.perceivedEffort !== null && garminEffortLabel(assessment.perceivedEffort) ? { perceived_effort: { value: assessment.perceivedEffort, label: garminEffortLabel(assessment.perceivedEffort) } } : {}),
      },
    } : {}),
    ...(splitRows?.length ? { splits: splitRows } : {}),
  }
}

export function serializeTrainingSummaryJson(summary: TrainingSummary): string {
  return JSON.stringify(summary, null, 2)
}

function yamlScalar(value: string | number): string {
  return typeof value === 'string' ? JSON.stringify(value) : String(value)
}

function yamlLines(value: unknown, indent = 0): string[] {
  const pad = ' '.repeat(indent)
  if (Array.isArray(value)) return value.flatMap((item) => {
    if (item === null || typeof item !== 'object') return [`${pad}- ${yamlScalar(item as string | number)}`]
    const entries = Object.entries(item as Record<string, unknown>)
    return entries.flatMap(([key, child], index) => {
      const prefix = `${pad}${index === 0 ? '- ' : '  '}${key}:`
      return child !== null && typeof child === 'object'
        ? [`${prefix}`, ...yamlLines(child, indent + 4)]
        : [`${prefix} ${yamlScalar(child as string | number)}`]
    })
  })
  if (value !== null && typeof value === 'object') return Object.entries(value).flatMap(([key, child]) => {
    const prefix = `${pad}${key}:`
    return child !== null && typeof child === 'object'
      ? [`${prefix}`, ...yamlLines(child, indent + 2)]
      : [`${prefix} ${yamlScalar(child as string | number)}`]
  })
  return [`${pad}${yamlScalar(value as string | number)}`]
}

export function serializeTrainingSummaryYaml(summary: TrainingSummary): string {
  return yamlLines(summary).join('\n')
}

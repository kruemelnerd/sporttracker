import { describe, expect, it } from 'vitest'
import type { ActivityDetail } from './api'
import { activityAscentMeters, activityPaceSpeed, chartSeries, createTrainingSummary, descendedMeters, displayCadence, formatDuration, formatPace, lapPaceSecondsPerKm, lapRows, paceAxis, recordExtrema, recordStatistics, serializeTrainingSummaryJson, serializeTrainingSummaryYaml } from './activityDetail'

const trainingDetail: ActivityDetail = {
  activity: { id: 7, sport: 'running', subSport: null, startTime: '2026-11-10T23:30:00-02:00', elapsedSeconds: 3630.4, distanceMeters: 10039, averageHeartRate: 148.7, ascentMeters: 64.6 },
  movingSeconds: 3570.6,
  averageSpeedMetersPerSecond: null,
  maximumHeartRate: 172.6,
  averageCadence: 84,
  calories: 500,
  garminTrainingMetrics: { aerobicTrainingEffect: 3.44, anaerobicTrainingEffect: 0, trainingLoad: 126.25 },
  garminActivityMetrics: { activityName: 'Morning run', averageSpeedMetersPerSecond: 2.8 },
  records: [],
  laps: [],
}

describe('activity detail formatting and chart preparation', () => {
  it('formats durations as padded hh:mm:ss and rounds to the nearest second', () => {
    expect(formatDuration(4466)).toBe('01:14:26')
    expect(formatDuration(90)).toBe('00:01:30')
    expect(formatDuration(0.6)).toBe('00:00:01')
    expect(formatDuration(null)).toBe('–')
    expect(formatDuration(Number.NaN)).toBe('–')
    expect(formatDuration(-1)).toBe('–')
  })

  it('uses identical distance and time inputs for moving speed and pace', () => {
    const result = activityPaceSpeed({ ...trainingDetail, movingSeconds: 3500 })
    expect(result.movingSpeedMetersPerSecond).toBeCloseTo(10039 / 3500)
    expect(result.movingPaceSecondsPerKm).toBeCloseTo(1000 / result.movingSpeedMetersPerSecond!)
  })

  it('rejects zero and non-finite pace inputs and falls back past invalid Garmin speed', () => {
    const invalid = activityPaceSpeed({
      ...trainingDetail,
      averageSpeedMetersPerSecond: null,
      movingSeconds: 0,
      activity: { ...trainingDetail.activity, distanceMeters: 0, elapsedSeconds: 0 },
      garminActivityMetrics: { activityName: null, averageSpeedMetersPerSecond: Number.NaN },
    })
    expect(invalid.averageSpeedMetersPerSecond).toBeNull()
    expect(invalid.averagePaceSecondsPerKm).toBeNull()
    expect(invalid.movingSpeedMetersPerSecond).toBeNull()
    expect(invalid.movingPaceSecondsPerKm).toBeNull()

    const fallback = activityPaceSpeed({
      ...trainingDetail,
      averageSpeedMetersPerSecond: 2,
      garminActivityMetrics: { activityName: null, averageSpeedMetersPerSecond: 0 },
    })
    expect(fallback.averageSpeedMetersPerSecond).toBe(2)
  })

  it('calculates time-weighted dynamics averages and measured temperature extrema', () => {
    const base = { distanceMeters: null, latitude: null, longitude: null, altitudeMeters: null, speedMetersPerSecond: null, heartRate: null, cadence: null }
    expect(recordStatistics([
      { ...base, elapsedSeconds: 0, stepLengthMeters: 1.2, verticalOscillationCentimeters: 8, verticalRatioPercent: 7, groundContactTimeMilliseconds: 240, groundContactBalancePercent: 49, temperatureCelsius: 12 },
      { ...base, elapsedSeconds: 10, stepLengthMeters: 1.4, verticalOscillationCentimeters: 10, verticalRatioPercent: 8, groundContactTimeMilliseconds: 250, groundContactBalancePercent: 50, temperatureCelsius: 14 },
      { ...base, elapsedSeconds: 20, stepLengthMeters: 1.6, verticalOscillationCentimeters: 12, verticalRatioPercent: 9, groundContactTimeMilliseconds: 260, groundContactBalancePercent: 51, temperatureCelsius: 16 },
    ])).toEqual({
      averageStepLengthMeters: 1.4,
      averageVerticalOscillationCentimeters: 10,
      averageVerticalRatioPercent: 8,
      averageGroundContactTimeMilliseconds: 250,
      averageGroundContactBalancePercent: 50,
      averageTemperatureCelsius: 14,
      minimumTemperatureCelsius: 12,
      maximumTemperatureCelsius: 16,
    })
  })

  it('does not bridge missing/non-finite dynamics, repeated times, or long record gaps', () => {
    const base = { distanceMeters: null, latitude: null, longitude: null, altitudeMeters: null, speedMetersPerSecond: null, heartRate: null, cadence: null }
    const missing = recordStatistics([
      { ...base, elapsedSeconds: 0, stepLengthMeters: 1 },
      { ...base, elapsedSeconds: 1, stepLengthMeters: null },
      { ...base, elapsedSeconds: 2, stepLengthMeters: 2 },
    ])
    expect(missing.averageStepLengthMeters).toBeNull()

    const nonFinite = recordStatistics([
      { ...base, elapsedSeconds: 0, stepLengthMeters: 1 },
      { ...base, elapsedSeconds: 1, stepLengthMeters: 2 },
      { ...base, elapsedSeconds: 2, stepLengthMeters: Number.NaN },
    ])
    expect(nonFinite.averageStepLengthMeters).toBeNull()

    const repeatedTimes = recordStatistics([
      { ...base, elapsedSeconds: 0, stepLengthMeters: 1 },
      { ...base, elapsedSeconds: 0, stepLengthMeters: 2 },
      { ...base, elapsedSeconds: 0, stepLengthMeters: 3 },
    ])
    expect(repeatedTimes.averageStepLengthMeters).toBeNull()

    const longGap = recordStatistics([
      { ...base, elapsedSeconds: 0, stepLengthMeters: 1 },
      { ...base, elapsedSeconds: 1, stepLengthMeters: 2 },
      { ...base, elapsedSeconds: 2, stepLengthMeters: null },
      { ...base, elapsedSeconds: 12, stepLengthMeters: 4 },
    ])
    expect(longGap.averageStepLengthMeters).toBeNull()
  })

  it('uses Garmin average speed and derives moving and best pace only from available measurements', () => {
    const result = activityPaceSpeed({
      ...trainingDetail,
      movingSeconds: 3500,
      records: [
        { elapsedSeconds: 0, distanceMeters: 0, latitude: null, longitude: null, altitudeMeters: null, speedMetersPerSecond: 2, heartRate: null, cadence: null },
        { elapsedSeconds: 10, distanceMeters: 20, latitude: null, longitude: null, altitudeMeters: null, speedMetersPerSecond: 4, heartRate: null, cadence: null },
      ],
    })
    expect(result.averageSpeedMetersPerSecond).toBe(2.8)
    expect(result.movingSpeedMetersPerSecond).toBeCloseTo(10039 / 3500)
    expect(result.maximumSpeedMetersPerSecond).toBe(4)
    expect(result.bestPaceSecondsPerKm).toBe(250)
    expect(activityPaceSpeed({ ...trainingDetail, movingSeconds: null, activity: { ...trainingDetail.activity, distanceMeters: 0 }, records: [] }).movingSpeedMetersPerSecond).toBeNull()
  })

  it('derives altitude and cadence extrema only from measured FIT records', () => {
    expect(recordExtrema([
      { elapsedSeconds: 0, distanceMeters: 0, latitude: null, longitude: null, altitudeMeters: 10, speedMetersPerSecond: null, heartRate: null, cadence: 80 },
      { elapsedSeconds: 1, distanceMeters: 5, latitude: null, longitude: null, altitudeMeters: 15, speedMetersPerSecond: null, heartRate: null, cadence: 0 },
      { elapsedSeconds: 2, distanceMeters: 10, latitude: null, longitude: null, altitudeMeters: null, speedMetersPerSecond: null, heartRate: null, cadence: null },
    ])).toEqual({ minimumAltitudeMeters: 10, maximumAltitudeMeters: 15, maximumCadenceStepsPerMinute: 160 })
    expect(recordExtrema([])).toEqual({ minimumAltitudeMeters: null, maximumAltitudeMeters: null, maximumCadenceStepsPerMinute: null })
  })

  it('prefers activity ascent and falls back only to complete recorded lap ascent', () => {
    const laps = [
      { lapNumber: 1, distanceMeters: 1000, durationSeconds: 360, averageSpeedMetersPerSecond: null, averageHeartRate: null, averageCadence: null, ascentMeters: 10, descentMeters: null },
      { lapNumber: 2, distanceMeters: 1000, durationSeconds: 360, averageSpeedMetersPerSecond: null, averageHeartRate: null, averageCadence: null, ascentMeters: 15, descentMeters: null },
    ]
    expect(activityAscentMeters({ activity: trainingDetail.activity, laps })).toBe(64.6)
    expect(activityAscentMeters({ activity: { ...trainingDetail.activity, ascentMeters: null }, laps })).toBe(25)
    expect(activityAscentMeters({ activity: { ...trainingDetail.activity, ascentMeters: null }, laps: [{ ...laps[0], ascentMeters: null }] })).toBeNull()
  })

  it('formats pace and leaves unavailable or invalid values blank', () => {
    expect(formatPace(360)).toBe('6:00 min/km')
    expect(formatPace(null)).toBe('–')
    expect(formatPace(0)).toBe('–')
    expect(paceAxis(360)).toBe('6:00 min/km')
    expect(displayCadence(84)).toBe('168 steps/min')
  })

  it('uses distance for aligned series without filling missing measurements', () => {
    const rows = chartSeries([
      { elapsedSeconds: 0, distanceMeters: 0, latitude: null, longitude: null, altitudeMeters: 10, speedMetersPerSecond: 2, heartRate: 140, cadence: null },
      { elapsedSeconds: null, distanceMeters: 100, latitude: null, longitude: null, altitudeMeters: null, speedMetersPerSecond: null, heartRate: null, cadence: 80 },
      { elapsedSeconds: 40, distanceMeters: 200, latitude: null, longitude: null, altitudeMeters: 12, speedMetersPerSecond: 2, heartRate: 150, cadence: 82 },
    ])
    expect(rows.pace).toEqual([[0, 500], [100, null], [200, 500]])
    expect(rows.heartRate).toEqual([[0, 140], [100, null], [200, 150]])
    expect(rows.elevation).toEqual([[0, 10], [100, null], [200, 12]])
  })

  it('prepares measured running-dynamics series on the same distance axis', () => {
    const samples = [
      { elapsedSeconds: 0, distanceMeters: 0, latitude: null, longitude: null, altitudeMeters: null, speedMetersPerSecond: 2, heartRate: 140, cadence: 80, stepLengthMeters: 1.2, verticalOscillationCentimeters: 8, verticalRatioPercent: 7, groundContactTimeMilliseconds: 240, groundContactBalancePercent: 50, temperatureCelsius: 12, powerWatts: 250 },
      { elapsedSeconds: 1, distanceMeters: 5, latitude: null, longitude: null, altitudeMeters: null, speedMetersPerSecond: 2, heartRate: 141, cadence: 81, stepLengthMeters: null, verticalOscillationCentimeters: 8.1, verticalRatioPercent: 7.1, groundContactTimeMilliseconds: 241, groundContactBalancePercent: 49.9, temperatureCelsius: null, powerWatts: null },
    ]
    const series = chartSeries(samples)
    expect(series.stepLength).toEqual([[0, 1.2], [5, null]])
    expect(series.verticalOscillation).toEqual([[0, 8], [5, 8.1]])
    expect(series.groundContactTime).toEqual([[0, 240], [5, 241]])
    expect(series.power).toEqual([[0, 250], [5, null]])
  })

  it('derives pace from cumulative FIT distance and elapsed time when speed is unavailable', () => {
    const series = chartSeries([
      { elapsedSeconds: 0, distanceMeters: 0, latitude: null, longitude: null, altitudeMeters: 100, speedMetersPerSecond: null, heartRate: 140, cadence: 80 },
      { elapsedSeconds: 300, distanceMeters: 1000, latitude: null, longitude: null, altitudeMeters: 102, speedMetersPerSecond: null, heartRate: 145, cadence: 82 },
      { elapsedSeconds: 600, distanceMeters: 2000, latitude: null, longitude: null, altitudeMeters: 101, speedMetersPerSecond: null, heartRate: 150, cadence: 84 },
    ])
    expect(series.pace).toEqual([[0, null], [1000, 300], [2000, 300]])
  })

  it('keeps 17-minute pace but drops slower or stopped points without affecting other series', () => {
    const series = chartSeries([
      { elapsedSeconds: 0, distanceMeters: 0, latitude: null, longitude: null, altitudeMeters: 100, speedMetersPerSecond: null, heartRate: 140, cadence: 80 },
      { elapsedSeconds: 253.02, distanceMeters: 100, latitude: null, longitude: null, altitudeMeters: 110, speedMetersPerSecond: null, heartRate: 145, cadence: 82 },
      { elapsedSeconds: 361.02, distanceMeters: 200, latitude: null, longitude: null, altitudeMeters: 120, speedMetersPerSecond: null, heartRate: 150, cadence: 84 },
      { elapsedSeconds: 463.02, distanceMeters: 300, latitude: null, longitude: null, altitudeMeters: 130, speedMetersPerSecond: null, heartRate: 155, cadence: 86 },
      { elapsedSeconds: 583.02, distanceMeters: 400, latitude: null, longitude: null, altitudeMeters: 140, speedMetersPerSecond: 1000 / (42.17 * 60), heartRate: 160, cadence: 88 },
    ])
    expect(series.pace.map(([, pace]) => pace === null)).toEqual([true, true, true, false, true])
    expect(series.pace[3][1]).toBeCloseTo(1020)
    expect(series.heartRate).toEqual([[0, 140], [100, 145], [200, 150], [300, 155], [400, 160]])
    expect(series.elevation).toEqual([[0, 100], [100, 110], [200, 120], [300, 130], [400, 140]])
  })

  it('removes a very slow startup sample and keeps following running pace', () => {
    const series = chartSeries([
      { elapsedSeconds: 0, distanceMeters: 0, latitude: null, longitude: null, altitudeMeters: 100, speedMetersPerSecond: null, heartRate: 130, cadence: 70 },
      { elapsedSeconds: 253.02, distanceMeters: 100, latitude: null, longitude: null, altitudeMeters: 101, speedMetersPerSecond: null, heartRate: 132, cadence: 72 },
      { elapsedSeconds: 853.02, distanceMeters: 1600, latitude: null, longitude: null, altitudeMeters: 105, speedMetersPerSecond: null, heartRate: 145, cadence: 82 },
      { elapsedSeconds: 1453.02, distanceMeters: 3100, latitude: null, longitude: null, altitudeMeters: 110, speedMetersPerSecond: null, heartRate: 150, cadence: 84 },
    ])
    expect(series.pace.map(([, pace]) => pace === null)).toEqual([true, true, false, false])
    expect(series.pace[2][1]).toBeCloseTo(400)
    expect(series.pace[3][1]).toBeCloseTo(400)
    expect(series.heartRate.map(([, value]) => value)).toEqual([130, 132, 145, 150])
  })

  it('reduces large series deterministically and retains endpoints and alignment', () => {
    const records = Array.from({ length: 4000 }, (_, index) => ({ elapsedSeconds: index, distanceMeters: index, latitude: null, longitude: null, altitudeMeters: index, speedMetersPerSecond: 1, heartRate: index, cadence: index, stepLengthMeters: index === 1 ? null : 1.2 }))
    const series = chartSeries(records)
    expect(series.pace.length).toBeLessThanOrEqual(1500)
    expect(series.pace[0][0]).toBe(0)
    expect(series.pace.at(-1)?.[0]).toBe(3999)
    expect(series.pace.map(([x]) => x)).toEqual(series.heartRate.map(([x]) => x))
    expect(series.stepLength).toContainEqual([1, null])
  })

  it('prefers recorded laps and only derives kilometer splits when cumulative distance and time are complete', () => {
    const records = [
      { elapsedSeconds: 0, distanceMeters: 0, latitude: null, longitude: null, altitudeMeters: 10, speedMetersPerSecond: 2, heartRate: 140, cadence: 80 },
      { elapsedSeconds: 300, distanceMeters: 1000, latitude: null, longitude: null, altitudeMeters: 12, speedMetersPerSecond: 2, heartRate: 150, cadence: 82 },
      { elapsedSeconds: 600, distanceMeters: 2000, latitude: null, longitude: null, altitudeMeters: 11, speedMetersPerSecond: 2, heartRate: 152, cadence: 84 },
    ]
    expect(lapRows([{ lapNumber: 1, distanceMeters: 2000, durationSeconds: 600, averageSpeedMetersPerSecond: 3.33, averageHeartRate: null, averageCadence: null, ascentMeters: null, descentMeters: null }], records)[0].source).toBe('recorded')
    expect(lapRows([], records).map((row) => row.distanceMeters)).toEqual([1000, 1000])
    expect(lapRows([], records).map(({ startElapsedSeconds, endElapsedSeconds }) => [startElapsedSeconds, endElapsedSeconds]))
      .toEqual([[0, 300], [300, 600]])
    expect(lapRows([], [{ ...records[0], distanceMeters: null }, records[1]])).toEqual([])
  })

  it('calculates recorded lap pace from distance and duration when average speed is missing', () => {
    expect(lapPaceSecondsPerKm({ distanceMeters: 5000, durationSeconds: 1800, averageSpeedMetersPerSecond: null })).toBe(360)
    expect(lapPaceSecondsPerKm({ distanceMeters: null, durationSeconds: 1800, averageSpeedMetersPerSecond: null })).toBeNull()
  })

  it('derives descent only across consecutive available altitude measurements', () => {
    const records = [
      { elapsedSeconds: 0, distanceMeters: 0, latitude: null, longitude: null, altitudeMeters: 100, speedMetersPerSecond: 2, heartRate: 140, cadence: 80 },
      { elapsedSeconds: 10, distanceMeters: 20, latitude: null, longitude: null, altitudeMeters: 90, speedMetersPerSecond: 2, heartRate: 141, cadence: 80 },
      { elapsedSeconds: 20, distanceMeters: 40, latitude: null, longitude: null, altitudeMeters: null, speedMetersPerSecond: 2, heartRate: 142, cadence: 80 },
      { elapsedSeconds: 30, distanceMeters: 60, latitude: null, longitude: null, altitudeMeters: 80, speedMetersPerSecond: 2, heartRate: 143, cadence: 80 },
    ]
    expect(descendedMeters(records)).toBe(10)
    expect(descendedMeters([records[0]])).toBeNull()
    expect(descendedMeters([records[0], { ...records[1], altitudeMeters: null }, records[3]])).toBeNull()
  })

  it('interpolates kilometer boundaries when deriving splits from sparse but monotonic samples', () => {
    const records = [
      { elapsedSeconds: 0, distanceMeters: 0, latitude: null, longitude: null, altitudeMeters: null, speedMetersPerSecond: null, heartRate: null, cadence: null },
      { elapsedSeconds: 1800, distanceMeters: 5000, latitude: null, longitude: null, altitudeMeters: null, speedMetersPerSecond: null, heartRate: null, cadence: null },
    ]
    expect(lapRows([], records).map(({ distanceMeters, durationSeconds }) => [distanceMeters, durationSeconds])).toEqual([[1000, 360], [1000, 360], [1000, 360], [1000, 360], [1000, 360]])
  })

  it('retains missing-value gaps when reducing chart data', () => {
    const records = Array.from({ length: 3001 }, (_, index) => ({ elapsedSeconds: index, distanceMeters: index, latitude: null, longitude: null, altitudeMeters: index, speedMetersPerSecond: 2, heartRate: index === 1 ? null : 140, cadence: index }))
    expect(chartSeries(records).heartRate.some(([, value]) => value === null)).toBe(true)
  })

  it('does not retain every record when an optional sensor is absent throughout', () => {
    const records = Array.from({ length: 30000 }, (_, index) => ({ elapsedSeconds: index, distanceMeters: index, latitude: null, longitude: null, altitudeMeters: index, speedMetersPerSecond: 2, heartRate: 140, cadence: null }))
    expect(chartSeries(records).cadence.length).toBeLessThanOrEqual(1502)
  })

  it('derives splits across stopped samples with unchanged cumulative distance', () => {
    const records = [
      { elapsedSeconds: 0, distanceMeters: 0, latitude: null, longitude: null, altitudeMeters: null, speedMetersPerSecond: null, heartRate: null, cadence: null },
      { elapsedSeconds: 1, distanceMeters: 0, latitude: null, longitude: null, altitudeMeters: null, speedMetersPerSecond: null, heartRate: null, cadence: null },
      { elapsedSeconds: 301, distanceMeters: 1000, latitude: null, longitude: null, altitudeMeters: null, speedMetersPerSecond: null, heartRate: null, cadence: null },
    ]
    expect(lapRows([], records).map(({ distanceMeters, durationSeconds }) => [distanceMeters, durationSeconds])).toEqual([[1000, 301]])
  })
})

describe('training summary export', () => {
  it('builds a compact summary with rounded units, total-time pace, local date, and single cadence conversion', () => {
    expect(createTrainingSummary(trainingDetail)).toEqual({
      schema_version: 1,
      sport: 'running',
      date: new Date(trainingDetail.activity.startTime).toLocaleDateString('en-CA'),
      distance_km: 10.04,
      elapsed_sec: 3630,
      moving_sec: 3571,
      avg_pace_sec_per_km: 362,
      heart_rate_bpm: { avg: 149, max: 173 },
      cadence_steps_per_min: 168,
      ascent_m: 65,
      garmin: { aerobic_training_effect: 3.4, anaerobic_training_effect: 0, training_load: 126.25 },
    })
  })

  it('omits missing values and preserves measured zeroes', () => {
    const detail = { ...trainingDetail, activity: { ...trainingDetail.activity, distanceMeters: null, elapsedSeconds: null, averageHeartRate: null, ascentMeters: null }, movingSeconds: null, maximumHeartRate: null, averageCadence: null, garminTrainingMetrics: { aerobicTrainingEffect: null, anaerobicTrainingEffect: 0, trainingLoad: null } }
    expect(createTrainingSummary(detail)).toEqual({
      schema_version: 1,
      sport: 'running',
      date: new Date(detail.activity.startTime).toLocaleDateString('en-CA'),
      garmin: { anaerobic_training_effect: 0 },
    })
  })

  it('does not calculate pace for a zero or invalid distance', () => {
    expect(createTrainingSummary({ ...trainingDetail, activity: { ...trainingDetail.activity, distanceMeters: 0 } })).not.toHaveProperty('avg_pace_sec_per_km')
    expect(createTrainingSummary({ ...trainingDetail, activity: { ...trainingDetail.activity, distanceMeters: Number.NaN } })).not.toHaveProperty('distance_km')
  })

  it('exports recorded lap distance as recorded and never invents derived split heart rate', () => {
    const recorded = { lapNumber: 3, distanceMeters: 1200, durationSeconds: 360, averageSpeedMetersPerSecond: null, averageHeartRate: null, averageCadence: null, ascentMeters: null, descentMeters: null }
    const recordedSummary = createTrainingSummary({ ...trainingDetail, laps: [recorded] }, true)
    expect(recordedSummary.splits).toEqual([{ lap_number: 3, distance_km: 1.2, duration_sec: 360, avg_pace_sec_per_km: 300, source: 'recorded' }])

    const records = [
      { elapsedSeconds: 0, distanceMeters: 0, latitude: null, longitude: null, altitudeMeters: null, speedMetersPerSecond: null, heartRate: 150, cadence: null },
      { elapsedSeconds: 7560, distanceMeters: 21000, latitude: null, longitude: null, altitudeMeters: null, speedMetersPerSecond: null, heartRate: 160, cadence: null },
    ]
    const derived = createTrainingSummary({ ...trainingDetail, laps: [], records }, true).splits!
    expect(derived).toHaveLength(21)
    expect(derived.at(-1)).toEqual({ lap_number: 21, distance_km: 1, duration_sec: 360, avg_pace_sec_per_km: 360, source: 'derived' })
    expect(derived.every((split) => !('avg_heart_rate_bpm' in split))).toBe(true)

    const partial = createTrainingSummary({ ...trainingDetail, laps: [], records: [records[0], { ...records[1], elapsedSeconds: 900, distanceMeters: 2500 }] }, true).splits!
    expect(partial.map(({ distance_km }) => distance_km)).toEqual([1, 1, 0.5])
  })

  it('omits splits when none can be derived and keeps disabled splits out', () => {
    expect(createTrainingSummary({ ...trainingDetail, laps: [] }, true)).not.toHaveProperty('splits')
    expect(createTrainingSummary({ ...trainingDetail, laps: [{ lapNumber: 1, distanceMeters: 1000, durationSeconds: 360, averageSpeedMetersPerSecond: null, averageHeartRate: 150, averageCadence: null, ascentMeters: null, descentMeters: null }] })).not.toHaveProperty('splits')
  })

  it('serializes the same compact data as valid JSON and readable YAML without sensitive fields', () => {
    const summary = createTrainingSummary(trainingDetail)
    const json = serializeTrainingSummaryJson(summary)
    const yaml = serializeTrainingSummaryYaml(summary)
    expect(JSON.parse(json)).toEqual(summary)
    expect(yaml).toContain('schema_version: 1\nsport: "running"')
    expect(yaml).toContain('heart_rate_bpm:\n  avg: 149\n  max: 173')
    expect(json + yaml).not.toMatch(/latitude|longitude|records|api[_-]?key|file[_-]?path/i)
    expect(json + yaml).not.toMatch(/NaN|Infinity/)
  })

  it('includes Garmin self assessment labels and scores in JSON and YAML exports', () => {
    const summary = createTrainingSummary({
      ...trainingDetail,
      selfAssessment: { feel: 100, perceivedEffort: 2 },
    })
    const json = serializeTrainingSummaryJson(summary)
    const yaml = serializeTrainingSummaryYaml(summary)

    expect(summary.self_assessment).toEqual({
      feel: { score: 100, label: 'Stark' },
      perceived_effort: { value: 2, label: 'Leicht' },
    })
    expect(JSON.parse(json).self_assessment).toEqual(summary.self_assessment)
    expect(yaml).toContain('self_assessment:')
    expect(yaml).toContain('label: "Leicht"')
  })

  it('omits absent self-assessment values instead of adding defaults', () => {
    expect(createTrainingSummary(trainingDetail)).not.toHaveProperty('self_assessment')
  })

  it('omits non-finite Garmin values instead of emitting invalid JSON or YAML numbers', () => {
    const summary = createTrainingSummary({ ...trainingDetail, garminTrainingMetrics: { aerobicTrainingEffect: Number.NaN, anaerobicTrainingEffect: null, trainingLoad: Number.POSITIVE_INFINITY } })
    expect(summary).not.toHaveProperty('garmin')
    expect(serializeTrainingSummaryJson(summary) + serializeTrainingSummaryYaml(summary)).not.toMatch(/NaN|Infinity/)
  })
})

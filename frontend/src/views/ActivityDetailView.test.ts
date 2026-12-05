import { mount, flushPromises } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ActivityDetailView from './ActivityDetailView.vue'

const { getActivity, chartsMock } = vi.hoisted(() => {
  const instances: Array<Record<string, any>> = []
  const chartsMock = {
    instances,
    connect: vi.fn(),
    use: vi.fn(),
    init: vi.fn((element: HTMLElement) => {
      let clickHandler: ((event: { offsetX: number; offsetY: number }) => void) | undefined
      const instance: Record<string, any> = {
        options: null,
        getDom: () => element,
        setOption: vi.fn((options) => { instance.options = options }),
        dispatchAction: vi.fn(),
        dispose: vi.fn(),
        resize: vi.fn(),
        containPixel: vi.fn(() => true),
        convertFromPixel: vi.fn(() => [75, 150]),
        getZr: () => ({ on: vi.fn((_event: string, handler: typeof clickHandler) => { clickHandler = handler }) }),
        click: (event = { offsetX: 100, offsetY: 100 }) => clickHandler?.(event),
      }
      instances.push(instance)
      return instance
    }),
  }
  return { getActivity: vi.fn(), chartsMock }
})
vi.mock('../api', () => ({ getActivity }))
vi.mock('echarts/core', () => ({
  connect: chartsMock.connect,
  init: chartsMock.init,
  use: chartsMock.use,
}))

const noData = {
  activity: { id: 4, sport: 'running', subSport: null, startTime: '2026-10-12T10:00:00Z', elapsedSeconds: null, distanceMeters: null, averageHeartRate: null, ascentMeters: null },
  movingSeconds: null,
  averageSpeedMetersPerSecond: null,
  maximumHeartRate: null,
  averageCadence: null,
  calories: null,
  garminTrainingMetrics: { aerobicTrainingEffect: null, anaerobicTrainingEffect: null, trainingLoad: null },
  garminActivityMetrics: { activityName: null, averageSpeedMetersPerSecond: null },
  records: [],
  laps: [],
}

async function mountDetail() {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/activities/:id', name: 'activity', component: ActivityDetailView },
      { path: '/', component: { template: '<p>Dashboard</p>' } },
    ],
  })
  await router.push('/activities/4')
  await router.isReady()
  const wrapper = mount(ActivityDetailView, { global: { plugins: [router] } })
  await flushPromises()
  return wrapper
}

function interactiveDetail() {
  const records = [0, 50, 100, 150, 200].map((x) => ({
    elapsedSeconds: x,
    distanceMeters: x,
    latitude: null,
    longitude: null,
    altitudeMeters: 10,
    speedMetersPerSecond: 3,
    heartRate: 140,
    cadence: 80,
    stepLengthMeters: null,
    verticalOscillationCentimeters: null,
    verticalRatioPercent: null,
    groundContactTimeMilliseconds: null,
    groundContactBalancePercent: null,
    temperatureCelsius: null,
    powerWatts: 200,
  }))
  return {
    ...noData,
    activity: { ...noData.activity, elapsedSeconds: 200, distanceMeters: 200 },
    records,
    laps: [
      { lapNumber: 1, durationSeconds: 100, distanceMeters: 50, averageSpeedMetersPerSecond: 3, averageHeartRate: 140, averageCadence: 80, ascentMeters: null, descentMeters: null, workoutStepIndex: 0, repetitionNumber: 1, startElapsedSeconds: 50, endElapsedSeconds: 100, startDistanceMeters: 50, endDistanceMeters: 100 },
      { lapNumber: 2, durationSeconds: 60, distanceMeters: 50, averageSpeedMetersPerSecond: 3, averageHeartRate: 140, averageCadence: 80, ascentMeters: null, descentMeters: null, workoutStepIndex: 1, repetitionNumber: 1, startElapsedSeconds: 100, endElapsedSeconds: 150, startDistanceMeters: 100, endDistanceMeters: 150 },
    ],
    workoutSteps: [
      { stepIndex: 0, name: 'Schnell', durationType: 'time', plannedDurationSeconds: 100, plannedDistanceMeters: null, repeatFromStepIndex: null, repeatCount: null, intensity: 'active', targetType: 'speed', targetZone: null, targetLow: 3.077, targetHigh: 3.175, targetUnit: 'm/s' },
      { stepIndex: 1, name: 'Erholung', durationType: 'time', plannedDurationSeconds: 60, plannedDistanceMeters: null, repeatFromStepIndex: null, repeatCount: null, intensity: 'recovery' },
    ],
  }
}

describe('Activity detail view', () => {
  beforeEach(() => {
    getActivity.mockReset().mockResolvedValue(noData)
    chartsMock.instances.splice(0)
    chartsMock.init.mockClear()
    chartsMock.connect.mockClear()
    vi.stubGlobal('ResizeObserver', class {
      observe() {}
      disconnect() {}
    })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('offers both visual downloads without changing the data export', async () => {
    const wrapper = await mountDetail()

    expect(wrapper.get('button[data-format="pdf"]').text()).toBe('Als PDF herunterladen')
    expect(wrapper.get('button[data-format="png"]').text()).toBe('Als PNG herunterladen')
    expect(wrapper.get('[data-testid="training-data-export"]').text()).toContain('JSON')
  })

  it('labels metric groups and the table region while preserving optional and empty states', async () => {
    const wrapper = await mountDetail()

    expect(wrapper.find('dl[aria-label="Laufkennzahlen"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('Für diesen Lauf sind keine GPS-Trackpunkte vorhanden.')
    expect(wrapper.text()).toContain('Für diesen Lauf sind keine Messpunkte vorhanden.')
    expect(wrapper.text()).toContain('Für diesen Lauf sind keine Runden oder zuverlässig ableitbaren Kilometer-Splits vorhanden.')
    expect(wrapper.findAll('dl[aria-label="Laufkennzahlen"] dt').map((node) => node.text())).toEqual([
      'Distanz', 'Gesamtzeit', 'Ø Pace', 'Ø Herzfrequenz', 'Höhenanstieg',
    ])
    expect(wrapper.findAll('[data-testid="activity-statistics"] .statistics-group')).toHaveLength(0)
    expect(wrapper.find('[data-testid="garmin-training-metrics"]').exists()).toBe(false)
  })

  it('shows Garmin self assessment only when values exist', async () => {
    getActivity.mockResolvedValueOnce({
      ...noData,
      selfAssessment: { feel: 100, perceivedEffort: 2 },
    })
    const wrapper = await mountDetail()

    expect(wrapper.get('[data-testid="self-assessment"]').text()).toContain('💪 Stark')
    expect(wrapper.get('[data-testid="self-assessment"]').text()).toContain('2/10 – Leicht')
  })

  it('keeps the five-metric overview and orders collapsible statistics/export after activity sections', async () => {
    getActivity.mockResolvedValueOnce({
      ...noData,
      activity: { ...noData.activity, elapsedSeconds: 3600, distanceMeters: 10000, averageHeartRate: 150, ascentMeters: 100 },
      movingSeconds: 3500,
      averageSpeedMetersPerSecond: 2.78,
      maximumHeartRate: 180,
      averageCadence: 85,
      calories: 500,
      garminTrainingMetrics: { aerobicTrainingEffect: 3.2, anaerobicTrainingEffect: 1.4, trainingLoad: 126 },
      garminActivityMetrics: { activityName: 'Morning run', averageSpeedMetersPerSecond: 2.78 },
      records: [0, 10, 20].map((elapsedSeconds, index) => ({
        elapsedSeconds,
        distanceMeters: index * 20,
        latitude: null,
        longitude: null,
        altitudeMeters: [100, 110, 105][index],
        speedMetersPerSecond: [2.5, 3, 3.2][index],
        heartRate: 150 + index,
        cadence: 80 + index,
        stepLengthMeters: [1.2, 1.4, 1.6][index],
        verticalOscillationCentimeters: [8, 10, 12][index],
        verticalRatioPercent: [7, 8, 9][index],
        groundContactTimeMilliseconds: [240, 250, 260][index],
        groundContactBalancePercent: [49, 50, 51][index],
        temperatureCelsius: [12, 14, 16][index],
      })),
      pauses: [{ startElapsedSeconds: 20, endElapsedSeconds: 30 }],
    })
    const wrapper = await mountDetail()

    expect(wrapper.findAll('.detail-panel').map((panel) => panel.find('h2, summary').text()))
      .toEqual(['Trainingsanalyse', 'Laufstrecke', 'Trainingsverlauf', 'Timer-Pausen', 'Runden', 'Alle Statistiken', 'Trainingsdaten exportieren'])
    expect(wrapper.findAll('dl[aria-label="Laufkennzahlen"] dt')).toHaveLength(5)
    expect((wrapper.get('details[data-testid="activity-statistics"]').element as HTMLDetailsElement).open).toBe(false)
    expect((wrapper.get('details[data-testid="training-data-export"]').element as HTMLDetailsElement).open).toBe(false)
    await wrapper.get('details[data-testid="activity-statistics"] summary').trigger('click')
    await wrapper.get('details[data-testid="training-data-export"] summary').trigger('click')

    expect(wrapper.findAll('[data-testid="activity-statistics"] .statistics-group h3').map((heading) => heading.text()))
      .toEqual(['Zeit und Distanz', 'Pace und Geschwindigkeit', 'Herzfrequenz', 'Training Effect', 'Laufeffizienz', 'Höhe', 'Kalorien und Flüssigkeit', 'Temperatur'])
    expect(wrapper.get('[data-testid="activity-statistics"]').text()).toContain('00:58:20')
    expect(wrapper.get('[data-testid="activity-statistics"]').text()).toContain('Bewegungspace')
    expect(wrapper.get('[data-testid="activity-statistics"]').text()).toContain('5:50 min/km')
    expect(wrapper.get('[data-testid="activity-statistics"]').text()).toContain('170 spm')
    expect(wrapper.get('[data-testid="activity-statistics"]').text()).toContain('164 spm')
    expect(wrapper.get('[data-testid="activity-statistics"]').text()).toContain('Abstieg')
    expect(wrapper.get('[data-testid="activity-statistics"]').text()).toContain('5 m')
    expect(wrapper.get('[data-testid="activity-statistics"]').text()).toContain('1,4 m')
    expect(wrapper.get('[data-testid="activity-statistics"]').text()).toContain('14 °C')
    expect(wrapper.get('[data-testid="activity-statistics"]').text()).toContain('12 °C')
    expect(wrapper.get('[data-testid="activity-statistics"]').text()).toContain('16 °C')
    expect(wrapper.get('[data-testid="activity-statistics"]').text()).toContain('aus Records')
    expect(wrapper.get('[data-testid="activity-statistics"]').text()).not.toContain('Intensitätsminuten')
    expect(wrapper.get('[data-testid="activity-statistics"]').text()).not.toContain('Selbsteinschätzung')
    expect(wrapper.find('[data-testid="training-data-export"] textarea').exists()).toBe(true)
    expect(wrapper.get('ul[aria-label="Trainingsphasen und Diagrammreferenzen"]').text()).toContain('Durchschnittsreferenz')
    expect(wrapper.get('ul[aria-label="Trainingsphasen und Diagrammreferenzen"]').text()).toContain('50/50')
    const chart = (id: string) => chartsMock.instances.find((instance) => instance.getDom().dataset.testid === id)!
    const average = (id: string, label = 'Durchschnitt') =>
      chart(id).options.series[0].markLine.data.find((line: any) => !Array.isArray(line) && line.name.includes(label))
    expect(average('pace-chart').yAxis).toBeCloseTo(1000 / 2.78)
    expect(average('heart-rate-chart').yAxis).toBe(150)
    expect(average('cadence-chart').yAxis).toBe(170)
    expect(average('step-length-chart').yAxis).toBeCloseTo(1.4)
    expect(average('vertical-oscillation-chart').yAxis).toBe(10)
    expect(average('vertical-ratio-chart').yAxis).toBe(8)
    expect(average('ground-contact-time-chart').yAxis).toBe(250)
    expect(average('ground-contact-balance-chart', '50/50').yAxis).toBe(50)
    expect(average('temperature-chart').yAxis).toBe(14)
  })

  it('labels the horizontally scrollable lap table region', async () => {
    getActivity.mockResolvedValueOnce({ ...noData, laps: [{ lapNumber: 1, distanceMeters: 1000, durationSeconds: 360, averageSpeedMetersPerSecond: null, averageHeartRate: null, averageCadence: null, ascentMeters: null, descentMeters: null }] })
    const wrapper = await mountDetail()

    expect(wrapper.find('[role="region"][aria-label="Rundentabelle; horizontal scrollbar auf kleinen Bildschirmen"]').exists()).toBe(true)
    expect(wrapper.find('table').exists()).toBe(true)
  })

  it('shows linked workout phases and timer pauses separately from ordinary laps', async () => {
    getActivity.mockResolvedValueOnce({
      ...noData,
      laps: [
        { lapNumber: 1, distanceMeters: 400, durationSeconds: 120, averageSpeedMetersPerSecond: null, averageHeartRate: null, averageCadence: null, ascentMeters: null, descentMeters: null, workoutStepIndex: 1, repetitionNumber: 1, startElapsedSeconds: 0, endElapsedSeconds: 120, startDistanceMeters: 0, endDistanceMeters: 400 },
        { lapNumber: 2, distanceMeters: 1000, durationSeconds: 300, averageSpeedMetersPerSecond: null, averageHeartRate: null, averageCadence: null, ascentMeters: null, descentMeters: null, workoutStepIndex: null, repetitionNumber: null, startElapsedSeconds: 120, endElapsedSeconds: 420, startDistanceMeters: 400, endDistanceMeters: 1400 },
      ],
      workoutSteps: [{ stepIndex: 1, name: 'Schnell', durationType: 'distance', plannedDurationSeconds: null, plannedDistanceMeters: 400, repeatFromStepIndex: null, repeatCount: null, intensity: 'active' }],
      pauses: [{ startElapsedSeconds: 130, endElapsedSeconds: 145 }],
    })
    const wrapper = await mountDetail()

    expect(wrapper.find('[data-testid="workout-intervals"]').text()).toContain('Schnell')
    expect(wrapper.findAll('.detail-panel').map((panel) => panel.find('h2, summary').text()))
      .toEqual(['Laufstrecke', 'Trainingsverlauf', 'Workout-Intervalle', 'Timer-Pausen', 'Runden', 'Alle Statistiken', 'Trainingsdaten exportieren'])
    expect(wrapper.find('[data-testid="workout-intervals"] tbody tr').text()).toContain('1')
    expect(wrapper.find('[data-testid="timer-pauses"]').text()).toContain('00:02:10')
    expect(wrapper.find('[data-testid="timer-pauses"]').text()).toContain('00:02:25')
    expect(wrapper.find('[data-testid="laps"]').text()).toContain('2')
    expect(wrapper.find('[data-testid="laps"]').text()).not.toContain('Schnell')
  })

  it('keeps timer pauses directly before laps when there are no workout intervals', async () => {
    getActivity.mockResolvedValueOnce({
      ...noData,
      pauses: [{ startElapsedSeconds: 10, endElapsedSeconds: 20 }],
    })
    const wrapper = await mountDetail()

    expect(wrapper.find('[data-testid="workout-intervals"]').exists()).toBe(false)
    expect(wrapper.findAll('.detail-panel').map((panel) => panel.find('h2, summary').text()))
      .toEqual(['Laufstrecke', 'Trainingsverlauf', 'Timer-Pausen', 'Runden', 'Alle Statistiken', 'Trainingsdaten exportieren'])
  })

  it('shows only executed workout laps, excludes repeat controls, and supports manual sorting', async () => {
    getActivity.mockResolvedValueOnce({
      ...noData,
      laps: [
        { lapNumber: 3, distanceMeters: 500, durationSeconds: 180, averageSpeedMetersPerSecond: null, averageHeartRate: 140, averageCadence: null, ascentMeters: null, descentMeters: null, workoutStepIndex: 2, repetitionNumber: 1, startElapsedSeconds: 300, endElapsedSeconds: 480, startDistanceMeters: 1500, endDistanceMeters: 2000 },
        { lapNumber: 1, distanceMeters: 1000, durationSeconds: 360, averageSpeedMetersPerSecond: null, averageHeartRate: 130, averageCadence: null, ascentMeters: null, descentMeters: null, workoutStepIndex: 0, repetitionNumber: null, startElapsedSeconds: 0, endElapsedSeconds: 360, startDistanceMeters: 0, endDistanceMeters: 1000 },
        { lapNumber: 2, distanceMeters: 1000, durationSeconds: 240, averageSpeedMetersPerSecond: null, averageHeartRate: 155, averageCadence: null, ascentMeters: null, descentMeters: null, workoutStepIndex: 1, repetitionNumber: 1, startElapsedSeconds: 120, endElapsedSeconds: 360, startDistanceMeters: 500, endDistanceMeters: 1500 },
      ],
      workoutSteps: [
        { stepIndex: 0, name: null, durationType: 'distance', plannedDurationSeconds: null, plannedDistanceMeters: 1000, repeatFromStepIndex: null, repeatCount: null, intensity: 'warmup' },
        { stepIndex: 1, name: null, durationType: 'distance', plannedDurationSeconds: null, plannedDistanceMeters: 1000, repeatFromStepIndex: null, repeatCount: null, intensity: 'active', targetType: 'heart_rate', targetZone: null, targetLow: 150, targetHigh: 165, targetUnit: 'bpm' },
        { stepIndex: 2, name: null, durationType: 'distance', plannedDurationSeconds: null, plannedDistanceMeters: 500, repeatFromStepIndex: null, repeatCount: null, intensity: 'recovery' },
        { stepIndex: 3, name: null, durationType: 'repeat_until_steps_cmplt', plannedDurationSeconds: null, plannedDistanceMeters: null, repeatFromStepIndex: 1, repeatCount: 3, intensity: null },
        { stepIndex: 4, name: null, durationType: 'distance', plannedDurationSeconds: null, plannedDistanceMeters: 1000, repeatFromStepIndex: null, repeatCount: null, intensity: 'cooldown' },
      ],
    })
    const wrapper = await mountDetail()
    const table = wrapper.get('[data-testid="workout-intervals"] table')

    expect(table.text()).toContain('Einlaufen')
    expect(table.text()).toContain('Belastung')
    expect(table.text()).toContain('Erholung')
    expect(table.text()).toContain('150–165 bpm')
    expect(table.text()).not.toContain('repeat_until_steps_cmplt')
    expect(table.findAll('tbody tr').map((row) => row.find('td').text())).toEqual(['1', '2', '3'])

    await wrapper.get('select[aria-label="Workout sortieren nach"]').setValue('duration')
    await wrapper.get('select[aria-label="Sortierrichtung"]').setValue('desc')
    expect(table.findAll('tbody tr').map((row) => row.find('td').text())).toEqual(['1', '2', '3'])
    await wrapper.get('select[aria-label="Sortierrichtung"]').setValue('asc')
    expect(table.findAll('tbody tr').map((row) => row.find('td').text())).toEqual(['3', '2', '1'])
  })

  it('selects a stable workout row after sorting and resets the synchronized zoom', async () => {
    getActivity.mockResolvedValueOnce(interactiveDetail())
    const wrapper = await mountDetail()
    const rows = () => wrapper.findAll('[data-testid="workout-intervals"] tbody tr')

    expect(wrapper.get('[data-testid="workout-intervals"]').text()).toContain('Pace: 5:15–5:25 min/km')
    await wrapper.get('select[aria-label="Workout sortieren nach"]').setValue('duration')
    await wrapper.get('select[aria-label="Sortierrichtung"]').setValue('desc')
    const selected = rows().find((row) => row.text().includes('Schnell'))!
    await selected.trigger('click')

    expect(selected.attributes('aria-selected')).toBe('true')
    expect(selected.classes()).toContain('selected')
    expect(chartsMock.instances.length).toBeGreaterThan(1)
    expect(chartsMock.instances.every((chart) => chart.dispatchAction.mock.calls.some((call: any[]) =>
      call[0].type === 'dataZoom' && call[0].startValue === 47.5 && call[0].endValue === 102.5))).toBe(true)

    await wrapper.get('button[aria-label="Gesamtes Training anzeigen"]').trigger('click')
    expect(rows().every((row) => row.attributes('aria-selected') === 'false')).toBe(true)
    expect(chartsMock.instances.every((chart) => chart.dispatchAction.mock.calls.some((call: any[]) =>
      call[0].type === 'dataZoom' && call[0].startValue === 0 && call[0].endValue === 200))).toBe(true)
  })

  it('adds target bands and selects the interval from a chart x-axis click with an Ist/Ziel tooltip', async () => {
    getActivity.mockResolvedValueOnce(interactiveDetail())
    const wrapper = await mountDetail()
    const pace = chartsMock.instances.find((chart) => chart.getDom().dataset.testid === 'pace-chart')!
    const marks = pace.options.series[0].markLine.data
    expect(marks.filter(Array.isArray)).toHaveLength(2)
    expect(marks.find((mark: any) => !Array.isArray(mark) && mark.name === 'Durchschnitt').yAxis).toBe(1000)
    expect(pace.options.series[0].markArea.data.some((area: Array<{ xAxis: number; yAxis?: number }>) =>
      area[0].xAxis === 50 && area[0].yAxis !== undefined && area[1].xAxis === 100 && area[1].yAxis !== undefined)).toBe(true)
    const tooltip = pace.options.tooltip.formatter([{ data: [75, 340] }])
    expect(tooltip).toContain('Ist: 5:40 min/km')
    expect(tooltip).toContain('Ziel: 5:15–5:25 min/km')
    expect(tooltip).toContain('Referenz: Ø Pace: 16:40 min/km')

    pace.click()
    await flushPromises()
    expect(wrapper.findAll('[data-testid="workout-intervals"] tbody tr')[0].attributes('aria-selected')).toBe('true')
    expect(chartsMock.instances.every((chart) => chart.dispatchAction.mock.calls.some((call: any[]) =>
      call[0].type === 'dataZoom' && call[0].startValue === 47.5 && call[0].endValue === 102.5))).toBe(true)
  })

  it('shows only available Garmin training metrics and hides the section when all are absent', async () => {
    let wrapper = await mountDetail()
    expect(wrapper.find('[data-testid="garmin-training-metrics"]').exists()).toBe(false)

    getActivity.mockResolvedValueOnce({ ...noData, garminTrainingMetrics: { aerobicTrainingEffect: 0, anaerobicTrainingEffect: null, trainingLoad: 175.5 } })
    wrapper = await mountDetail()

    expect(wrapper.find('[data-testid="garmin-training-metrics"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('Aerober Training Effect')
    expect(wrapper.text()).toContain('0')
    expect(wrapper.text()).toContain('Trainingsbelastung')
    expect(wrapper.text()).toContain('175,5')
    expect(wrapper.text()).not.toContain('Anaerober Training Effect')
  })

  it('updates the preview for format and splits, and copies the complete selected content on click', async () => {
    getActivity.mockResolvedValueOnce({ ...noData, activity: { ...noData.activity, distanceMeters: 5000, elapsedSeconds: 1800 }, laps: [{ lapNumber: 1, distanceMeters: 5000, durationSeconds: 1800, averageSpeedMetersPerSecond: null, averageHeartRate: null, averageCadence: null, ascentMeters: null, descentMeters: null }] })
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    const wrapper = await mountDetail()
    const preview = wrapper.get('[aria-label="Vorschau der Trainingszusammenfassung"]')

    expect((wrapper.get('select[aria-label="Format"]').element as HTMLSelectElement).value).toBe('json')
    expect((preview.element as HTMLTextAreaElement).value).toContain('"distance_km": 5')
    expect((preview.element as HTMLTextAreaElement).value).not.toContain('"splits"')
    await wrapper.get('select[aria-label="Format"]').setValue('yaml')
    await wrapper.get('input[aria-label="Runden/Splits hinzufügen"]').setValue(true)
    expect((preview.element as HTMLTextAreaElement).value).toContain('distance_km: 5')
    expect((preview.element as HTMLTextAreaElement).value).toContain('splits:')

    const selected = (preview.element as HTMLTextAreaElement).value
    await wrapper.get('button[aria-label="Für ChatGPT kopieren"]').trigger('click')
    await flushPromises()
    expect(writeText).toHaveBeenCalledWith(selected)
    expect(wrapper.get('[role="status"]').text()).toBe('Trainingszusammenfassung in die Zwischenablage kopiert.')
  })

  it('reports clipboard failures without claiming the copy succeeded', async () => {
    vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn().mockRejectedValue(new Error('denied')) } })
    const wrapper = await mountDetail()
    await wrapper.get('button[aria-label="Für ChatGPT kopieren"]').trigger('click')
    await flushPromises()

    expect(wrapper.get('[role="alert"]').text()).toContain('Kopieren nicht möglich')
    expect(wrapper.find('[role="status"]').exists()).toBe(false)
  })

  it('shows Garmin activity name, training effect and speed while omitting absent optional metrics', async () => {
    getActivity.mockResolvedValueOnce({
      ...noData,
      activity: { ...noData.activity, distanceMeters: 5000, elapsedSeconds: 1800 },
      garminTrainingMetrics: { aerobicTrainingEffect: 3.7, anaerobicTrainingEffect: 0, trainingLoad: 191.5 },
      garminActivityMetrics: { activityName: 'Morning run', averageSpeedMetersPerSecond: 2.5 },
    })
    const wrapper = await mountDetail()

    expect(wrapper.get('h1').text()).toBe('Morning run')
    expect(wrapper.text()).toContain('Gesamtzeit')
    expect(wrapper.get('[data-testid="garmin-training-metrics"]').text()).toContain('3,7')
    expect(wrapper.get('[data-testid="garmin-training-metrics"]').text()).toContain('191,5')
    expect(wrapper.text()).toContain('9 km/h')
    expect(wrapper.text()).not.toContain('Max. Geschwindigkeit')
    expect(wrapper.text()).not.toContain('Ruhekalorien')
  })
})

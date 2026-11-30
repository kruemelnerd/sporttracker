# M9.6 – Aktivitätsstatistiken und Detailseite Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Reorganize activity details into a fast overview and a complete, compact training review using only confirmed existing FIT/Garmin data.

**Architecture:** Keep existing FIT/API persistence unchanged. Put formatting and record aggregation in `activityDetail.ts`, render grouped metrics in a small Vue component, and reorganize the current detail view without replacing its map, intervals, laps, chart interactions, or export behavior. Fix the independent M5 E2E fixture date so the required suite works beyond its former six-week window.

**Tech Stack:** Vue 3, TypeScript, Vitest, Playwright, ECharts 6, existing Spring Boot/FIT API.

**Spec:** `docs/superpowers/specs/2026-11-29-m9-6-activity-statistics-design.md`

## Global Constraints

- Preserve FIT/Garmin original values and only aggregate existing records when the source data supports a documented, testable result.
- Keep the current API and database schema; add no Garmin integration or dependency.
- Keep UTC instants internal and use existing configured timezone behavior for presentation.
- Keep FIT/GPS/personal data local; use only the test runner's verified isolated database.
- Work on `feat/m9-6-activity-statistics`; do not merge or deploy.

## Review Focus

- Sparse/irregular or missing record data must not produce invented averages: Task 2 tests missing samples, non-finite values, repeated timestamps and rejected long gaps.
- Invalid/zero distances and times must not produce pace or speed: Task 2 tests null, zero and invalid inputs.
- Empty details and absent sensors must not render empty groups or open disclosures: Task 3 tests absent data and initially closed sections.
- Average chart references must not replace workout target marks or alter linked zoom/click behavior: Task 4 tests target bands, tooltip values, selection and reset.
- The M5 dashboard fixture must remain inside the rolling six-week window: Task 1 asserts its date and visible distance summary.

---

### Task 1: Repair the time-sensitive M5 E2E fixture

**Files:**
- Modify: `frontend/tests/e2e/m5-accessibility.spec.ts`

**Interfaces:**
- Consumes: the existing `routeData(page)` fixture and dashboard `total-distance` test id.
- Produces: a test activity timestamp guaranteed to be within the dashboard's rolling six-week window.

- [x] **Step 1: Keep the visible regression assertion**

Keep the existing `total-distance` visibility assertion and assert it reads `5.00 km`; this already fails on the expired fixture without adding a test-only date-window rule.

- [x] **Step 2: Verify the regression**

Run: `./scripts/test-all.sh`
Expected before the fixture fix: the freshness assertion fails because the fixture is dated `2026-10-12T10:00:00Z`, and the dashboard excludes it from the six-week range. This same stale-date failure was observed on `origin/main` at `88e3844`.

- [x] **Step 3: Keep the fixture current**

Set its `startTime` to a deterministic recent instant derived at test runtime (for example, 24 hours before `Date.now()`), so it remains inside the six-week window without being in the future.

- [x] **Step 4: Verify**

Run the M5 E2E test through the isolated `./scripts/test-all.sh` runner after implementation; expect its dashboard distance assertion to pass at every configured viewport.

### Task 2: Add precise time formatting and safe record statistics

**Files:**
- Modify: `frontend/src/activityDetail.ts`
- Test: `frontend/src/activityDetail.test.ts`
- Modify: `frontend/src/workoutIntervals.ts`
- Test: `frontend/src/workoutIntervals.test.ts`
- Modify: `frontend/src/views/ActivityDetailView.vue`

**Interfaces:**
- Produces: `formatDuration(seconds: number | null): string`, always `hh:mm:ss`.
- Produces: `recordStatistics(records: ActivityRecord[]): RecordStatistics`, with `averageStepLengthMeters`, `averageVerticalOscillationCentimeters`, `averageVerticalRatioPercent`, `averageGroundContactTimeMilliseconds`, `averageGroundContactBalancePercent`, `averageTemperatureCelsius`, `minimumTemperatureCelsius` and `maximumTemperatureCelsius`, each nullable.
- Record averages use adjacent records with finite values and increasing `elapsedSeconds`; exclude intervals over twice the median positive record interval, bridge no missing records, and require at least two contributing intervals. Average line values are marked as derived from records.

- [x] **Step 1: Write failing tests**

In `activityDetail.test.ts`, assert `formatDuration(4466) === '01:14:26'`, sub-hour/padded values, null handling, and rounded seconds; verify moving pace is the reciprocal of distance/moving-time speed and both use the same input values. Assert expected time-weighted means from three regular records, °C min/max, unit preservation, and `null` for missing, non-finite, repeated-time or long-gap-only samples. In `workoutIntervals.test.ts`, assert interval durations also use `hh:mm:ss`.

- [x] **Step 2: Verify RED**

Run: `cd frontend && npm run test:unit -- src/activityDetail.test.ts`
Expected: failures for the missing formatter/aggregation behavior.

- [x] **Step 3: Implement the formatter and record aggregation**

Normalize only units already represented in the API; use measured samples and the approved gap rule, with no interpolation across a missing record. Reuse `formatDuration` for activity, lap and workout-interval duration display.

- [x] **Step 4: Verify GREEN**

Run `cd frontend && npm run test:unit -- src/activityDetail.test.ts src/workoutIntervals.test.ts`; expect time, moving-pace and aggregation tests to pass.

### Task 3: Reorganize the detail page and compact statistics/export sections

**Files:**
- Create: `frontend/src/components/ActivityStatistics.vue`
- Modify: `frontend/src/components/TrainingSummaryExport.vue`
- Modify: `frontend/src/views/ActivityDetailView.vue`
- Test: `frontend/src/views/ActivityDetailView.test.ts`

**Interfaces:**
- `ActivityStatistics.vue` consumes `detail: ActivityDetail` and renders only non-empty groups in the spec's ten categories using compact semantic label/value rows.
- The detail view orders visible sections as analysis, route, charts, optional workout intervals, laps, closed `Alle Statistiken`, then closed `Trainingsdaten exportieren`. Existing timer pauses remain visible with the interval section or directly after it if no interval exists.

- [x] **Step 1: Write failing view tests**

Assert the five header metrics only; section order; `<details>` for statistics/export starts closed and opens on activation; all ten groups render only when data exists; requested measures use the correct units; no empty groups appear; existing interval, pause, lap and JSON/YAML copy behavior remains available.

- [x] **Step 2: Verify RED**

Run: `cd frontend && npm run test:unit -- src/views/ActivityDetailView.test.ts`
Expected: failures for the collapsed sections, order and statistic rows.

- [x] **Step 3: Implement the smallest component/view changes**

Use native `<details>/<summary>` for disclosure, existing theme tokens and `MetricCard` only for the five top metrics. Keep export serialization unchanged.

- [x] **Step 4: Verify GREEN**

Run the focused view test; expect the new assertions and existing export/interval tests to pass.

### Task 4: Add chart references without changing interactions

**Files:**
- Modify: `frontend/src/views/ActivityDetailView.vue`
- Test: `frontend/src/views/ActivityDetailView.test.ts`
- Test: `frontend/tests/e2e/dashboard.spec.ts`

**Interfaces:**
- Use ECharts `markLine` for available average references: pace, heart rate, supported dynamics and temperature; add 50% for ground-contact balance.
- Preserve the existing target `markArea`/`markLine`, tooltip phase/target details, linked `dataZoom`, chart-click interval selection and reset behavior.

- [x] **Step 1: Write failing chart tests**

Assert known averages and the 50% reference exist, absent series have no reference, tooltips name the measured and reference values, and existing interval target marks, chart selection, synchronized zoom and reset are unchanged.

- [x] **Step 2: Verify RED**

Run the focused view test; expect missing average references/tooltip labels.

- [x] **Step 3: Add reference lines and concise legend**

Compose average marks with existing workout target marks; do not add power-state or run/walk charts because no confirmed source exists.

- [x] **Step 4: Verify GREEN**

Run the focused view test and the existing chart interaction E2E scenario; expect all reference and interaction assertions to pass.

### Task 5: Verify responsive behavior and deliver

**Files:**
- Test: `frontend/tests/e2e/dashboard.spec.ts`
- Modify if needed: files listed in Tasks 1–4 only.

- [x] **Step 1: Add desktop/mobile acceptance assertions**

At 375px and 1024px, assert the five-metric overview and closed disclosures fit without horizontal page overflow; opening statistics/export remains usable and does not break chart/table interactions.

- [x] **Step 2: Run required checks**

Run from repository root: `./scripts/test-all.sh`
Expected: all security, backend, frontend, and Playwright checks pass against that script's uniquely named, identity-verified test database.

- [x] **Step 3: Build packaged application and check whitespace**

Run: `cd backend && ./gradlew bootJar`
Expected: successful backend jar and packaged frontend build.

Run from repository root: `git diff --check`
Expected: no whitespace errors.

- [ ] **Step 4: Review and deliver**

Review the complete diff and stage only task files. Commit the M5 test correction and feature changes in cohesive commits after all required checks pass; push `feat/m9-6-activity-statistics` to `origin`, verify the remote commit, check/create one PR against `main`, and report CI status. Do not merge or deploy.

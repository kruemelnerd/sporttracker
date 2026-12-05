<template>
  <section class="import-view">
    <header class="page-heading">
      <div><h1>FIT-Dateien importieren</h1><p>Importiere deine Läufe direkt aus FIT-Dateien.</p></div>
      <a href="/">Zur Übersicht</a>
    </header>
    <section class="intervals-card garmin-card" aria-labelledby="garmin-title" data-testid="garmin-card">
      <div class="intervals-heading">
        <div><h2 id="garmin-title">Garmin Connect</h2><p>Primäre FIT-Quelle</p></div>
        <span class="connection-status" :class="garminState.color" data-testid="garmin-status" role="status" aria-live="polite">
          {{ garminState.label }}
        </span>
      </div>
      <p v-if="garminStatus && !garminStatus.enabled" class="intervals-hint">Die Garmin-Integration ist in dieser Installation deaktiviert.</p>
      <p v-else-if="garminStatus?.enabled && !garminStatus.apiKeyPresent" class="intervals-hint">Der Garmin-Zugangsschlüssel fehlt auf dem Server.</p>
      <p v-else-if="garminStatus && !garminStatus.configured" class="intervals-hint">Die Garmin-Konfiguration ist unvollständig. Bitte die Serverkonfiguration prüfen.</p>
      <p v-else-if="garminLoading" class="intervals-hint" role="status">Status wird geladen …</p>
      <p v-else-if="garminStatus?.running" class="intervals-hint" role="status" aria-live="polite">Synchronisierung läuft …</p>
      <p v-else-if="garminState.overdue" class="intervals-hint" role="status">Seit über 60 Minuten wurde kein automatischer Synchronisierungsversuch gestartet.</p>
      <p class="sync-time">Letzter Synchronisierungsversuch: <time v-if="garminStatus?.lastAttemptAt">{{ formatSyncTime(garminStatus.lastAttemptAt) }}</time><span v-else>Noch kein Versuch</span></p>
      <p class="sync-time">Letzte erfolgreiche Synchronisierung: <time v-if="garminStatus?.lastSuccessfulSyncAt">{{ formatSyncTime(garminStatus.lastSuccessfulSyncAt) }}</time><span v-else>Noch keine erfolgreiche Synchronisierung</span></p>
      <p v-if="garminStatus?.lastResult" class="sync-time">Ergebnis des letzten Versuchs: {{ garminStatus.lastResult.failed ? 'Fehlgeschlagen' : 'Abgeschlossen' }}</p>
      <section v-if="garminStatus?.lastResult" class="intervals-result" data-testid="garmin-result" aria-live="polite">
        <p>{{ garminStatus.lastResult.checked }} geprüft · {{ garminStatus.lastResult.imported }} neu · {{ garminStatus.lastResult.alreadyPresent }} bereits vorhanden</p>
        <p v-if="garminStatus.lastResult.skipped">{{ garminStatus.lastResult.skipped }} übersprungen</p>
      </section>
      <p v-if="garminStatus?.lastResult?.failed" class="intervals-error" data-testid="garmin-error" role="alert">{{ garminStatus.lastResult.error || `${garminStatus.lastResult.failed} Aktivitäten fehlgeschlagen.` }}</p>
      <p v-if="garminError" class="intervals-error" data-testid="garmin-error" role="alert">{{ garminError }}</p>
      <p v-if="garminStatus?.automaticSyncSuppressed" class="intervals-hint" role="status">Intervals.icu-Automatik ist deaktiviert, solange Garmin als primäre Auto-Quelle aktiviert ist.</p>
      <p v-if="garminStatus?.retryAfterUntil" class="sync-time">Erneuter Versuch möglich ab {{ formatSyncTime(garminStatus.retryAfterUntil) }}</p>
      <button class="start-button" data-testid="garmin-sync" type="button"
        :disabled="!garminStatus?.configured || garminStatus.running || garminSubmitting || isGarminRateLimited || managementBusy"
        @click="syncGarmin">Jetzt synchronisieren</button>
    </section>
    <section class="intervals-card" aria-labelledby="intervals-title" data-testid="intervals-card">
      <div class="intervals-heading">
        <div><h2 id="intervals-title">Automatischer Import</h2><p>Intervals.icu</p></div>
        <span class="connection-status" :class="{ connected: intervalsStatus?.configured }" data-testid="intervals-status" role="status" aria-live="polite">
          {{ intervalsStatus?.configured ? '● Verbunden' : intervalsStatus ? '○ Nicht konfiguriert' : intervalsLoading ? 'Status wird geladen' : 'Status nicht verfügbar' }}
        </span>
      </div>
      <p v-if="intervalsStatus && !intervalsStatus.configured" class="intervals-hint">API-Key über <code>INTERVALS_ICU_API_KEY</code> konfigurieren und <code>INTERVALS_ICU_ENABLED=true</code> setzen.</p>
      <p v-if="intervalsStatus?.automaticSyncSuppressed" class="intervals-hint" role="status">Automatische Synchronisierung pausiert: Garmin ist die primäre Quelle. Manueller Intervals.icu-Import bleibt verfügbar.</p>
      <p v-if="intervalsLoading" class="intervals-hint" role="status">Status wird geladen …</p>
      <p v-if="intervalsStatus?.configured && intervalsStatus.running" class="intervals-hint" role="status" aria-live="polite">Synchronisierung läuft …</p>
      <p class="sync-time">Letzte Synchronisation: <time v-if="intervalsStatus?.lastSuccessfulSyncAt">{{ formatSyncTime(intervalsStatus.lastSuccessfulSyncAt) }}</time><span v-else>Noch keine erfolgreiche Synchronisation</span></p>
      <section v-if="intervalsStatus?.lastResult" class="intervals-result" data-testid="intervals-result" aria-live="polite">
        <p>{{ intervalsStatus.lastResult.checked }} {{ intervalsStatus.lastResult.checked === 1 ? 'Aktivität' : 'Aktivitäten' }} geprüft · {{ intervalsStatus.lastResult.imported }} {{ intervalsStatus.lastResult.imported === 1 ? 'neuer Lauf importiert' : 'neue Läufe importiert' }} · {{ intervalsStatus.lastResult.alreadyPresent }} bereits vorhanden</p>
        <p v-if="intervalsStatus.lastResult.skipped">{{ intervalsStatus.lastResult.skipped }} übersprungen</p>
        <ul v-if="intervalsStatus.lastResult.activities.length" class="intervals-activity-results">
          <li v-for="(activity, index) in intervalsStatus.lastResult.activities" :key="`${activity.externalId ?? 'sync'}-${index}`" :class="{ failed: activity.status === 'FAILED' }">
            {{ activity.message }}
          </li>
        </ul>
      </section>
      <p v-if="intervalsStatus?.lastResult?.failed" class="intervals-error" data-testid="intervals-error" role="alert">
        {{ intervalsStatus.lastResult.error || `${intervalsStatus.lastResult.failed} Aktivitäten konnten nicht verarbeitet werden.` }}
      </p>
      <p v-if="intervalsError" class="intervals-error" data-testid="intervals-error" role="alert">{{ intervalsError }}</p>
      <p v-if="intervalsStatus?.retryAfterUntil" class="sync-time">Erneuter Versuch möglich ab {{ formatSyncTime(intervalsStatus.retryAfterUntil) }}</p>
      <button class="start-button" data-testid="intervals-sync" type="button"
        :disabled="!intervalsStatus?.configured || intervalsStatus.running || intervalsSubmitting || isRateLimited || managementBusy"
        @click="syncIntervals">Jetzt synchronisieren</button>
    </section>
    <section class="upload-panel" aria-labelledby="upload-title">
      <h2 id="upload-title">Dateien auswählen</h2>
      <label class="file-picker">
        FIT-Dateien (.fit)
        <input ref="picker" data-testid="fit-picker" type="file" accept=".fit" multiple aria-label="FIT-Dateien auswählen" @change="select" />
      </label>
      <button
        class="drop-zone"
        data-testid="fit-drop-zone"
        type="button"
        aria-label="FIT-Dateien hier ablegen oder Dateien auswählen"
        @click="picker?.click()"
        @dragover.prevent
        @drop.prevent="drop"
      >
        FIT-Dateien hier ablegen oder Dateien oben auswählen. Mehrere Dateien möglich.
      </button>
      <p v-if="selectionError" role="alert">{{ selectionError }}</p>
      <p v-if="selected.length" data-testid="selection-count" role="status" aria-live="polite">
        {{ selected.length }} {{ selected.length === 1 ? 'Datei' : 'Dateien' }} ausgewählt
      </p>
      <button class="start-button" data-testid="start-import" type="button" :disabled="!selected.length || managementBusy" @click="startImport">
        Import starten
      </button>
    </section>
    <section v-if="managementStatus?.enabled" class="intervals-card management-card" aria-labelledby="management-title" data-testid="data-management">
      <div class="intervals-heading">
        <div><h2 id="management-title">Daten verwalten</h2><p>Destruktive Änderungen erst nach aktueller Vorschau und ausdrücklicher Bestätigung.</p></div>
        <span class="connection-status" role="status">{{ managementStatus.pendingFileDeletions }} Dateibereinigungen ausstehend</span>
      </div>
      <p v-if="managementError" class="intervals-error" role="alert" data-testid="management-error">{{ managementError }}</p>
      <div class="management-actions" aria-label="Löschaktionen">
        <button v-for="item in deletionActions" :key="item.action" class="retry-button" :data-testid="`delete-${item.action}`"
          type="button" :disabled="managementBusy || externalBusy" @click="previewDeletion(item.action)">{{ item.label }}</button>
      </div>
      <p v-if="managementStatus.garminPaused" class="intervals-hint" role="status">
        Garmin-Synchronisierung ist dauerhaft pausiert.
        <button class="text-button" data-testid="resume-GARMIN" type="button" :disabled="managementBusy" @click="resumeSync('GARMIN')">Garmin ausdrücklich wieder freigeben</button>
      </p>
      <p v-if="managementStatus.intervalsPaused" class="intervals-hint" role="status">
        Intervals.icu-Synchronisierung ist dauerhaft pausiert.
        <button class="text-button" data-testid="resume-INTERVALS_ICU" type="button" :disabled="managementBusy" @click="resumeSync('INTERVALS_ICU')">Intervals.icu ausdrücklich wieder freigeben</button>
      </p>
      <section v-if="deletionPreview" class="management-preview" aria-label="Löschvorschau" data-testid="delete-preview" aria-live="polite">
        <h3>{{ actionLabel(deletionPreview.action) }} – Vorschau</h3>
        <p>{{ deletionPreview.deletableActivities }} wird{{ deletionPreview.deletableActivities === 1 ? '' : 'en' }} gelöscht · {{ deletionPreview.protectedActivities }} geschützt</p>
        <p>{{ deletionPreview.ambiguousActivities }} mehrdeutig · {{ deletionPreview.sourceAssociations }} Quellzuordnungen · {{ deletionPreview.records }} Records · {{ deletionPreview.laps }} Runden · {{ deletionPreview.importFiles }} Importdateien</p>
        <p v-if="deletionPreview.trainingPlans">{{ deletionPreview.trainingPlans }} Trainingspläne, {{ deletionPreview.trainingPhases }} Phasen und {{ deletionPreview.plannedSessions }} Einheiten betroffen</p>
        <p>{{ deletionPreview.preservedData }}</p>
        <p class="intervals-error">Dieser Vorgang ist nicht rückgängig zu machen. Erstelle vorher ein Backup.</p>
        <label class="phrase-field">Zur Bestätigung <strong>{{ phraseFor(deletionPreview.action) }}</strong>
          <input data-testid="delete-phrase" v-model="confirmationPhrase" autocomplete="off" :disabled="managementBusy" :aria-label="`Bestätigungsphrase ${phraseFor(deletionPreview.action)}`" />
        </label>
        <div class="management-actions">
          <button class="start-button" data-testid="delete-confirm" type="button"
            :disabled="confirmationPhrase !== phraseFor(deletionPreview.action) || managementBusy || externalBusy" @click="confirmDeletion">Bestätigen und löschen</button>
          <button class="retry-button" type="button" :disabled="managementBusy" @click="cancelDeletion">Abbrechen</button>
        </div>
      </section>
      <section v-if="deletionResult" class="intervals-result" data-testid="delete-result" aria-live="polite">
        <h3>Ergebnis: {{ actionLabel(deletionResult.action) }}</h3>
        <p>{{ deletionResult.activitiesDeleted }} {{ deletionResult.activitiesDeleted === 1 ? 'Aktivität' : 'Aktivitäten' }} gelöscht · {{ deletionResult.activitiesProtected }} geschützt · {{ deletionResult.sourceAssociationsDeleted }} Quellzuordnungen entfernt</p>
        <p>{{ deletionResult.recordsDeleted }} Records · {{ deletionResult.lapsDeleted }} Runden · {{ deletionResult.importFilesDeleted }} Importdateien gelöscht</p>
        <p v-if="deletionResult.trainingPlansDeleted">{{ deletionResult.trainingPlansDeleted }} Trainingspläne · {{ deletionResult.trainingPhasesDeleted }} Phasen · {{ deletionResult.plannedSessionsDeleted }} Einheiten entfernt</p>
        <p v-if="deletionResult.filesPending || deletionResult.filesFailed" class="intervals-error" role="alert">Dateibereinigung: {{ deletionResult.filesPending }} ausstehend, {{ deletionResult.filesFailed }} fehlgeschlagen. Sie wird später erneut versucht.</p>
      </section>
    </section>
    <p v-if="batchError" data-testid="batch-error" role="alert">{{ batchError.message }}</p>
    <section v-if="queue.length" aria-labelledby="queue-title">
      <h2 id="queue-title">Importverlauf</h2>
      <ol class="queue" aria-label="Importverlauf">
        <li v-for="item in queue" :key="item.id" :data-testid="`import-row-${item.file.name}`">
          <strong class="file-name">{{ item.file.name }}</strong>
          <span class="queue-state">{{ item.state }}</span>
          <ImportOutcomeBadge v-if="isOutcome(item.state)" :status="item.state" />
          <span class="queue-message" :role="item.state === 'FAILED' || item.state === 'INVALID' ? 'alert' : 'status'">{{ item.message }}</span>
          <button v-if="item.state === 'FAILED'" class="retry-button" :data-testid="`retry-${item.file.name}`" type="button" @click="retry(item)">Erneut versuchen</button>
        </li>
      </ol>
    </section>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { confirmDataDeletion, getDataManagementStatus, getGarminStatus, getIntervalsIcuStatus, importFits, previewDataDeletion, resumeDataSync, startGarminSync, startIntervalsIcuSync, type DataDeletionPreview, type DataDeletionResult, type DataManagementAction, type DataManagementStatus, type GarminStatus, type ImportBatchError, type ImportOutcome, type IntervalsIcuStatus } from '../api'
import ImportOutcomeBadge from '../components/ImportOutcomeBadge.vue'

type QueueState = 'PENDING' | 'PROCESSING' | ImportOutcome['status']
type QueueItem = { id: number; file: File; state: QueueState; message: string }

const picker = ref<HTMLInputElement | null>(null)
const queue = ref<QueueItem[]>([])
const selected = ref<QueueItem[]>([])
const batchError = ref<ImportBatchError | null>(null)
const selectionError = ref('')
const intervalsStatus = ref<IntervalsIcuStatus | null>(null)
const intervalsLoading = ref(true)
const intervalsSubmitting = ref(false)
const intervalsError = ref('')
const garminStatus = ref<GarminStatus | null>(null)
const garminLoading = ref(true)
const garminSubmitting = ref(false)
const garminError = ref('')
const managementStatus = ref<DataManagementStatus | null>(null)
const managementError = ref('')
const managementBusy = ref(false)
const activeUpload = ref(false)
const deletionPreview = ref<DataDeletionPreview | null>(null)
const deletionResult = ref<DataDeletionResult | null>(null)
const confirmationPhrase = ref('')
const deletionActions: { action: DataManagementAction; label: string }[] = [
  { action: 'DELETE_GARMIN', label: 'Garmin-Daten löschen' },
  { action: 'DELETE_INTERVALS_ICU', label: 'Intervals.icu-Daten löschen' },
  { action: 'DELETE_ACTIVITIES', label: 'Alle Aktivitäten löschen' },
  { action: 'RESET_APPLICATION_DATA', label: 'Alle Anwendungsdaten zurücksetzen' },
]
const externalBusy = computed(() => activeUpload.value || garminSubmitting.value || intervalsSubmitting.value
  || !!garminStatus.value?.running || !!intervalsStatus.value?.running)
let intervalsPoll: number | undefined
let garminPoll: number | undefined
let nextId = 1
const isOutcome = (state: QueueState): state is ImportOutcome['status'] =>
  !['PENDING', 'PROCESSING'].includes(state)

const isRateLimited = computed(() => !!intervalsStatus.value?.retryAfterUntil && Date.parse(intervalsStatus.value.retryAfterUntil) > Date.now())
const isGarminRateLimited = computed(() => !!garminStatus.value?.retryAfterUntil && Date.parse(garminStatus.value.retryAfterUntil) > Date.now())
const garminState = computed(() => {
  const status = garminStatus.value
  const overdue = !!status?.configured && !isGarminRateLimited.value
    && !status.running && !!status.lastAutomaticSyncTriggerAt
    && Date.now() - Date.parse(status.lastAutomaticSyncTriggerAt) > Math.max(60 * 60_000, status.syncIntervalSeconds * 2_000)
  if (!status) return { label: garminLoading.value ? 'Status wird geladen' : 'Status nicht verfügbar', color: '', overdue: false }
  if (!status.enabled) return { label: 'Garmin deaktiviert', color: '', overdue: false }
  if (!status.apiKeyPresent) return { label: 'API-Key fehlt', color: 'error', overdue: false }
  if (!status.configured) return { label: 'Konfiguration unvollständig', color: 'warning', overdue: false }
  if (status.running) return { label: 'Synchronisierung läuft', color: 'running', overdue: false }
  if (isGarminRateLimited.value) return { label: 'Synchronisierung pausiert', color: 'warning', overdue: false }
  if (status.lastResult?.failed) return { label: 'Synchronisierung fehlgeschlagen', color: 'error', overdue: false }
  if (overdue) return { label: 'Synchronisierung überfällig', color: 'warning', overdue: true }
  if (status.connected) return { label: 'Verbindung bestätigt', color: 'connected', overdue: false }
  return { label: 'Konfiguriert, noch nicht verbunden', color: '', overdue: false }
})

const phrases: Record<DataManagementAction, string> = {
  DELETE_GARMIN: 'GARMIN LÖSCHEN',
  DELETE_INTERVALS_ICU: 'INTERVALS. ICU LÖSCHEN',
  DELETE_ACTIVITIES: 'ALLE AKTIVITÄTEN LÖSCHEN',
  RESET_APPLICATION_DATA: 'ALLE ANWENDUNGSDATEN LÖSCHEN',
}
function phraseFor(action: DataManagementAction) { return phrases[action] }
function actionLabel(action: DataManagementAction) { return deletionActions.find((item) => item.action === action)?.label ?? action }

async function loadManagementStatus() {
  try { managementStatus.value = await getDataManagementStatus() }
  catch { managementStatus.value = null }
}

async function previewDeletion(action: DataManagementAction) {
  managementBusy.value = true
  managementError.value = ''
  deletionResult.value = null
  confirmationPhrase.value = ''
  try { deletionPreview.value = await previewDataDeletion(action) }
  catch (error) { managementError.value = error instanceof Error ? error.message : 'Vorschau konnte nicht geladen werden.' }
  finally { managementBusy.value = false }
}

async function confirmDeletion() {
  const preview = deletionPreview.value
  if (!preview || confirmationPhrase.value !== phraseFor(preview.action) || externalBusy.value || managementBusy.value) return
  managementBusy.value = true
  managementError.value = ''
  try {
    deletionResult.value = await confirmDataDeletion(preview.action, preview.token, confirmationPhrase.value)
    deletionPreview.value = null
    confirmationPhrase.value = ''
    await Promise.all([loadManagementStatus(), loadGarminStatus(), loadIntervalsStatus()])
  } catch (error) { managementError.value = error instanceof Error ? error.message : 'Löschen fehlgeschlagen.' }
  finally { managementBusy.value = false }
}

function cancelDeletion() { deletionPreview.value = null; confirmationPhrase.value = ''; managementError.value = '' }

async function resumeSync(provider: 'GARMIN' | 'INTERVALS_ICU') {
  managementBusy.value = true
  managementError.value = ''
  try { await resumeDataSync(provider); await loadManagementStatus() }
  catch (error) { managementError.value = error instanceof Error ? error.message : 'Synchronisierung konnte nicht freigegeben werden.' }
  finally { managementBusy.value = false }
}

function formatSyncTime(value: string) {
  return new Intl.DateTimeFormat('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(value))
}

function pollWhileRunning() {
  if (intervalsPoll !== undefined) window.clearTimeout(intervalsPoll)
  if (intervalsStatus.value?.running) intervalsPoll = window.setTimeout(() => { void loadIntervalsStatus() }, 2000)
  else if (isRateLimited.value && intervalsStatus.value?.retryAfterUntil) {
    const wait = Math.min(Date.parse(intervalsStatus.value.retryAfterUntil) - Date.now() + 50, 2_147_000_000)
    intervalsPoll = window.setTimeout(() => { void loadIntervalsStatus() }, Math.max(0, wait))
  }
}

async function loadIntervalsStatus() {
  try {
    intervalsStatus.value = await getIntervalsIcuStatus()
    intervalsError.value = ''
    pollWhileRunning()
  } catch {
    intervalsError.value = 'Intervals.icu-Status konnte nicht geladen werden.'
    pollWhileRunning()
  } finally {
    intervalsLoading.value = false
  }
}

async function syncIntervals() {
  if (!intervalsStatus.value?.configured || intervalsStatus.value.running || intervalsSubmitting.value || isRateLimited.value) return
  intervalsSubmitting.value = true
  intervalsError.value = ''
  try {
    intervalsStatus.value = await startIntervalsIcuSync()
    pollWhileRunning()
  } catch {
    intervalsError.value = 'Synchronisierung konnte nicht gestartet werden.'
  } finally {
    intervalsSubmitting.value = false
  }
}

function pollGarmin() {
  if (garminPoll !== undefined) window.clearTimeout(garminPoll)
  if (garminStatus.value?.running) garminPoll = window.setTimeout(() => { void loadGarminStatus() }, 2000)
  else if (isGarminRateLimited.value && garminStatus.value?.retryAfterUntil) {
    const wait = Math.min(Date.parse(garminStatus.value.retryAfterUntil) - Date.now() + 50, 2_147_000_000)
    garminPoll = window.setTimeout(() => { void loadGarminStatus() }, Math.max(0, wait))
  } else if (garminStatus.value?.configured && garminStatus.value.lastAutomaticSyncTriggerAt) {
    const threshold = Math.max(60 * 60_000, garminStatus.value.syncIntervalSeconds * 2_000)
    const wait = garminState.value.overdue ? 60_000
      : Date.parse(garminStatus.value.lastAutomaticSyncTriggerAt) + threshold - Date.now() + 50
    garminPoll = window.setTimeout(() => { void loadGarminStatus() }, Math.max(0, wait))
  }
}

async function loadGarminStatus() {
  try {
    garminStatus.value = await getGarminStatus()
    garminError.value = ''
  } catch {
    garminError.value = 'Garmin Connect-Status konnte nicht geladen werden.'
  } finally {
    garminLoading.value = false
    pollGarmin()
  }
}

async function syncGarmin() {
  if (!garminStatus.value?.configured || garminStatus.value.running || garminSubmitting.value || isGarminRateLimited.value) return
  garminSubmitting.value = true
  garminError.value = ''
  try { garminStatus.value = await startGarminSync() }
  catch { garminError.value = 'Garmin-Synchronisierung konnte nicht gestartet werden.' }
  finally { garminSubmitting.value = false; pollGarmin() }
}

onMounted(() => { void loadIntervalsStatus(); void loadGarminStatus(); void loadManagementStatus() })
onBeforeUnmount(() => {
  if (intervalsPoll !== undefined) window.clearTimeout(intervalsPoll)
  if (garminPoll !== undefined) window.clearTimeout(garminPoll)
})

const messageFor = (outcome: ImportOutcome) => {
  if (outcome.status === 'IMPORTED') return 'Erfolgreich importiert.'
  if (outcome.status === 'DUPLICATE') return 'Diese Datei wurde bereits importiert.'
  if (outcome.status === 'SKIPPED_NON_RUN') return 'Übersprungen: Die Datei enthält kein Lauftraining.'
  if (outcome.status === 'INVALID') return 'Ungültige FIT-Datei; sie wurde nicht importiert.'
  return 'Import fehlgeschlagen. Du kannst es erneut versuchen.'
}

function addFiles(files: File[]) {
  selectionError.value = files.some((file) => !file.name.toLowerCase().endsWith('.fit'))
    ? 'Nur .fit-Dateien können importiert werden.'
    : ''
  const items = files.filter((file) => file.name.toLowerCase().endsWith('.fit'))
    .map((file) => ({ id: nextId++, file, state: 'PENDING' as const, message: 'Import starten, um die ausgewählten Dateien zu verarbeiten.' }))
  queue.value.push(...items)
  selected.value.push(...items)
}

function startImport() {
  const items = [...selected.value]
  if (!items.length) return
  selected.value = []
  void upload(items)
}

async function upload(items: QueueItem[]) {
  activeUpload.value = true
  items.forEach((item) => { item.state = 'PROCESSING'; item.message = 'Import wird verarbeitet …' })
  batchError.value = null
  try {
    const result = await importFits(items.map((item) => item.file))
    if (result.batchError) {
      batchError.value = result.batchError
      items.forEach((item) => { item.state = 'PENDING'; item.message = 'Warte auf eine korrigierte Auswahl.' })
      selected.value.push(...items)
      return
    }
    items.forEach((item, index) => applyOutcome(item, result.outcomes[index]))
  } catch {
    items.forEach((item) => { item.state = 'FAILED'; item.message = 'Import fehlgeschlagen. Erneut versuchen.' })
  } finally {
    activeUpload.value = false
  }
}

function applyOutcome(item: QueueItem, outcome: ImportOutcome | undefined) {
  if (!outcome) {
    item.state = 'FAILED'
    item.message = 'Der Server hat kein Ergebnis für diese Datei zurückgegeben. Erneut versuchen.'
    return
  }
  item.state = outcome.status
  item.message = messageFor(outcome)
}

function select(event: Event) {
  const files = Array.from((event.target as HTMLInputElement).files ?? [])
  if (files.length) addFiles(files)
  ;(event.target as HTMLInputElement).value = ''
}

function drop(event: DragEvent) {
  const files = Array.from(event.dataTransfer?.files ?? [])
  if (files.length) addFiles(files)
}

async function retry(item: QueueItem) {
  if (item.state !== 'FAILED') return
  await upload([item])
}
</script>

<style scoped>
.import-view { display: grid; gap: 1.5rem; }
.intervals-card { display: grid; gap: .75rem; padding: 1.25rem 1.5rem; background: var(--color-surface); border: 1px solid var(--color-border); border-radius: var(--radius-card); }
.intervals-heading { display: flex; align-items: center; justify-content: space-between; gap: 1rem; }
.intervals-heading h2 { margin: 0; color: var(--color-ink); font-size: 1.125rem; }
.intervals-heading p, .sync-time, .intervals-hint, .intervals-result p { margin: .25rem 0 0; color: var(--color-muted); font-size: .9rem; }
.connection-status { color: var(--color-muted); font-size: .875rem; font-weight: 600; white-space: nowrap; }
.connection-status.connected { color: var(--color-accent-strong); }
.connection-status.error { color: var(--color-danger, #a12622); }
.connection-status.warning { color: var(--color-warning); }
.connection-status.running { color: var(--color-info); }
.intervals-hint code { padding: .1rem .25rem; background: var(--color-canvas); border-radius: .25rem; }
.intervals-activity-results { display: grid; gap: .35rem; margin: .5rem 0 0; padding-left: 1.25rem; color: var(--color-muted); font-size: .875rem; }
.intervals-activity-results .failed, .intervals-error { color: var(--color-danger, #a12622); }
.intervals-error { margin: 0; font-size: .9rem; }
.management-actions { display: flex; flex-wrap: wrap; gap: .75rem; }
.management-preview { display: grid; gap: .5rem; padding: 1rem; background: var(--color-canvas); border: 1px solid var(--color-border); border-radius: var(--radius-control); }
.management-preview h3, .management-preview p, .intervals-result h3 { margin: 0; }
.phrase-field { display: grid; gap: .5rem; }
.phrase-field input { width: 100%; min-height: 44px; padding: .625rem .75rem; color: var(--color-ink); background: var(--color-surface); border: 1px solid var(--color-border); border-radius: var(--radius-control); }
.text-button { min-height: 40px; margin-left: .5rem; padding: .35rem .65rem; color: var(--color-accent-strong); background: transparent; border: 1px solid var(--color-border); border-radius: var(--radius-control); cursor: pointer; }
.text-button:disabled { opacity: .55; cursor: not-allowed; }
.page-heading { display: flex; align-items: center; justify-content: space-between; gap: 1rem; }
.page-heading h1 { margin: 0; color: var(--color-ink); font-size: clamp(1.5rem, 3vw, 2rem); line-height: 1.2; }
.page-heading p { margin: .5rem 0 0; color: var(--color-muted); }
.page-heading a { min-height: 44px; display: inline-flex; align-items: center; }
.upload-panel { display: grid; justify-items: start; gap: 1rem; padding: 1.5rem; background: var(--color-surface); border: 1px solid var(--color-border); border-radius: var(--radius-card); }
.upload-panel h2, .import-view section[aria-labelledby="queue-title"] h2 { margin: 0; color: var(--color-ink); font-size: 1.125rem; }
.file-picker { display: grid; gap: .5rem; width: 100%; min-width: 0; font-weight: 600; }
.file-picker input { width: 100%; min-width: 0; max-width: 100%; min-height: 44px; }
.drop-zone { width: 100%; min-height: 7rem; padding: 1rem; color: var(--color-muted); background: var(--color-canvas); border: 2px dashed #9aabba; border-radius: var(--radius-control); cursor: pointer; }
.drop-zone:hover { border-color: var(--color-accent-strong); background: var(--color-accent-subtle); }
.start-button, .retry-button { min-height: 44px; padding: .625rem 1rem; color: var(--color-button-text); background: var(--color-accent-strong); border: 0; border-radius: var(--radius-control); font-weight: 600; cursor: pointer; }
.start-button:disabled { color: var(--color-muted); background: var(--color-canvas); cursor: not-allowed; }
.queue { display: grid; gap: .75rem; margin: 0; padding: 0; list-style: none; }
.queue li { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: .5rem 1rem; min-width: 0; padding: 1rem; background: var(--color-surface); border: 1px solid var(--color-border); border-radius: var(--radius-card); }
.file-name { min-width: 0; overflow-wrap: anywhere; }
.queue-state { color: var(--color-muted); font-size: .8125rem; }
.queue-message { grid-column: 1; color: var(--color-muted); font-size: .875rem; }
.retry-button { grid-column: 2; grid-row: 2; }
@media (max-width: 639px) {
  .page-heading { align-items: flex-start; flex-direction: column; }
  .intervals-card { padding: 1rem; }
  .intervals-heading { align-items: flex-start; flex-direction: column; }
  .upload-panel { padding: 1rem; }
  .queue li { grid-template-columns: minmax(0, 1fr); }
  .queue-state, .queue-message, .retry-button { grid-column: 1; grid-row: auto; }
}
</style>

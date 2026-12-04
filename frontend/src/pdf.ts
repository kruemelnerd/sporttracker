import { createApp } from 'vue'
import ActivityDetailView from './views/ActivityDetailView.vue'
import type { WorkoutDirection, WorkoutSort } from './workoutIntervals'
import './styles/tokens.css'
import './styles/base.css'
import './pdf.css'

// Only the isolated renderer supplies this resource.
const response = await fetch('/activity.json')
if (response.ok && response.headers.get('Content-Type') === 'application/json') {
  const mode = new URLSearchParams(location.search)
  createApp(ActivityDetailView, {
    pdfDetail: await response.json(),
    pdfSort: mode.get('sort') as WorkoutSort,
    pdfDirection: mode.get('direction') as WorkoutDirection,
  }).mount('#app')
} else {
  document.documentElement.dataset.pdf = 'failed'
}

import { confirmAdmin } from '@/admin/confirm'
import messages from '@/admin/messages/en.json'
import { text, type Json } from '@/admin/resources'

type Confirmations = {
  confirm_route_replacement?: true
  confirm_calendar_reset?: true
}

// A cancelled confirmation abandons the entire submission before any write begins.
export async function confirmHikeSave(
  baseline: Record<string, Json>,
  submitted: Record<string, Json>,
  explicit: boolean,
): Promise<Confirmations | undefined> {
  const confirmations: Confirmations = {}
  if (
    baseline.status !== 'ongoing' &&
    submitted.status === 'ongoing' &&
    (!explicit || !(await confirmAdmin('startHike', messages.garmin.startConfirmation)))
  ) {
    return
  }
  if (
    baseline.status === 'ongoing' &&
    (submitted.status === 'completed' || submitted.status === 'aborted') &&
    !(await confirmAdmin(
      submitted.status === 'aborted' ? 'cancelFieldHike' : 'complete',
      messages.hikeImport.finishConfirmation,
    ))
  ) {
    return
  }
  if (
    baseline.track_collection_id &&
    baseline.track_collection_id !== submitted.track_collection_id
  ) {
    if (
      !explicit ||
      !(await confirmAdmin('changeRouteTemplate', messages.hikeImport.replaceTemplate))
    ) {
      return
    }
    confirmations.confirm_route_replacement = true
  }
  const previousEnd = Date.parse(text(baseline.tracking_end_at))
  const nextEnd = Date.parse(text(submitted.tracking_end_at))
  if (
    baseline.time_zone !== submitted.time_zone ||
    baseline.tracking_start_at !== submitted.tracking_start_at ||
    (Number.isFinite(nextEnd) && (!Number.isFinite(previousEnd) || nextEnd < previousEnd))
  ) {
    if (!explicit || !(await confirmAdmin('resetCalendar', messages.hikeImport.resetCalendar))) {
      return
    }
    confirmations.confirm_calendar_reset = true
  }

  return confirmations
}

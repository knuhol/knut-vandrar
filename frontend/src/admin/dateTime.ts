export function adminDateTimeFormatter({
  timeZone,
  seconds = false,
}: { timeZone?: string; seconds?: boolean } = {}) {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone,
    dateStyle: 'medium',
    timeStyle: seconds ? 'medium' : 'short',
  })
}

export function isStoredInstant(value: string): boolean {
  return /(?:Z|[+-]\d{2}:\d{2})$/i.test(value) && Number.isFinite(Date.parse(value))
}

function wallFormatter(timeZone: string) {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    fractionalSecondDigits: 3,
    hourCycle: 'h23',
  })
}

function wallTime(date: Date, formatter: Intl.DateTimeFormat): string {
  const parts = formatter.formatToParts(date)
  const part = (key: Intl.DateTimeFormatPartTypes) =>
    parts.find((item) => item.type === key)?.value ?? ''

  return `${part('year').padStart(4, '0')}-${part('month')}-${part('day')}T${part('hour')}:${part('minute')}:${part('second')}.${part('fractionalSecond')}`
}

export function hikeLocalTime(value: string, timeZone: string): string {
  return wallTime(new Date(value), wallFormatter(timeZone))
}

type Occurrence = { instant: string; offset: number }

type LocalTimeResult =
  | { kind: 'invalid' | 'gap' }
  | { kind: 'resolved'; instant: string }
  | { kind: 'ambiguous'; occurrences: Occurrence[] }

/** An offset belongs to the hike's named zone at an instant, including when the API sends UTC. */
export function resolveLocalTime(
  input: string,
  timeZone: string,
  original?: string | null,
): LocalTimeResult {
  const pattern = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/
  const match = pattern.exec(input)
  if (!match) {
    return { kind: 'invalid' }
  }
  const normalized = `${match[1]}:${match.at(2) ?? '00'}.${(match.at(3) ?? '').padEnd(3, '0')}`
  const wall = Date.parse(normalized + 'Z')
  if (!Number.isFinite(wall) || new Date(wall).toISOString() !== normalized + 'Z') {
    return { kind: 'invalid' }
  }

  const formatter = wallFormatter(timeZone)
  const offsetAt = (instant: number) =>
    Date.parse(wallTime(new Date(instant), formatter) + 'Z') - instant
  let originalOffset: number | undefined
  if (original && isStoredInstant(original)) {
    const saved = new Date(original)
    if (wallTime(saved, formatter) === normalized) {
      // The control displays milliseconds. Keep the saved spelling and any finer database precision.
      return { kind: 'resolved', instant: original }
    }
    originalOffset = offsetAt(saved.getTime())
  }

  // The days on either side provide the offsets before and after a local clock change.
  const day = 86_400_000
  const offsets = new Set([offsetAt(wall - day), offsetAt(wall), offsetAt(wall + day)])
  const occurrences: Occurrence[] = []
  for (const offset of offsets) {
    const candidate = new Date(wall - offset)
    if (wallTime(candidate, formatter) === normalized) {
      occurrences.push({ instant: candidate.toISOString(), offset })
    }
  }
  if (occurrences.length === 0) {
    return { kind: 'gap' }
  }
  const preferred =
    occurrences.length === 1
      ? occurrences[0]
      : occurrences.find(({ offset }) => offset === originalOffset)
  if (preferred) {
    return { kind: 'resolved', instant: preferred.instant }
  }

  return { kind: 'ambiguous', occurrences: occurrences.sort((a, b) => b.offset - a.offset) }
}

export function utcOffsetLabel(offset: number) {
  const seconds = Math.abs(offset) / 1000
  const part = (value: number) => String(Math.floor(value)).padStart(2, '0')
  const hours = part(seconds / 3600)
  const minutes = part((seconds / 60) % 60)

  return `UTC${offset < 0 ? '-' : '+'}${hours}:${minutes}${seconds % 60 ? ':' + part(seconds % 60) : ''}`
}

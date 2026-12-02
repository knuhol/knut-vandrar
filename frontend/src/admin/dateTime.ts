function pad(value: number, width = 2) {
  return String(value).padStart(width, '0')
}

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

export function localDateTime(value: string): string {
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) {
    return ''
  }
  const day = `${pad(date.getFullYear(), 4)}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
  const time = `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
  return `${day}T${time}.${pad(date.getMilliseconds(), 3)}`
}

export function utcDateTime(value: string): string | undefined {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?$/.test(value)) {
    return undefined
  }
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) {
    return undefined
  }
  // Reject invalid dates and nonexistent local times during a daylight-saving jump.
  const normalized =
    value.length === 16
      ? `${value}:00.000`
      : value.includes('.')
        ? value.padEnd(23, '0')
        : `${value}.000`
  return localDateTime(date.toISOString()) === normalized ? date.toISOString() : undefined
}

export function hikeLocalTime(value: string, timeZone: string): string {
  const date = new Date(value)
  const parts = new Intl.DateTimeFormat('sv-SE', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    fractionalSecondDigits: 3,
    hourCycle: 'h23',
  }).formatToParts(date)
  const part = (key: Intl.DateTimeFormatPartTypes) =>
    parts.find((item) => item.type === key)?.value ?? ''
  return `${part('year')}-${part('month')}-${part('day')}T${part('hour')}:${part('minute')}:${part('second')}.${part('fractionalSecond')}`
}

export function hikeUtcTime(input: string, timeZone: string): string | undefined {
  const wall = Date.parse(input + 'Z')
  if (!Number.isFinite(wall)) {
    return undefined
  }
  const target = new Date(wall).toISOString().slice(0, -1)
  // Try both nearby offsets so a daylight-saving transition cannot silently shift the cutoff.
  for (const delta of [-86_400_000, 0, 86_400_000]) {
    const sample = new Date(wall + delta).toISOString()
    const offset = Date.parse(hikeLocalTime(sample, timeZone) + 'Z') - Date.parse(sample)
    const instant = new Date(wall - offset).toISOString()
    if (hikeLocalTime(instant, timeZone) === target) {
      return instant
    }
  }
  return undefined
}

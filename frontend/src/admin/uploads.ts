// Upload policies shared by admin controls and the authenticated API proxy.
import messages from './messages/en.json'

export const routeFileLimits = {
  gpx: 25_000_000,
  zip: 35_000_000,
  kml: 16 * 1024 * 1024,
} as const

export const uploadLimits = {
  import: 100_000_000,
  hikePatch: 72_000_000,
  photo: 25_000_000,
  logo: 5 * 1024 * 1024,
} as const

export const PHOTO_ACCEPT =
  'image/jpeg,image/png,image/gif,image/webp,image/avif,image/heic,image/heif,.heic,.heif'
export const LOGO_ACCEPT = 'image/jpeg,image/png,image/webp,image/svg+xml,.svg'

export function uploadSizeMessage(actual: number, limit: number) {
  const format = new Intl.NumberFormat('en', { maximumFractionDigits: 0 })
  return messages.apiErrors.uploadSize
    .replace('{actual}', format.format(actual))
    .replace('{limit}', format.format(limit))
}

export function routeFileSizeError(file: File): string | undefined {
  const extension = file.name.split('.').at(-1)?.toLowerCase()
  const limit =
    extension && Object.hasOwn(routeFileLimits, extension)
      ? routeFileLimits[extension as keyof typeof routeFileLimits]
      : routeFileLimits.zip

  return file.size > limit ? uploadSizeMessage(file.size, limit) : undefined
}

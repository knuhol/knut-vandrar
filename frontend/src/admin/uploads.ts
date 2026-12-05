// Upload policies shared by admin controls and the authenticated API proxy.
export const uploadLimits = {
  import: 100_000_000,
  photo: 25_000_000,
  logo: 5 * 1024 * 1024,
} as const

export const photoAccept =
  'image/jpeg,image/png,image/gif,image/webp,image/avif,image/heic,image/heif,.heic,.heif'

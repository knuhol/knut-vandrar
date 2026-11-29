// Upload policies shared by admin controls and the authenticated API proxy.
export const uploadLimits = {
  import: 100_000_000,
  photo: 25_000_000,
  logo: 5 * 1024 * 1024,
} as const

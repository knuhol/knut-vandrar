// Source identifies the origin of a value independently of its readiness.
export const sourceColors = { planning: 'info', recorded: 'warning', mapshare: 'error' } as const

export const readinessColors = {
  ready: 'success',
  incomplete: 'warning',
  missing: 'error',
  optional: 'default',
  unavailable: 'default',
  inapplicable: 'default',
} as const

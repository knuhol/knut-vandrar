const STORAGE_KEY = 'umami.disabled'

export function isAnalyticsDisabled() {
  try {
    return Boolean(window.localStorage.getItem(STORAGE_KEY))
  } catch {
    return false
  }
}

export function saveAnalyticsPreference(disabled: boolean) {
  try {
    const storage = window.localStorage
    if (disabled) {
      storage.setItem(STORAGE_KEY, '1')
    } else {
      storage.removeItem(STORAGE_KEY)
    }

    return storage.getItem(STORAGE_KEY) === (disabled ? '1' : null)
  } catch {
    return false
  }
}

export function subscribeToAnalyticsPreference(notify: () => void) {
  window.addEventListener('storage', notify)
  window.addEventListener('pageshow', notify)

  return () => {
    window.removeEventListener('storage', notify)
    window.removeEventListener('pageshow', notify)
  }
}

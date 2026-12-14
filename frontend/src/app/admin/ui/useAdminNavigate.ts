import { createContext, useCallback, useContext, useEffect, useRef } from 'react'

export type AdminNavigation = (
  path: string,
  options?: { replace?: boolean; persisted?: boolean },
) => void

export const AdminNavigate = createContext<AdminNavigation>((path, options) => {
  if (options?.replace) {
    window.location.replace(path)
  } else {
    window.location.assign(path)
  }
})

export function useAdminNavigate() {
  const navigate = useContext(AdminNavigate)
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  return useCallback<AdminNavigation>(
    (path, options) => {
      if (mounted.current) {
        navigate(path, options)
      }
    },
    [navigate],
  )
}

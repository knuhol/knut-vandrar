import { createContext, useContext } from 'react'

type Navigate = (path: string, replace?: boolean) => void

export const AdminNavigate = createContext<Navigate>((path, replace) => {
  if (replace) {
    window.location.replace(path)
  } else {
    window.location.assign(path)
  }
})

export function useAdminNavigate() {
  return useContext(AdminNavigate)
}

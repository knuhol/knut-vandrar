'use client'

import { createContext, useContext, useState, type ReactNode } from 'react'

type Selection = { enabled: boolean; id: string | null; select: (id: string | null) => void }
const HikeSelection = createContext<Selection>({
  enabled: false,
  id: null,
  select: () => undefined,
})

export function HikeSelectionProvider({ children }: { children: ReactNode }) {
  const [id, setId] = useState<string | null>(null)
  return <HikeSelection value={{ enabled: true, id, select: setId }}>{children}</HikeSelection>
}

export function useHikeSelection() {
  return useContext(HikeSelection)
}

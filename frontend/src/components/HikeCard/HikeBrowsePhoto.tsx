'use client'

import { createContext, useContext, type ReactNode } from 'react'

export const BrowseMediaVisible = createContext(true)

export function HikeBrowsePhoto({ children }: { children: ReactNode }) {
  return useContext(BrowseMediaVisible) ? children : <noscript>{children}</noscript>
}

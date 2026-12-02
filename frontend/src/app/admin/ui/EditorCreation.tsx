import type { ReactNode } from 'react'

import { EntityHeader } from './EntityHeader'
import type { Identity } from '@/admin/entities'

export function EditorCreation({
  entity,
  accent,
  title,
  children,
}: {
  entity?: Identity
  accent?: Identity
  title: string
  children: ReactNode
}) {
  return (
    <>
      <EntityHeader entity={entity} accent={accent} name={title} />
      {children}
    </>
  )
}

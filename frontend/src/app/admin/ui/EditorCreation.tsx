import type { ReactNode } from 'react'

import { EntityHeader } from './EntityHeader'
import { EditorEntity } from './EditorPanels'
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
      <EditorEntity.Provider value={accent ?? entity}>{children}</EditorEntity.Provider>
    </>
  )
}

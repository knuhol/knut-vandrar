import type { ReactNode } from 'react'
import { Stack } from '@mui/material'

import { EntityHeader } from '../EntityHeader/EntityHeader'
import { EditorEntity } from '../EditorPanels/EditorPanels'
import styles from './EditorCreation.module.scss'
import type { Identity } from '@/admin/entities'

export function EditorCreation({
  entity,
  accent,
  title,
  dirty,
  children,
}: {
  entity?: Identity
  accent?: Identity
  title: string
  dirty?: boolean
  children: ReactNode
}) {
  return (
    <Stack className={styles.workspace}>
      <EntityHeader entity={entity} accent={accent} name={title} dirty={dirty} />
      <EditorEntity.Provider value={accent ?? entity}>{children}</EditorEntity.Provider>
    </Stack>
  )
}

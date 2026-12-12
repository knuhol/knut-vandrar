import { Box } from '@mui/material'
import type { ReactNode } from 'react'
import { EditorEntity } from '../EditorPanels/EditorPanels'
import styles from './EditorWorkspace.module.scss'


import type { Identity } from '@/admin/entities'

export function EditorWorkspace({
  children,
  backgroundWritePending = false,
  entity,
}: {
  children: ReactNode
  backgroundWritePending?: boolean
  entity?: Identity
}) {
  return (
    <Box
      data-editor-workspace
      className={styles.workspace}
      data-background-write-pending={backgroundWritePending || undefined}
    >
      <EditorEntity.Provider value={entity}>{children}</EditorEntity.Provider>
    </Box>
  )
}

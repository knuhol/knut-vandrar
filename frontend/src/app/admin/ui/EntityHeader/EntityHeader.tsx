import { Box, Stack, Typography } from '@mui/material'
import type { ReactNode } from 'react'

import { AdminBreadcrumbs } from '../AdminBreadcrumbs/AdminBreadcrumbs'
import { DraftBadge } from '../DraftBadge/DraftBadge'
import { EntityActions } from '../EditorActions/EditorActions'
import { OperationStatus } from '../PersistenceControls/PersistenceControls'
import { EntityIcon } from '../EntityList/DirectoryParts/DirectoryParts'
import { UnsavedBadge } from '../UnsavedBadge/UnsavedBadge'
import styles from './EntityHeader.module.scss'
import type { Identity } from '@/admin/entities'
import type { AdminBreadcrumbLink } from '@/admin/routes'

export function EntityHeader({
  entity,
  accent,
  name,
  breadcrumbName,
  breadcrumbAncestors,
  dirty,
  publication,
  metadata,
  actions,
  actionsLabel,
  relationships,
  actionErrors,
  actionInformation,
  actionProgress,
  compact = false,
  keyboardShortcuts,
}: {
  entity?: Identity
  accent?: Identity
  name: string
  breadcrumbName?: string
  breadcrumbAncestors?: readonly AdminBreadcrumbLink[]
  dirty?: boolean
  publication?: { published: boolean }
  metadata?: ReactNode
  actions?: ReactNode
  actionsLabel?: string
  relationships?: ReactNode
  actionErrors?: readonly string[]
  actionInformation?: readonly (string | false | undefined)[]
  actionProgress?: string
  compact?: boolean
  keyboardShortcuts?: { keys: string; label: string }
}) {
  return (
    <Box className={styles.header}>
      {actionProgress && <OperationStatus label={actionProgress} top />}
      <AdminBreadcrumbs savedName={breadcrumbName} additionalAncestors={breadcrumbAncestors} />
      <Stack
        component="section"
        aria-label={actionsLabel}
        className={styles.heading}
        data-compact={compact || undefined}
      >
        <Stack direction="row" data-compact={compact || undefined} className={styles.identity}>
          <Stack className={styles.title} data-compact={compact || undefined}>
            {(publication || dirty) && (
              <Stack direction="row" className={styles.badges}>
                {publication && <DraftBadge {...publication} />}
                {dirty && <UnsavedBadge />}
              </Stack>
            )}
            <Typography
              component="h1"
              variant="h5"
              className={styles.titleLine}
              title={keyboardShortcuts?.label}
              aria-keyshortcuts={keyboardShortcuts?.keys}
            >
              {entity && (
                <Box component="span" className={styles.icon}>
                  <EntityIcon entity={entity} accent={accent} size={22} />
                </Box>
              )}
              <Box component="span" className={styles.label}>
                {name}
              </Box>
            </Typography>
            {metadata}
          </Stack>
          {actions && (
            <EntityActions errors={actionErrors} information={actionInformation}>
              {actions}
            </EntityActions>
          )}
        </Stack>
        {relationships}
      </Stack>
    </Box>
  )
}

import { Box, Stack } from '@mui/material'
import type { ReactNode } from 'react'

import { AdminBranding } from '../ui/AdminBranding'
import {
  EnvironmentBadge,
  EnvironmentIndicator,
  type DeploymentEnvironment,
} from '../ui/EnvironmentIndicator'

export function FieldShell({
  environment,
  children,
}: {
  environment: DeploymentEnvironment
  children: ReactNode
}) {
  return (
    <>
      <Box
        component="header"
        sx={{
          bgcolor: 'background.paper',
          borderBottom: 1,
          borderColor: 'divider',
          px: 2,
          pr: { xs: 9, md: 2 },
          pt: 'max(10px, env(safe-area-inset-top))',
          pb: 1.25,
        }}
      >
        <Box
          sx={(theme) => ({
            width: '100%',
            maxWidth: '40rem',
            mx: 'auto',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            minHeight: { xs: theme.spacing(7), md: 0 },
          })}
        >
          <AdminBranding surface="compact" />
          <Box sx={{ display: { xs: 'none', md: 'block' }, overflow: 'hidden', borderRadius: 1 }}>
            <EnvironmentBadge environment={environment} />
          </Box>
        </Box>
      </Box>
      <EnvironmentIndicator environment={environment} />
      <Stack
        component="main"
        spacing={1.5}
        sx={{
          width: '100%',
          maxWidth: '40rem',
          boxSizing: 'border-box',
          mx: 'auto',
          p: { xs: 1.5, sm: 2 },
        }}
      >
        {children}
      </Stack>
    </>
  )
}

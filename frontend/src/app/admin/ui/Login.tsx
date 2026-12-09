'use client'

import { useState } from 'react'
import {
  Box,
  Button,
  IconButton,
  InputAdornment,
  Link,
  Paper,
  Stack,
  TextField,
  Typography,
} from '@mui/material'
import { IconExternalLink, IconEye, IconEyeOff } from '@tabler/icons-react'
import { AdminBranding } from './AdminBranding'
import { adminShellSurface } from './adminShellSurface'
import { EditorFieldRow, EditorFormGroup } from './EditorFieldRow'
import { AdminMessage } from './AdminMessage'
import { useExplicitFieldErrors } from './SectionSave'
import { EnvironmentBadge, type DeploymentEnvironment } from './EnvironmentIndicator'
import messages from '@/admin/messages/en.json'

export function Login({ environment }: { environment: DeploymentEnvironment }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [visible, setVisible] = useState(false)
  const validation = useExplicitFieldErrors()

  async function login(event: React.SyntheticEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    if (!validation.validate(event.currentTarget, true)) {
      return
    }
    const password = new FormData(event.currentTarget).get('password')
    setBusy(true)
    try {
      const response = await fetch('/api/admin/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      })
      const result = (await response.json()) as { error?: string }
      if (!response.ok) {
        throw new Error(result.error || messages.unableToSignIn)
      }
      window.location.reload()
    } catch (error) {
      setError(error instanceof Error ? error.message : messages.unableToSignIn)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Box component="main" sx={{ flex: '1 0 auto', minWidth: 0 }}>
      <Box
        sx={(theme) => ({
          boxSizing: 'border-box',
          display: 'grid',
          justifyItems: 'center',
          minHeight: 'var(--viewport-height, 100svh)',
          gridTemplateRows: `minmax(${theme.spacing(3)}, 1fr) auto minmax(${theme.spacing(3)}, 2fr)`,
          px: 2,
        })}
      >
        <Paper
          variant="outlined"
          sx={{
            ...adminShellSurface,
            gridRow: 2,
            width: '100%',
            maxWidth: '26rem',
            overflow: 'hidden',
          }}
        >
          <EnvironmentBadge environment={environment} />
          <Stack
            component="form"
            noValidate
            onSubmit={(event) => {
              void login(event)
            }}
            spacing={2.25}
            sx={{ p: { xs: 2.5, sm: 3.5 } }}
          >
            <AdminBranding surface="login" />
            {error && <AdminMessage message={error} severity="error" />}
            <EditorFormGroup width="full">
              <EditorFieldRow stacked>
                <TextField
                  {...validation.field('password')}
                  name="password"
                  label={messages.password}
                  type={visible ? 'text' : 'password'}
                  autoComplete="current-password"
                  required
                  onChange={() => {
                    validation.clear('password')
                  }}
                  slotProps={{
                    input: {
                      endAdornment: (
                        <InputAdornment position="end">
                          <IconButton
                            size="small"
                            aria-label={
                              visible ? messages.login.hidePassword : messages.login.showPassword
                            }
                            onMouseDown={(event) => {
                              event.preventDefault()
                            }}
                            onClick={() => {
                              setVisible(!visible)
                            }}
                            edge="end"
                          >
                            {visible ? (
                              <IconEyeOff size={20} aria-hidden />
                            ) : (
                              <IconEye size={20} aria-hidden />
                            )}
                          </IconButton>
                        </InputAdornment>
                      ),
                    },
                  }}
                />
              </EditorFieldRow>
            </EditorFormGroup>
            <Button variant="contained" type="submit" disabled={busy} fullWidth>
              {busy ? messages.signingIn : messages.signIn}
            </Button>
            <Stack alignItems="center" gap={1} textAlign="center">
              <Typography variant="body2" color="text.secondary">
                {messages.login.description}
              </Typography>
              <Link
                href="/"
                color="primary"
                variant="body2"
                underline="hover"
                sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75 }}
              >
                {messages.login.publicWebsite}
                <IconExternalLink size={14} aria-hidden />
              </Link>
            </Stack>
          </Stack>
        </Paper>
      </Box>
    </Box>
  )
}

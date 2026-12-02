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
import { Eye, EyeOff } from 'lucide-react'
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
    <Box component="main" sx={{ flex: 1, display: 'grid', placeItems: 'center', px: 2, py: 3 }}>
      <Paper variant="outlined" sx={{ width: '100%', maxWidth: '26rem', overflow: 'hidden' }}>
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
          <Stack spacing={0.75}>
            <Typography variant="listingRelationship" color="text.secondary">
              {messages.knutVandrar}
            </Typography>
            <Typography variant="h5" component="h1" sx={{ fontWeight: 700 }}>
              {messages.login.title}
            </Typography>
            <Typography color="text.secondary">{messages.login.description}</Typography>
          </Stack>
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
                            <EyeOff size={20} aria-hidden />
                          ) : (
                            <Eye size={20} aria-hidden />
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
          <Link href="/" sx={{ alignSelf: 'center', py: 0.75 }}>
            {messages.adminNavigation.publicWebsite}
          </Link>
        </Stack>
      </Paper>
    </Box>
  )
}

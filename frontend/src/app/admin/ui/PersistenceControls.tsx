import {
  createContext,
  useContext,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { Box, LinearProgress, Stack, Typography, useMediaQuery, useTheme } from '@mui/material'
import { EditorActionButton, EditorActionRow } from './EditorActions'
import messages from '@/admin/messages/en.json'
import { autosaveDelayMs } from '@/admin/persistence'
import { adminColor } from '@/admin/palette'

export const DraftOwner = createContext<string | null>(null)
export function draftPath(path: string, owner: string | null) {
  return owner
    ? path + (path.includes('?') ? '&' : '?') + 'draft_owner=' + encodeURIComponent(owner)
    : path
}

const labels = messages.persistence

export function OperationStatus({ label }: { label: string }) {
  return (
    <Stack spacing={1} role="status" sx={{ width: '100%' }}>
      <Typography variant="body2">{label}</Typography>
      <LinearProgress aria-label={label} />
    </Stack>
  )
}

export function PersistenceControls({
  signature,
  persisted = true,
  pending = false,
  blocked = false,
  automatic,
  action = messages.save,
  failure,
  operation,
  onSave,
  submit = false,
  reason,
  waiting,
  invalid = false,
  showMode = true,
  divider = true,
  secondaryActions,
}: {
  persisted?: boolean
  signature: string
  pending?: boolean
  blocked?: boolean
  automatic?: boolean
  action?: string
  failure?: string
  operation?: string
  onSave: (explicit: boolean) => void | Promise<void | false>
  submit?: boolean
  waiting?: string
  invalid?: boolean
  showMode?: boolean
  divider?: boolean
  secondaryActions?: ReactNode
  reason?: string
}) {
  const mobile = useMediaQuery(useTheme().breakpoints.down('sm'))
  const inherited = useContext(DraftOwner)
  const auto = automatic ?? Boolean(inherited)
  const [attempted, setAttempted] = useState('')
  const running = useRef(false)
  const attempt = async (explicit: boolean) => {
    if (pending || blocked || running.current) {
      return
    }
    running.current = true
    setAttempted(signature)
    try {
      if ((await onSave(explicit)) === false) {
        setAttempted('')
      }
    } finally {
      running.current = false
    }
  }
  if (!signature && attempted) {
    setAttempted('')
  }
  const background = useEffectEvent(() => {
    void attempt(false)
  })
  useEffect(() => {
    if (!auto || !signature || attempted === signature || pending || blocked || waiting) {
      return
    }
    const timer = window.setTimeout(background, autosaveDelayMs)
    return () => {
      window.clearTimeout(timer)
    }
  }, [auto, signature, attempted, pending, blocked, waiting])
  const state = pending
    ? 'saving'
    : failure
      ? 'failed'
      : signature && (persisted || !waiting)
        ? 'unsaved'
        : persisted
          ? 'saved'
          : 'unpersisted'
  const eligibilityHint =
    (auto || !persisted) && !pending && !failure && !invalid ? waiting : undefined
  const detail =
    failure ||
    reason ||
    (!persisted && eligibilityHint) ||
    (blocked && !pending && labels.waitOperation)
  return (
    <Box data-persistence={state} sx={{ borderTop: divider ? 1 : 0, borderColor: 'divider' }}>
      <EditorActionRow>
        <Stack
          direction="row"
          useFlexGap
          flexWrap="wrap"
          alignItems="center"
          gap={1.5}
          sx={{ minWidth: 0 }}
        >
          {(!auto || failure) && (
            <EditorActionButton
              variant="contained"
              type={submit ? 'submit' : 'button'}
              disabled={pending || blocked}
              onClick={
                submit
                  ? undefined
                  : () => {
                      void attempt(true)
                    }
              }
            >
              {auto ? messages.retry : mobile ? messages.save : action}
            </EditorActionButton>
          )}
          <Stack>
            {showMode && (
              <Typography variant="caption" color="text.secondary">
                {auto ? labels.autosave : labels.explicit}
              </Typography>
            )}
            <Typography
              variant="body2"
              role={!showMode ? (failure && !pending ? 'alert' : 'status') : undefined}
              sx={{
                color:
                  invalid && !pending && !failure
                    ? 'error.main'
                    : persisted && eligibilityHint
                      ? 'text.secondary'
                      : adminColor('persistence', state),
              }}
            >
              {pending
                ? (operation ?? labels.saving)
                : invalid && !failure
                  ? labels.invalid
                  : (!showMode && failure) || (persisted && eligibilityHint) || labels[state]}
            </Typography>
          </Stack>
        </Stack>
        {secondaryActions}
      </EditorActionRow>
      {pending && <LinearProgress aria-label={operation ?? labels.saving} sx={{ mt: 1 }} />}
      {detail && (showMode || !failure) && (
        <Typography
          data-background-lock={detail === labels.waitOperation || undefined}
          role={failure ? 'alert' : undefined}
          variant="body2"
          color={failure ? 'error' : 'text.secondary'}
          sx={{ mt: 1 }}
        >
          {detail}
        </Typography>
      )}
    </Box>
  )
}

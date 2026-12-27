import {
  createContext,
  useContext,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import {
  Button,
  Box,
  LinearProgress,
  Stack,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material'
import { EditorActionRow } from '../EditorActions/EditorActions'
import styles from './PersistenceControls.module.scss'
import messages from '@/admin/messages/en.json'
import { AUTOSAVE_DELAY_MS } from '@/admin/persistence'
import { adminColor } from '@/admin/palette'

export const DraftOwner = createContext<string | null>(null)

export function draftPath(path: string, owner: string | null) {
  return owner
    ? path + (path.includes('?') ? '&' : '?') + 'draft_owner=' + encodeURIComponent(owner)
    : path
}

const labels = messages.persistence

export function OperationStatus({ label, top = false }: { label: string; top?: boolean }) {
  if (top) {
    return (
      <LinearProgress
        data-entity-action-progress
        aria-label={label}
        className={styles.topProgress}
      />
    )
  }
  return (
    <Stack spacing={1} role="status" className={styles.status}>
      <Typography variant="body2">{label}</Typography>
      <LinearProgress aria-label={label} />
    </Stack>
  )
}

export function PersistenceValidation({ message = labels.invalid }: { message?: string }) {
  return (
    <Typography variant="body2" color="error.main" role="status">
      {message}
    </Typography>
  )
}

export function PersistenceControls({
  signature,
  persisted = true,
  pending = false,
  blocked = false,
  automatic,
  action = messages.save,
  mobileAction = messages.save,
  failure,
  failed = false,
  operation,
  onSave,
  submit = false,
  reason,
  waiting,
  invalid = false,
  showMode = true,
  secondaryActions,
  inlineActions,
  saveActions,
}: {
  persisted?: boolean
  signature: string
  pending?: boolean
  blocked?: boolean | 'reported-elsewhere'
  automatic?: boolean
  action?: string
  mobileAction?: string
  failure?: string
  failed?: boolean
  operation?: string
  onSave: (explicit: boolean) => void | Promise<void | false>
  submit?: boolean
  waiting?: string
  invalid?: boolean | string
  showMode?: boolean
  saveActions?: ReactNode
  secondaryActions?: ReactNode
  inlineActions?: ReactNode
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
    const timer = window.setTimeout(background, AUTOSAVE_DELAY_MS)

    return () => {
      window.clearTimeout(timer)
    }
  }, [auto, signature, attempted, pending, blocked, waiting])

  let state
  if (pending) {
    state = 'saving' as const
  } else if (failure || failed) {
    state = 'failed' as const
  } else if (signature && (persisted || !waiting)) {
    state = 'unsaved' as const
  } else if (persisted) {
    state = 'saved' as const
  } else {
    state = 'unpersisted' as const
  }

  const eligibilityHint =
    (auto || !persisted) && !pending && !failure && !invalid ? waiting : undefined
  const detail =
    failure ||
    reason ||
    (!persisted && eligibilityHint) ||
    (blocked === true && !pending && labels.waitOperation)

  const saveLabel = mobile ? mobileAction : action
  const actionLabel = auto ? messages.retry : saveLabel

  const statusRole = failure && !pending ? 'alert' : 'status'
  const feedbackRole = showMode ? undefined : statusRole

  return (
    <Box data-persistence={state} data-editor-section-footer className={styles.footer}>
      <EditorActionRow inline distribute>
        <Stack direction="row" useFlexGap className={styles.actions}>
          {saveActions ??
            ((!auto || failure || failed) && (
              <Button
                variant="contained"
                type={submit ? 'submit' : 'button'}
                disabled={pending || Boolean(blocked)}
                onClick={
                  submit
                    ? undefined
                    : () => {
                        void attempt(true)
                      }
                }
              >
                {actionLabel}
              </Button>
            ))}
          <Stack>
            {showMode && (
              <Typography variant="caption" color="text.secondary">
                {auto ? labels.autosave : labels.explicit}
              </Typography>
            )}
            {invalid && !pending && !failure && !failed ? (
              <PersistenceValidation message={typeof invalid === 'string' ? invalid : undefined} />
            ) : (
              <Typography
                variant="body2"
                role={feedbackRole}
                className={styles.message}
                style={{
                  '--admin-persistence-color':
                    persisted && eligibilityHint
                      ? 'var(--mui-palette-text-secondary)'
                      : adminColor('persistence', state),
                }}
              >
                {pending
                  ? (operation ?? labels.saving)
                  : (!showMode && failure) || (persisted && eligibilityHint) || labels[state]}
              </Typography>
            )}
          </Stack>
          {inlineActions}
        </Stack>
        {secondaryActions}
      </EditorActionRow>
      {pending && (
        <LinearProgress aria-label={operation ?? labels.saving} className={styles.progress} />
      )}
      {detail && (showMode || !failure) && (
        <Typography
          data-background-lock={detail === labels.waitOperation || undefined}
          role={failure ? 'alert' : undefined}
          variant="body2"
          color={failure ? 'error' : 'text.secondary'}
          className={styles.feedback}
        >
          {detail}
        </Typography>
      )}
    </Box>
  )
}

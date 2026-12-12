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
import { autosaveDelayMs } from '@/admin/persistence'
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

export function PersistenceValidation() {
  return (
    <Typography variant="body2" color="error.main" role="status">
      {labels.invalid}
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
  invalid?: boolean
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
    const timer = window.setTimeout(background, autosaveDelayMs)
    return () => {
      window.clearTimeout(timer)
    }
  }, [auto, signature, attempted, pending, blocked, waiting])
  const state = pending
    ? 'saving'
    : failure || failed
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
    (blocked === true && !pending && labels.waitOperation)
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
                {auto ? messages.retry : mobile ? mobileAction : action}
              </Button>
            ))}
          <Stack>
            {showMode && (
              <Typography variant="caption" color="text.secondary">
                {auto ? labels.autosave : labels.explicit}
              </Typography>
            )}
            {invalid && !pending && !failure && !failed ? (
              <PersistenceValidation />
            ) : (
              <Typography
                variant="body2"
                role={!showMode ? (failure && !pending ? 'alert' : 'status') : undefined}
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

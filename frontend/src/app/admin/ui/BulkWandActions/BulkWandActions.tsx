import { useEffect, useRef, useState } from 'react'
import { Button, LinearProgress, Stack } from '@mui/material'
import { IconWand, IconWandOff } from '@tabler/icons-react'
import { EditorActionRow } from '../EditorActions/EditorActions'
import { FieldHelp } from '../FieldHelp/FieldHelp'
import styles from './BulkWandActions.module.scss'
import { confirmAdmin } from '@/admin/confirm'
import messages from '@/admin/messages/en.json'

const copy = messages.bulkWands
const confirmations = {
  stages: { enable: 'enableStageWands', disable: 'disableStageWands' },
  overnightStays: { enable: 'enableStayWands', disable: 'disableStayWands' },
} as const

export function BulkWandActions({
  scope,
  states,
  blocked,
  dirty,
  apply,
}: {
  scope: keyof typeof confirmations
  states: boolean[]
  blocked: boolean
  dirty: boolean
  apply: (enabled: boolean) => Promise<void>
}) {
  const inFlight = useRef(false)
  const enable = useRef<HTMLButtonElement>(null)
  const disable = useRef<HTMLButtonElement>(null)
  const [pending, setPending] = useState(false)
  const [feedback, setFeedback] = useState<{ focus: 'enable' | 'disable'; error?: string }>()
  const focused = useRef<typeof feedback>(undefined)
  const cannotEnable = blocked || pending || !states.includes(false)
  const cannotDisable = blocked || pending || !states.includes(true)
  const latest = useRef({ cannotEnable, cannotDisable })

  useEffect(() => {
    latest.current = { cannotEnable, cannotDisable }
  }, [cannotEnable, cannotDisable])

  useEffect(() => {
    if (feedback && feedback !== focused.current && !pending && !blocked) {
      const target = feedback.focus === 'enable' ? enable : disable
      focused.current = feedback
      target.current?.focus({ preventScroll: true })
    }
  }, [blocked, feedback, pending])

  async function change(action: 'enable' | 'disable') {
    const isBlocked = () =>
      action === 'enable' ? latest.current.cannotEnable : latest.current.cannotDisable
    if (inFlight.current || isBlocked()) {
      return
    }
    inFlight.current = true
    try {
      if (!(await confirmAdmin(confirmations[scope][action], copy[scope][action])) || isBlocked()) {
        return
      }
      setPending(true)
      setFeedback(undefined)
      await apply(action === 'enable')
      setFeedback({ focus: action === 'enable' ? 'disable' : 'enable' })
    } catch (error_) {
      setFeedback({
        focus: action,
        error: error_ instanceof Error ? error_.message : messages.saveFailed,
      })
    } finally {
      setPending(false)
      inFlight.current = false
    }
  }

  return (
    <Stack aria-busy={pending || undefined} className={styles.actions}>
      <EditorActionRow inline>
        <Button
          ref={enable}
          type="button"
          variant="outlined"
          startIcon={<IconWand aria-hidden />}
          disabled={cannotEnable}
          onClick={() => void change('enable')}
        >
          {copy.enable}
        </Button>
        <Button
          ref={disable}
          type="button"
          variant="outlined"
          color="inherit"
          startIcon={<IconWandOff aria-hidden />}
          className={styles.action}
          disabled={cannotDisable}
          onClick={() => void change('disable')}
        >
          {copy.disable}
        </Button>
      </EditorActionRow>
      {pending && <LinearProgress aria-label={messages.persistence.saving} />}
      {dirty && <FieldHelp>{copy.saveFirst}</FieldHelp>}
      {feedback?.error && (
        <FieldHelp error role="status">
          {feedback.error}
        </FieldHelp>
      )}
    </Stack>
  )
}

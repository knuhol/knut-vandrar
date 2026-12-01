import { useCallback, useRef, useState } from 'react'
import {
  Badge,
  Button,
  Popover,
  type PopoverActions,
  Typography,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  IconButton,
  Stack,
  Tooltip,
} from '@mui/material'
import { LanguageIndicator } from '../LanguageIndicator'
import { TranslationEditor } from '../Translations'
import type { FieldIssue } from '../SectionSave'
import { adminColor } from '@/admin/palette'
import { confirmAdmin } from '@/admin/confirm'
import { geographicLabelResource, type Json, type TranslationResource } from '@/admin/resources'
import messages from '@/admin/messages/en.json'

export type TranslationTarget = {
  label: string
  field: string
  locale: 'sv' | 'cs'
  anchor: HTMLButtonElement
}

export function LanguageActions({
  field,
  label,
  open,
  available,
  issues,
}: {
  available?: string[]
  issues?: FieldIssue[]
  field: string
  label: string
  open: (target: TranslationTarget) => void
}) {
  return (
    <Stack direction="row">
      {(['sv', 'cs'] as const).map((locale) => {
        const title = messages.hikeEditor.translation
          .replace('{language}', messages.entityList.languages[locale])
          .replace('{field}', label)
        const problems = issues?.filter(
          (issue) => issue.path[0] === 'translations' && issue.path[1] === locale,
        )
        return (
          <Stack key={locale} data-field={field === 'title' ? 'translations.' + locale : undefined}>
            <Tooltip title={title}>
              <IconButton
                size="small"
                aria-label={title}
                aria-haspopup="dialog"
                onClick={(event) => {
                  open({ label, field, locale, anchor: event.currentTarget })
                }}
              >
                <Badge
                  variant="dot"
                  invisible={!available}
                  overlap="circular"
                  anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
                  sx={{
                    '& .MuiBadge-badge': {
                      bgcolor: adminColor(
                        'readiness',
                        available?.includes(locale) ? 'ready' : 'missing',
                      ),
                    },
                  }}
                >
                  <LanguageIndicator locale={locale} />
                </Badge>
              </IconButton>
            </Tooltip>
            {problems?.map((problem) => (
              <Typography key={problem.path.join('.')} variant="caption" color="error">
                {problem.message}
              </Typography>
            ))}
          </Stack>
        )
      })}
    </Stack>
  )
}

export function HikeTranslationDialog({
  target,
  close,
  id,
  resource,
  source,
  blocked,
  onWriteChange,
  onDirtyChange,
  onHikeLocaleSaved,
}: {
  target: TranslationTarget
  close: () => void
  id: string
  resource: TranslationResource
  source: Json
  blocked: boolean
  onWriteChange: (v: boolean) => void
  onDirtyChange: (v: boolean) => void
  onHikeLocaleSaved: (v: string) => void
}) {
  const position = useRef<PopoverActions>(null)
  const observePaper = useCallback((element: HTMLDivElement | null) => {
    if (!element) {
      return
    }
    // Locale content arrives after the popover measures its initial loading state.
    const resize = new ResizeObserver(() => position.current?.updatePosition())
    resize.observe(element)
    return () => {
      resize.disconnect()
    }
  }, [])
  const [dirty, setDirty] = useState(false)
  const [pending, setPending] = useState(false)
  const trackDirty = useCallback(
    (value: boolean) => {
      setDirty(value)
      onDirtyChange(value)
    },
    [onDirtyChange],
  )
  const trackWrite = useCallback(
    (value: boolean) => {
      setPending(value)
      onWriteChange(value)
    },
    [onWriteChange],
  )
  async function dismiss() {
    if (!pending && (!dirty || (await confirmAdmin('discard', messages.discardUnsavedChanges)))) {
      close()
    }
  }
  const geo = target.field === 'geographic_label'
  const contents = (
    <>
      <DialogTitle id="hike-translation-title">
        {messages.entityList.languages[target.locale]} · {target.label}
      </DialogTitle>
      <DialogContent>
        <TranslationEditor
          id={id}
          source={source}
          resource={geo ? geographicLabelResource : resource}
          contextField={target.field}
          fixedLocale={target.locale}
          blocked={blocked}
          onWriteChange={trackWrite}
          onDirtyChange={trackDirty}
          onHikeLocaleSaved={geo ? undefined : onHikeLocaleSaved}
        />
      </DialogContent>
      <DialogActions>
        <Button onClick={() => void dismiss()} disabled={pending}>
          {messages.globalSearch.close}
        </Button>
      </DialogActions>
    </>
  )
  return target.field.includes('markdown') ? (
    <Dialog
      open
      aria-labelledby="hike-translation-title"
      fullWidth
      maxWidth="md"
      onClose={() => void dismiss()}
    >
      {contents}
    </Dialog>
  ) : (
    <Popover
      open
      action={position}
      anchorEl={target.anchor}
      onClose={() => void dismiss()}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
      slotProps={{
        paper: {
          ref: observePaper,
          role: 'dialog',
          'aria-labelledby': 'hike-translation-title',
          sx: {
            width: 'min(25rem,94vw)',
            maxHeight: 'calc(100dvh - 32px)',
            display: 'flex',
            flexDirection: 'column',
          },
        },
      }}
    >
      {contents}
    </Popover>
  )
}

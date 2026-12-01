import { useCallback, useState } from 'react'
import {
  Button,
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
import { confirmAdmin } from '@/admin/confirm'
import { geographicLabelResource, type Json, type TranslationResource } from '@/admin/resources'
import messages from '@/admin/messages/en.json'

type Target = { field: string; locale: 'sv' | 'cs' }
export function LanguageActions({
  field,
  label,
  open,
}: {
  field: string
  label: string
  open: (target: Target) => void
}) {
  return (
    <Stack direction="row">
      {(['sv', 'cs'] as const).map((locale) => {
        const title = messages.hikeEditor.translation
          .replace('{language}', messages.entityList.languages[locale])
          .replace('{field}', label)
        return (
          <Tooltip title={title} key={locale}>
            <IconButton
              size="small"
              aria-label={title}
              aria-haspopup="dialog"
              onClick={() => {
                open({ field, locale })
              }}
            >
              <LanguageIndicator locale={locale} />
            </IconButton>
          </Tooltip>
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
  target: Target
  close: () => void
  id: string
  resource: TranslationResource
  source: Json
  blocked: boolean
  onWriteChange: (v: boolean) => void
  onDirtyChange: (v: boolean) => void
  onHikeLocaleSaved: (v: string) => void
}) {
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
  return (
    <Dialog
      open
      aria-labelledby="hike-translation-title"
      fullWidth
      maxWidth={target.field.includes('markdown') ? 'md' : 'sm'}
      onClose={() => void dismiss()}
    >
      <DialogTitle id="hike-translation-title">
        {messages.entityList.languages[target.locale]} · {messages.translation}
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
    </Dialog>
  )
}

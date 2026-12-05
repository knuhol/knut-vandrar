import { lazy, Suspense, useContext, useId, useState } from 'react'
import { Box, Button, FormHelperText, FormLabel, Stack } from '@mui/material'

import { EditorEntity } from './EditorPanels'
import { EditorFieldRow } from './EditorFieldRow'
import { AdminSupportedIcon } from '@/icons/AdminSupportedIcon'
import { adminColor } from '@/admin/palette'
import messages from '@/admin/messages/en.json'

const labels = messages.tags
const IconPickerDialog = lazy(async () => {
  const { IconPickerDialog } = await import(
    /* webpackChunkName: "admin-icon-picker" */ './IconPickerDialog'
  )
  return { default: IconPickerDialog }
})

const iconIdentifierTypography = { fontFamily: 'monospace', fontWeight: 400 } as const

export function IconIdentifier({ children }: { children: string }) {
  return (
    <Box component="span" sx={iconIdentifierTypography}>
      {children}
    </Box>
  )
}

export function IconPicker({
  value,
  onChange,
  error,
  label = labels.icon,
  fieldPath = 'icon',
}: {
  value: string
  onChange: (value: string) => void
  error?: string
  label?: string
  fieldPath?: string
}) {
  const entity = useContext(EditorEntity)
  const accent = entity ? adminColor('entity', entity) : 'primary.main'
  const fieldId = useId()
  const [open, setOpen] = useState(false)
  return (
    <>
      <EditorFieldRow>
        <Box data-editor-control data-field={fieldPath}>
          <FormLabel
            component="span"
            data-editor-label
            id={fieldId}
            required
            error={Boolean(error)}
          >
            {label}
            <Box
              component="span"
              sx={{
                position: 'absolute',
                width: '1px',
                height: '1px',
                overflow: 'hidden',
                clipPath: 'inset(50%)',
              }}
            >
              {', ' + messages.managedTranslations.required}
            </Box>
          </FormLabel>
          <Stack
            data-editor-input
            direction="row"
            gap={1}
            alignItems="center"
            flexWrap="wrap"
            minHeight="var(--admin-field-height)"
          >
            {value && (
              <Stack
                id={fieldId + '-value'}
                direction="row"
                gap={1}
                alignItems="center"
                minWidth={0}
              >
                <Box component="span" sx={{ display: 'flex', color: accent, flexShrink: 0 }}>
                  <AdminSupportedIcon icon={value} size={20} />
                </Box>
                <Box sx={{ overflowWrap: 'anywhere' }}>
                  <IconIdentifier>{value}</IconIdentifier>
                </Box>
              </Stack>
            )}
            <Button
              size="small"
              variant="outlined"
              sx={{ alignSelf: 'center', whiteSpace: 'nowrap' }}
              aria-label={labels.chooseIcon}
              aria-haspopup="dialog"
              aria-expanded={open}
              aria-invalid={Boolean(error) || undefined}
              data-admin-validation-action
              aria-describedby={[
                fieldId,
                value ? fieldId + '-value' : undefined,
                error ? fieldId + '-error' : undefined,
              ]
                .filter(Boolean)
                .join(' ')}
              onClick={() => {
                setOpen(true)
              }}
            >
              {labels.chooseIconAction}
            </Button>
          </Stack>
          {error && (
            <FormHelperText id={fieldId + '-error'} error>
              {error}
            </FormHelperText>
          )}
        </Box>
      </EditorFieldRow>
      {open && (
        <Suspense fallback={null}>
          <IconPickerDialog
            value={value}
            accent={accent}
            onChange={onChange}
            onClose={() => {
              setOpen(false)
            }}
          />
        </Suspense>
      )}
    </>
  )
}

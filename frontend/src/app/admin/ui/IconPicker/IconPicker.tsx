import { lazy, Suspense, useContext, useId, useState } from 'react'
import { Box, Button, FormHelperText, FormLabel, Stack } from '@mui/material'

import { EditorEntity } from '../EditorPanels/EditorPanels'
import { EditorFieldRow } from '../EditorFieldRow/EditorFieldRow'
import styles from './IconPicker.module.scss'
import { AdminSupportedIcon } from '@/icons/AdminSupportedIcon'
import { adminColor } from '@/admin/palette'
import messages from '@/admin/messages/en.json'

const labels = messages.tags
const IconPickerDialog = lazy(async () => {
  const { IconPickerDialog } = await import(
    /* webpackChunkName: "admin-icon-picker" */ '../IconPickerDialog/IconPickerDialog'
  )
  return { default: IconPickerDialog }
})

export function IconIdentifier({ children }: { children: string }) {
  return (
    <Box component="span" className={styles.identifier}>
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
            <Box component="span" className={styles.hiddenLabel}>
              {', ' + messages.managedTranslations.required}
            </Box>
          </FormLabel>
          <Stack data-editor-input direction="row" className={styles.field}>
            {value && (
              <Stack id={fieldId + '-value'} direction="row" className={styles.selection}>
                <Box
                  component="span"
                  className={styles.artwork}
                  style={{ '--admin-icon-accent': accent }}
                >
                  <AdminSupportedIcon icon={value} size={20} />
                </Box>
                <Box className={styles.identifierValue}>
                  <IconIdentifier>{value}</IconIdentifier>
                </Box>
              </Stack>
            )}
            <Button
              size="small"
              variant="outlined"
              className={styles.choose}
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

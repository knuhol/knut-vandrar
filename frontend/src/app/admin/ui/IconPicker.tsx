import { useContext, useId, useMemo, useRef, useState } from 'react'
import {
  Box,
  Button,
  ButtonBase,
  FormHelperText,
  FormLabel,
  Stack,
  TextField,
  Typography,
} from '@mui/material'

import { AdminDialog } from './AdminDialog'
import { EditorEntity } from './EditorPanels'
import { EditorFieldRow } from './EditorFieldRow'
import { SupportedIcon, supportedIcons } from '@/icons/SupportedIcon'
import { adminColor } from '@/admin/palette'
import messages from '@/admin/messages/en.json'

const labels = messages.tags
const pageSize = 48

const iconIdentifierTypography = { fontFamily: 'monospace', fontWeight: 400 } as const
const iconIdentifierFieldSx = { '& .MuiInputBase-input': iconIdentifierTypography } as const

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
  const [selected, setSelected] = useState(value)
  const [search, setSearch] = useState('')
  const [limit, setLimit] = useState(pageSize)
  const input = useRef<HTMLInputElement>(null)
  const matches = useMemo(() => {
    const term = search.toLowerCase().trim()
    const words = term.split(/\s+/)
    const matching = supportedIcons.filter((id) => words.every((word) => id.includes(word)))
    const prefix = words.join('-')
    return term
      ? matching.toSorted((left, right) => {
          const rank = (id: string) => (id === prefix ? 0 : id.startsWith(prefix) ? 1 : 2)
          return rank(left) - rank(right)
        })
      : matching
  }, [search])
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
                  <SupportedIcon icon={value} size={20} />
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
                setSelected(value)
                setSearch('')
                setLimit(pageSize)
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
      <AdminDialog
        open={open}
        title={labels.chooseIcon}
        focusOnOpen={input}
        onClose={() => {
          setOpen(false)
        }}
        actions={
          <>
            <Button
              variant="outlined"
              color="inherit"
              onClick={() => {
                setOpen(false)
              }}
            >
              {messages.cancel}
            </Button>
            <Button
              variant="contained"
              disabled={!selected}
              onClick={() => {
                onChange(selected)
                setOpen(false)
              }}
            >
              {labels.useIcon}
            </Button>
          </>
        }
      >
        <Stack gap={1.5} minHeight={0}>
          <TextField
            inputRef={input}
            sx={iconIdentifierFieldSx}
            label={labels.searchIcons}
            value={search}
            onChange={(event) => {
              setSearch(event.target.value)
              setLimit(pageSize)
            }}
          />
          <Box
            sx={{
              maxHeight: 'min(48dvh, 24rem)',
              overflowY: 'auto',
              scrollbarGutter: 'stable',
              p: 0.5,
            }}
          >
            <Box
              sx={{
                display: 'grid',
                gridTemplateColumns: {
                  xs: 'repeat(2, minmax(0, 1fr))',
                  sm: 'repeat(3, minmax(0, 1fr))',
                },
                gridAutoRows: 76,
                gap: 0.75,
              }}
            >
              {matches.slice(0, limit).map((id) => (
                <ButtonBase
                  aria-label={id.replaceAll('-', ' ')}
                  aria-pressed={id === selected}
                  key={id}
                  sx={{
                    flexDirection: 'column',
                    justifyContent: 'center',
                    alignItems: 'center',
                    gap: 0.5,
                    p: 0.5,
                    minWidth: 0,
                    borderRadius: 1,
                    bgcolor: 'background.default',
                    '&[aria-pressed=true]': {
                      bgcolor: 'action.selected',
                      boxShadow: 'inset 0 0 0 1px var(--mui-palette-primary-main)',
                    },
                    '@media (hover: hover)': {
                      '&:hover:not([aria-pressed=true])': { bgcolor: 'action.hover' },
                    },
                  }}
                  onClick={() => {
                    setSelected(id)
                  }}
                >
                  <Box component="span" sx={{ display: 'flex', color: accent }}>
                    <SupportedIcon icon={id} size={24} />
                  </Box>
                  <Typography
                    component="span"
                    variant="body2"
                    noWrap
                    sx={{ width: '100%', ...iconIdentifierTypography }}
                  >
                    {id}
                  </Typography>
                </ButtonBase>
              ))}
            </Box>
            {matches.length === 0 && <Typography role="status">{messages.noRecordsYet}</Typography>}
            {matches.length > limit && (
              <Button
                sx={{ mt: 1 }}
                onClick={() => {
                  setLimit((count) => count + pageSize)
                }}
              >
                {labels.more}
              </Button>
            )}
          </Box>
        </Stack>
      </AdminDialog>
    </>
  )
}

import { useMemo, useRef, useState } from 'react'
import { Box, Button, ButtonBase, Stack, TextField, Typography } from '@mui/material'

import { AdminDialog } from './AdminDialog'
import { AdminSupportedIcon } from '@/icons/AdminSupportedIcon'
import registry from '@/icons/registry.json'
import messages from '@/admin/messages/en.json'

const labels = messages.tags
const iconIdentifierTypography = { fontFamily: 'monospace', fontWeight: 400 } as const
const pageSize = 48
const supportedIcons = Object.keys(registry)

export function IconPickerDialog({
  value,
  accent,
  onChange,
  onClose,
}: {
  value: string
  accent: string
  onChange: (value: string) => void
  onClose: () => void
}) {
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
    <AdminDialog
      open
      title={labels.chooseIcon}
      focusOnOpen={input}
      onClose={() => {
        onClose()
      }}
      actions={
        <>
          <Button
            variant="outlined"
            color="inherit"
            onClick={() => {
              onClose()
            }}
          >
            {messages.cancel}
          </Button>
          <Button
            variant="contained"
            disabled={!selected}
            onClick={() => {
              onChange(selected)
              onClose()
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
          sx={{ '& .MuiInputBase-input': iconIdentifierTypography }}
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
                  <AdminSupportedIcon icon={id} size={24} />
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
  )
}

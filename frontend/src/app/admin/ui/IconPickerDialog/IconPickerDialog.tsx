import { useMemo, useRef, useState } from 'react'
import { Box, Button, ButtonBase, Stack, TextField, Typography } from '@mui/material'
import { AdminDialog } from '../AdminDialog/AdminDialog'
import styles from './IconPickerDialog.module.scss'

import { AdminSupportedIcon } from '@/icons/AdminSupportedIcon'
import registry from '@/icons/registry.json'
import messages from '@/admin/messages/en.json'

const labels = messages.tags

const PAGE_SIZE = 48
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
  const [limit, setLimit] = useState(PAGE_SIZE)
  const input = useRef<HTMLInputElement>(null)
  const matches = useMemo(() => {
    const term = search.toLowerCase().trim()
    const words = term.split(/\s+/)
    const matching = supportedIcons.filter((id) => words.every((word) => id.includes(word)))
    const prefix = words.join('-')

    return term
      ? matching.toSorted((left, right) => {
          const rank = (id: string) => {
            if (id === prefix) {
              return 0
            }

            if (id.startsWith(prefix)) {
              return 1
            }

            return 2
          }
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
      <Stack className={styles.content}>
        <TextField
          inputRef={input}
          className={styles.query}
          label={labels.searchIcons}
          value={search}
          onChange={(event) => {
            setSearch(event.target.value)
            setLimit(PAGE_SIZE)
          }}
        />
        <Box className={styles.scroll}>
          <Box className={styles.options}>
            {matches.slice(0, limit).map((id) => (
              <ButtonBase
                aria-label={id.replaceAll('-', ' ')}
                aria-pressed={id === selected}
                key={id}
                className={styles.option}
                onClick={() => {
                  setSelected(id)
                }}
              >
                <Box
                  component="span"
                  className={styles.artwork}
                  style={{ '--admin-icon-accent': accent }}
                >
                  <AdminSupportedIcon icon={id} size={24} />
                </Box>
                <Typography component="span" variant="body2" noWrap className={styles.identifier}>
                  {id}
                </Typography>
              </ButtonBase>
            ))}
          </Box>
          {matches.length === 0 && <Typography role="status">{messages.noRecordsYet}</Typography>}
          {matches.length > limit && (
            <Button
              className={styles.more}
              onClick={() => {
                setLimit((count) => count + PAGE_SIZE)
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

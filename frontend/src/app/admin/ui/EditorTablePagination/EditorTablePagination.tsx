import { Button, MenuItem, Stack, TextField, Typography } from '@mui/material'
import styles from './EditorTablePagination.module.scss'
import messages from '@/admin/messages/en.json'

export const pageSizes = [12, 20, 50] as const

export function OrderPageSize({
  size,
  label,
  disabled,
  onChange,
}: {
  size: number
  label: string
  disabled: boolean
  onChange: (size: number) => void
}) {
  return (
    <Stack direction="row" className={styles.pageSize}>
      <Typography variant="caption" color="text.secondary">
        {label}
      </Typography>
      <TextField
        select
        fullWidth={false}
        value={size}
        disabled={disabled}
        slotProps={{ select: { inputProps: { 'aria-label': label } } }}
        onChange={(event) => {
          onChange(Number(event.target.value))
        }}
      >
        {pageSizes.map((size) => (
          <MenuItem key={size} value={size}>
            {size}
          </MenuItem>
        ))}
      </TextField>
    </Stack>
  )
}

export function OrderPageButtons({
  previousDisabled,
  nextDisabled,
  onPrevious,
  onNext,
  labels = [messages.previous, messages.next],
}: {
  previousDisabled: boolean
  nextDisabled: boolean
  onPrevious: () => void
  onNext: () => void
  labels?: [string, string]
}) {
  return (
    <Stack direction="row" className={styles.controls}>
      <Button variant="outlined" color="inherit" disabled={previousDisabled} onClick={onPrevious}>
        {labels[0]}
      </Button>
      <Button variant="outlined" color="inherit" disabled={nextDisabled} onClick={onNext}>
        {labels[1]}
      </Button>
    </Stack>
  )
}

import { Button, MenuItem, Stack, TextField, Typography } from '@mui/material'
import messages from '@/admin/messages/en.json'

export function EditorTablePagination({
  page,
  pageSize,
  choices,
  sizeLabel,
  range,
  total,
  disabled,
  onPage,
  onPageSize,
}: {
  page: number
  pageSize: number
  choices: readonly number[]
  sizeLabel: string
  range: (first: number, last: number, total: number) => string
  total: number
  disabled: boolean
  onPage: (page: number) => void
  onPageSize: (size: number) => void
}) {
  const offset = page * pageSize
  return (
    <Stack direction="row" useFlexGap flexWrap="wrap" alignItems="center" gap={1.5}>
      <Stack direction="row" alignItems="center" gap={1}>
        <Typography variant="caption" color="text.secondary">
          {sizeLabel}
        </Typography>
        <TextField
          select
          fullWidth={false}
          value={pageSize}
          disabled={disabled}
          slotProps={{ select: { inputProps: { 'aria-label': sizeLabel } } }}
          onChange={(event) => {
            onPageSize(Number(event.target.value))
          }}
        >
          {choices.map((size) => (
            <MenuItem key={size} value={size}>
              {size}
            </MenuItem>
          ))}
        </TextField>
      </Stack>
      <Typography variant="caption" color="text.secondary" role="status" sx={{ mx: 'auto' }}>
        {range(offset + 1, Math.min(offset + pageSize, total), total)}
      </Typography>
      <Stack direction="row" gap={1}>
        <Button
          size="small"
          variant="outlined"
          color="inherit"
          disabled={disabled || page === 0}
          onClick={() => {
            onPage(page - 1)
          }}
        >
          {messages.previous}
        </Button>
        <Button
          size="small"
          variant="outlined"
          color="inherit"
          disabled={disabled || offset + pageSize >= total}
          onClick={() => {
            onPage(page + 1)
          }}
        >
          {messages.next}
        </Button>
      </Stack>
    </Stack>
  )
}

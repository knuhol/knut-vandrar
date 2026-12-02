import { Box, FormLabel, Typography } from '@mui/material'
import type { ReactNode } from 'react'

import {
  fieldLayoutQueries,
  firstLabelTrack,
  formColumnGap,
  formDimensions,
  formLabelWidth,
  pixels,
  type FormWidth,
} from './adminFormLayout'
import messages from '@/admin/messages/en.json'

type ComparisonRow = {
  label?: string
  required?: boolean
  values: [ReactNode, ReactNode]
}

export function EditorComparison({
  columns,
  rows,
  columnInset = 0,
  width,
  summary,
  children,
}: {
  columns: [string, string]
  rows: ComparisonRow[]
  columnInset?: number
  width: Exclude<FormWidth, 'full'>
  summary?: { label: string; column: 0 | 1; content: ReactNode }
  children?: ReactNode
}) {
  const labelledRows = rows.some(({ label }) => Boolean(label))
  const firstColumn = labelledRows ? 2 : 1
  const pairGap = formDimensions.gap + 2 * columnInset
  const labelSpace = labelledRows ? formDimensions.labels[1].width + formDimensions.gap : 0
  const sideBySide = `@container comparison (min-width: ${pixels(labelSpace + pairGap + 2 * formDimensions.inputs.compact)})`
  const trackWidth = formDimensions.inputs[width] + columnInset
  const labelTrack = labelledRows ? `${formLabelWidth} ` : ''
  const remainingWidth = labelledRows
    ? `calc((100% - ${formLabelWidth} - 2 * ${formColumnGap}) / 2)`
    : `calc((100% - ${formColumnGap}) / 2)`
  return (
    <Box data-editor-comparison sx={{ container: 'comparison / inline-size', width: '100%' }}>
      <Box
        sx={{
          display: 'grid',
          gap: 1,
          '--admin-field-label-width': pixels(firstLabelTrack.width),
          ...fieldLayoutQueries('comparison'),
          '& .MuiInputLabel-root': {
            position: 'absolute',
            clipPath: 'inset(50%)',
            width: 1,
            height: 1,
          },
          '& > [data-comparison-heading]': { display: 'none' },
          '& [data-comparison-value]': {
            minWidth: 0,
            maxWidth: trackWidth,
          },
          [sideBySide]: {
            gridTemplateColumns: `${labelTrack}repeat(2, minmax(0, min(${pixels(trackWidth)}, ${remainingWidth})))`,
            columnGap: formColumnGap,
            alignItems: 'start',
            '& > [data-comparison-heading]': { display: 'block' },
            '& > [data-comparison-row]': { display: 'contents' },
            '& [data-comparison-value] > span': { display: 'none' },
            '& [data-comparison-label]': { minHeight: 'var(--admin-field-height)' },
          },
        }}
      >
        {columns.map((column, index) => (
          <Typography
            key={column}
            data-comparison-heading
            variant="body2"
            color="text.secondary"
            sx={{ gridColumn: index + firstColumn, paddingInlineStart: pixels(columnInset) }}
          >
            {column}
          </Typography>
        ))}
        {rows.map(({ label, required, values }) => (
          <Box key={label ?? columns[0]} data-comparison-row sx={{ display: 'grid', gap: 1 }}>
            {label && (
              <FormLabel
                component="span"
                required={required}
                data-comparison-label
                sx={{ display: 'flex', alignItems: 'center' }}
              >
                {label}
              </FormLabel>
            )}
            {values.map((value, index) => (
              <Box key={columns[index]} data-comparison-value>
                <Typography
                  component="span"
                  variant="body2"
                  color="text.secondary"
                  sx={{ paddingInlineStart: pixels(columnInset) }}
                >
                  {columns[index]}
                </Typography>
                {value}
              </Box>
            ))}
          </Box>
        ))}
        {children && <Box sx={{ gridColumn: '1 / -1' }}>{children}</Box>}
        {summary && (
          <>
            <Typography color="text.secondary">
              {summary.label}
              <Box component="span" sx={{ [sideBySide]: { display: 'none' } }}>
                {messages.separator + columns[summary.column]}
              </Box>
            </Typography>
            <Box
              sx={{
                [sideBySide]: {
                  gridColumn: summary.column + firstColumn,
                  paddingInlineStart: pixels(columnInset),
                },
              }}
            >
              {summary.content}
            </Box>
          </>
        )}
      </Box>
    </Box>
  )
}

import { Box, FormLabel, Stack, Typography } from '@mui/material'
import type { ReactNode } from 'react'

import {
  fieldLayoutQueries,
  formColumnGap,
  formDimensions,
  formLabelWidth,
  minimumFormWidth,
  pixels,
  usableInputWidth,
  type FormWidth,
} from './adminFormLayout'

type ComparisonRow = {
  label?: string
  required?: boolean
  values: [ReactNode, ReactNode]
  indicators?: [ReactNode, ReactNode]
}
const indicatorSlot = 18

export function EditorComparison({
  columns,
  rows,
  width,
  minimumInput = usableInputWidth.ordinary,
  summary,
  children,
}: {
  columns: [string, string]
  rows: ComparisonRow[]
  width: Exclude<FormWidth, 'full'>
  minimumInput?: number
  summary?: { label: string; column: 0 | 1; content: ReactNode }
  children?: ReactNode
}) {
  const labelled = rows.some(({ label }) => Boolean(label))
  const firstColumn = labelled ? 2 : 1
  const minimum = labelled
    ? minimumFormWidth(minimumInput, 2)
    : 2 * minimumInput + formDimensions.gap
  const sideBySide = `@container comparison (min-width: ${pixels(minimum)})`
  const track = pixels(formDimensions.inputs[width])
  const labelTrack = labelled ? `${formLabelWidth} ` : ''
  const remainingWidth = labelled
    ? `calc((100% - ${formLabelWidth} - 2 * ${formColumnGap}) / 2)`
    : `calc((100% - ${formColumnGap}) / 2)`
  return (
    <Box data-editor-comparison sx={{ container: 'comparison / inline-size', minWidth: 0 }}>
      <Box
        sx={{
          display: 'grid',
          gap: 1.5,
          ...fieldLayoutQueries('comparison'),
          '& .MuiInputLabel-root': {
            position: 'absolute',
            clipPath: 'inset(50%)',
            width: 1,
            height: 1,
          },
          '& [data-comparison-value] .MuiTextField-root': {
            display: 'grid',
            gridTemplateColumns: `minmax(0, min(100%, ${track})) minmax(0, 1fr)`,
            '& > .MuiInputBase-root': { gridColumn: 1 },
            '& > .MuiFormHelperText-root': { gridColumn: '1 / -1', overflowWrap: 'anywhere' },
          },
          '& [data-comparison-read-only]': { maxWidth: track },
          '& > [data-comparison-label]': { display: 'none' },
          [sideBySide]: {
            gridTemplateColumns: `${labelTrack}repeat(2, minmax(0, min(${track}, ${remainingWidth})))`,
            columnGap: formColumnGap,
            rowGap: 1,
            alignItems: 'start',
            '& > [data-comparison-group]': { display: 'contents' },
            '& [data-comparison-cell]': { display: 'contents' },
            '& > [data-comparison-label]': { display: 'block' },
            '& [data-comparison-stacked-label]': { display: 'none' },
          },
        }}
      >
        {rows.map(({ label, required, indicators }, row) =>
          label ? (
            <FormLabel
              key={label}
              data-comparison-label
              component="span"
              required={required}
              sx={{
                gridColumn: 1,
                gridRow: 2 + row,
                pt: 'max(0px, calc((var(--admin-field-height) - 1lh) / 2))',
                paddingInlineEnd: pixels(indicatorSlot * (indicators?.filter(Boolean).length ?? 0)),
                minWidth: 0,
                overflowWrap: 'anywhere',
              }}
            >
              {label}
            </FormLabel>
          ) : null,
        )}
        {columns.map((column, index) => (
          <Stack key={column} data-comparison-group gap={1} minWidth={0}>
            <Typography
              variant="body2"
              color="text.secondary"
              sx={{ gridColumn: firstColumn + index, gridRow: 1 }}
            >
              {column}
            </Typography>
            {rows.map(({ label, required, values, indicators }, row) => (
              <Box
                key={label ?? row}
                data-comparison-cell
                sx={{
                  display: 'grid',
                  rowGap: 0.5,
                  columnGap: 0.75,
                  gridTemplateColumns: 'max-content minmax(0, 1fr)',
                }}
              >
                {label && (
                  <FormLabel
                    data-comparison-stacked-label
                    component="span"
                    required={required}
                    sx={{ gridColumn: 1, gridRow: 1 }}
                  >
                    {label}
                  </FormLabel>
                )}
                {indicators?.[index] && (
                  <Box
                    sx={{
                      display: 'inline-flex',
                      alignSelf: 'center',
                      justifySelf: 'start',
                      gridColumn: 2,
                      gridRow: 1,
                      [sideBySide]: {
                        gridColumn: 1,
                        gridRow: 2 + row,
                        justifySelf: 'end',
                        alignSelf: 'start',
                        mt: 'calc((var(--admin-field-height) - 14px) / 2)',
                        marginInlineEnd: index === 0 && indicators[1] ? pixels(indicatorSlot) : 0,
                      },
                    }}
                  >
                    {indicators[index]}
                  </Box>
                )}
                <Box
                  data-comparison-value
                  sx={{
                    minWidth: 0,
                    gridColumn: '1 / -1',
                    [sideBySide]: { gridColumn: firstColumn + index, gridRow: 2 + row },
                  }}
                >
                  {values[index]}
                </Box>
              </Box>
            ))}
            {summary?.column === index && (
              <Box sx={{ [sideBySide]: { display: 'none' } }}>
                <Typography color="text.secondary">{summary.label}</Typography>
                {summary.content}
              </Box>
            )}
          </Stack>
        ))}
        {children && <Box sx={{ gridColumn: '1 / -1' }}>{children}</Box>}
        {summary && (
          <Box sx={{ display: 'none', [sideBySide]: { display: 'contents' } }}>
            <Typography color="text.secondary" sx={{ gridColumn: 1 }}>
              {summary.label}
            </Typography>
            <Box sx={{ gridColumn: summary.column + firstColumn }}>{summary.content}</Box>
          </Box>
        )}
      </Box>
    </Box>
  )
}

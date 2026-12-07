import { Box, FormLabel, Stack, Typography } from '@mui/material'
import type { ReactNode } from 'react'

import {
  comparisonIndicatorSlot,
  editorFieldGap,
  fieldIndicatorGap,
  fieldLayoutQueries,
  formColumnGap,
  formDimensions,
  formLabelWidth,
  minimumComparisonWidth,
  pixels,
  usableInputWidth,
  type FormWidth,
} from './adminFormLayout'

type ComparisonRow = {
  label?: string
  required?: readonly [boolean, boolean]
  values: [ReactNode, ReactNode]
  indicators?: [ReactNode, ReactNode]
}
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
  const hasIndicatorSlots = rows.some(({ indicators }) => indicators !== undefined)
  const indicatorWidth = hasIndicatorSlots ? comparisonIndicatorSlot : 0
  const firstColumn = labelled ? 2 : 1
  const minimum = minimumComparisonWidth(minimumInput, labelled, hasIndicatorSlots)
  const sideBySide = `@container comparison (min-width: ${pixels(minimum)})`
  const track = pixels(formDimensions.inputs[width])
  const columnTrack = pixels(formDimensions.inputs[width] + indicatorWidth)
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
            gridTemplateColumns: `${labelTrack}repeat(2, minmax(0, min(${columnTrack}, ${remainingWidth})))`,
            columnGap: formColumnGap,
            rowGap: editorFieldGap,
            alignItems: 'start',
            '& > [data-comparison-group]': { display: 'contents' },
            '& > [data-comparison-label]': { display: 'block' },
            '& [data-comparison-stacked-label]': { display: 'none' },
          },
        }}
      >
        {rows.map(({ label, required }, row) =>
          label ? (
            <FormLabel
              key={label}
              data-comparison-label
              component="span"
              required={required?.some(Boolean)}
              sx={{
                gridColumn: 1,
                gridRow: 2 + row,
                pt: 'max(0px, calc((var(--admin-field-height) - 1lh) / 2))',
                minWidth: 0,
                overflowWrap: 'anywhere',
              }}
            >
              {label}
            </FormLabel>
          ) : null,
        )}
        {columns.map((column, index) => (
          <Stack key={column} data-comparison-group gap={editorFieldGap} minWidth={0}>
            <Typography
              variant="body2"
              color="text.secondary"
              sx={{
                gridColumn: firstColumn + index,
                gridRow: 1,
                [sideBySide]: { paddingInlineStart: pixels(indicatorWidth) },
              }}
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
                  [sideBySide]: { gridColumn: firstColumn + index, gridRow: 2 + row },
                }}
              >
                {label && (
                  <FormLabel
                    data-comparison-stacked-label
                    component="span"
                    required={required?.[index]}
                  >
                    {label}
                  </FormLabel>
                )}
                <Box
                  sx={{
                    display: 'grid',
                    gridTemplateColumns: `${pixels(indicatorWidth)} minmax(0, 1fr)`,
                    alignItems: 'start',
                  }}
                >
                  {indicators?.[index] && (
                    <Box
                      sx={{
                        gridColumn: 1,
                        gridRow: 1,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'flex-end',
                        paddingInlineEnd: pixels(fieldIndicatorGap),
                        minHeight: 'var(--admin-field-height)',
                      }}
                    >
                      {indicators[index]}
                    </Box>
                  )}
                  <Box data-comparison-value sx={{ gridColumn: 2, gridRow: 1, minWidth: 0 }}>
                    {values[index]}
                  </Box>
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
            <Box
              sx={{
                gridColumn: summary.column + firstColumn,
                paddingInlineStart: pixels(indicatorWidth),
              }}
            >
              {summary.content}
            </Box>
          </Box>
        )}
      </Box>
    </Box>
  )
}

import { Box, FormLabel, Stack, Typography } from '@mui/material'
import type { ReactNode } from 'react'
import { FieldIndicator } from '../EditorFieldRow/EditorFieldRow'

import {
  comparisonIndicatorSlot,
  fieldLayoutQueries,
  formColumnGap,
  formDimensions,
  FORM_LABEL_WIDTH,
  minimumComparisonWidth,
  pixels,
  usableInputWidth,
  type FormWidth,
} from '../adminFormLayout'
import styles from './EditorComparison.module.scss'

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
  const sideBySide = `@container (min-width: ${pixels(minimum)})`
  const track = pixels(formDimensions.inputs[width])
  const columnTrack = pixels(formDimensions.inputs[width] + indicatorWidth)
  const labelTrack = labelled ? `${FORM_LABEL_WIDTH} ` : ''
  const remainingWidth = labelled
    ? `calc((100% - ${FORM_LABEL_WIDTH} - 2 * ${formColumnGap}) / 2)`
    : `calc((100% - ${formColumnGap}) / 2)`

  return (
    <Box data-editor-comparison className={styles.container}>
      <Box
        className={styles.grid}
        style={{
          '--admin-comparison-input': track,
          '--admin-comparison-indicator': pixels(indicatorWidth),
        }}
        sx={{
          ...fieldLayoutQueries(),
          [sideBySide]: {
            '--admin-comparison-columns': `${labelTrack}repeat(2, minmax(0, min(${columnTrack}, ${remainingWidth})))`,
            '--admin-comparison-column-gap': formColumnGap,
            '--admin-comparison-row-gap': 'var(--mui-spacing)',
            '--admin-comparison-alignment': 'start',
            '--admin-comparison-group': 'contents',
            '--admin-comparison-label': 'block',
            '--admin-comparison-stacked-label': 'none',
            '--admin-comparison-summary': 'contents',
            '--admin-comparison-heading-inset': pixels(indicatorWidth),
            '& [data-comparison-cell]': {
              gridColumn: 'var(--admin-cell-column)',
              gridRow: 'var(--admin-cell-row)',
            },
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
              className={styles.rowLabel}
              style={{ '--admin-cell-row': 2 + row }}
            >
              {label}
            </FormLabel>
          ) : null,
        )}
        {columns.map((column, index) => (
          <Stack key={column} data-comparison-group className={styles.column}>
            <Typography
              variant="body2"
              color="text.secondary"
              className={styles.columnHeading}
              style={{ '--admin-cell-column': firstColumn + index }}
            >
              {column}
            </Typography>
            {rows.map(({ label, required, values, indicators }, row) => (
              <Box
                key={label ?? row}
                data-comparison-cell
                className={styles.cell}
                style={{ '--admin-cell-column': firstColumn + index, '--admin-cell-row': 2 + row }}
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
                <Box className={styles.field}>
                  {indicators?.[index] && <FieldIndicator>{indicators[index]}</FieldIndicator>}
                  <Box data-comparison-value className={styles.value}>
                    {values[index]}
                  </Box>
                </Box>
              </Box>
            ))}
            {summary?.column === index && (
              <Box className={styles.stackedSummary}>
                <Typography color="text.secondary">{summary.label}</Typography>
                {summary.content}
              </Box>
            )}
          </Stack>
        ))}
        {children && <Box className={styles.attachments}>{children}</Box>}
        {summary && (
          <Box className={styles.summary}>
            <Typography color="text.secondary" className={styles.summaryLabel}>
              {summary.label}
            </Typography>
            <Box
              className={styles.summaryValue}
              style={{ '--admin-cell-column': summary.column + firstColumn }}
            >
              {summary.content}
            </Box>
          </Box>
        )}
      </Box>
    </Box>
  )
}

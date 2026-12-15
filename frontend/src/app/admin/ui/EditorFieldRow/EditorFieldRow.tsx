import { Box, Stack, Typography } from '@mui/material'
import { Children, Fragment, isValidElement, type ReactNode } from 'react'
import {
  FIELD_INDICATOR_GAP,
  FIELD_INDICATOR_SIZE,
  fieldLayoutQueries,
  formColumnGap,
  formDimensions,
  formInputWidth,
  FORM_LABEL_WIDTH,
  minimumFormWidth,
  pixels,
  usableInputWidth,
  type FormWidth,
} from '../adminFormLayout'
import styles from './EditorFieldRow.module.scss'

export const sharedInputWidth = `var(--admin-form-input, ${formInputWidth('standard')})`
const indicatorWidth = pixels(FIELD_INDICATOR_SIZE)
const indicatorGap = pixels(FIELD_INDICATOR_GAP)
const indicatorSlot = pixels(FIELD_INDICATOR_SIZE + FIELD_INDICATOR_GAP)

const cappedColumns = `minmax(0, min(100%, ${sharedInputWidth})) minmax(0, 1fr)`
const inputOffset = `calc(${FORM_LABEL_WIDTH} + ${formColumnGap})`
const horizontalColumns = `${FORM_LABEL_WIDTH} ${formColumnGap} minmax(0, min(var(--admin-control-width), calc(100% - ${inputOffset}))) minmax(0, 1fr)`
const ordinaryQuery = `@container (min-width: ${pixels(minimumFormWidth(usableInputWidth.ordinary))})`

function rowLayout(minimum: number) {
  const horizontal = `@container (min-width: ${pixels(minimumFormWidth(minimum))})`
  const labelTracks = fieldLayoutQueries()

  return {
    ...labelTracks,
    [horizontal]: {
      ...labelTracks[horizontal],
      '--admin-field-columns': horizontalColumns,
      '--admin-field-input-column': '3',
      '--admin-field-input-offset': inputOffset,
      '--admin-indicated-columns': `minmax(0, calc(${inputOffset} - ${indicatorSlot})) ${indicatorWidth} ${indicatorGap} minmax(0, min(var(--admin-control-width), calc(100% - ${inputOffset}))) minmax(0, 1fr)`,
      '--admin-indicated-label-column': '1',
      '--admin-indicated-label-padding': indicatorGap,
      '--admin-indicated-input-column': '4',
      '--admin-indicator-column': '2',
      '--admin-indicator-align': 'start',
      '--admin-indicated-field-gap': '0px',
      '--admin-field-label-inset': 'max(0px, calc((var(--admin-field-height) - 1lh) / 2))',
      '--admin-field-label-row': '1 / 3',
      '--admin-field-control-row': '1',
      '--admin-field-helper-row': '2',
      '--admin-field-select-height': '1lh',
      '--admin-field-select-wrap': 'nowrap',
    },
  }
}

const horizontalLayout = rowLayout(usableInputWidth.ordinary)
const selectionLayout = rowLayout(usableInputWidth.selection)
const dateTimeLayout = {
  ...rowLayout(usableInputWidth.dateTime),
  '--admin-control-width': `max(${sharedInputWidth}, ${pixels(usableInputWidth.dateTime)})`,
}
const ratingLayout = rowLayout(usableInputWidth.rating)

export function EditorFormGroup({
  children,
  width = 'standard',
}: {
  children: ReactNode
  width?: FormWidth
}) {
  return (
    <Stack
      data-editor-form-group={width}
      className={styles.formGroup}
      style={{ '--admin-form-input': formInputWidth(width) }}
    >
      {children}
    </Stack>
  )
}

export function EditorReadOnlyFields({
  rows,
  align,
  width,
  monospace = false,
}: {
  rows: { label: string; value: ReactNode }[]
  align?: 'center' | 'start'
  width?: FormWidth
  monospace?: boolean
}) {
  return (
    <Box
      className={styles.container}
      style={width && { '--admin-form-input': formInputWidth(width) }}
    >
      <Stack component="dl" data-editor-read-only className={styles.readOnly} sx={horizontalLayout}>
        {rows.map(({ label, value }) => (
          <Box key={label} className={styles.readOnlyRow} data-align={align}>
            <Typography component="dt" color="text.secondary">
              {label}
            </Typography>
            <Typography
              component="dd"
              className={styles.readOnlyValue}
              sx={monospace ? { fontFamily: 'monospace' } : undefined}
            >
              {value}
            </Typography>
          </Box>
        ))}
      </Stack>
    </Box>
  )
}

export function EditorFieldStack({
  children,
  fill = false,
}: {
  children: ReactNode
  fill?: boolean
}) {
  return (
    <Stack className={styles.stack} data-fill={fill || undefined}>
      {children}
    </Stack>
  )
}

export function EditorFieldGrid({ children, width }: { children: ReactNode; width?: FormWidth }) {
  function rows(controls: ReactNode): ReactNode {
    return Children.map(controls, (control) => {
      if (isValidElement<{ children: ReactNode }>(control) && control.type === Fragment) {
        return <Fragment>{rows(control.props.children)}</Fragment>
      }
      return control == null ? null : <EditorFieldRow>{control}</EditorFieldRow>
    })
  }
  return <EditorFormGroup width={width}>{rows(children)}</EditorFormGroup>
}

export function FieldIndicator({ children }: { children: ReactNode }) {
  return (
    <Box data-editor-field-indicator className={styles.indicator}>
      {children}
    </Box>
  )
}

/** Let MUI own the label/control association and error description at both widths. */
export function EditorFieldRow({
  children,
  field,
  stacked = false,
  editorial = false,
  labelHidden = false,
  labelAdornment,
  controlOnly = false,
  controlWidth,
}: {
  children: ReactNode
  field?: string
  stacked?: boolean
  editorial?: boolean
  labelHidden?: boolean
  labelAdornment?: ReactNode
  controlOnly?: boolean
  controlWidth?: Exclude<FormWidth, 'full'>
}) {
  const vertical = stacked || editorial || labelHidden

  let inputWidth
  if (controlWidth) {
    inputWidth = formInputWidth(controlWidth)
  } else if (editorial) {
    inputWidth = '100%'
  }

  let layoutRules
  if (vertical) {
    if (stacked && !editorial) {
      layoutRules = { [ordinaryQuery]: { '--admin-field-columns': cappedColumns } }
    }
  } else {
    layoutRules = {
      '&:not(:has([role="combobox"], input[type="datetime-local"], [data-editor-rating]))':
        horizontalLayout,
      '&:has([role="combobox"]):not(:has(input[type="datetime-local"], [data-editor-rating]))':
        controlWidth
          ? rowLayout(Math.max(usableInputWidth.selection, formDimensions.inputs[controlWidth]))
          : selectionLayout,
      '&:has(input[type="datetime-local"]):not(:has([data-editor-rating]))': dateTimeLayout,
      '&:has([data-editor-rating])': ratingLayout,
    }
  }

  return (
    <Box
      data-editor-field-row
      data-field={field}
      className={styles.row}
      data-hidden-label={labelHidden || undefined}
      style={{
        '--admin-form-input': inputWidth,
      }}
    >
      <Box
        className={styles.layout}
        data-indicated={Boolean(labelAdornment) || undefined}
        data-hidden-label={labelHidden || undefined}
        sx={layoutRules}
      >
        {labelAdornment && <FieldIndicator>{labelAdornment}</FieldIndicator>}
        {controlOnly ? <Box className={styles.controls}>{children}</Box> : children}
      </Box>
    </Box>
  )
}

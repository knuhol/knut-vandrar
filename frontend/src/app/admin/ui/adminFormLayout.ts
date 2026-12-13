export const formDimensions = {
  labels: [
    { minimum: 360, width: 112 },
    { minimum: 480, width: 128 },
    { minimum: 640, width: 160 },
  ],
  gap: 16,
  inputs: {
    compact: 160,
    standard: 240,
    medium: 320,
    wide: 480,
  },
} as const

export type FormWidth = keyof typeof formDimensions.inputs | 'full'

export function pixels(value: number) {
  return String(value) + 'px'
}

export const formColumnGap = pixels(formDimensions.gap)
export const EDITOR_FIELD_GAP = 1
export const FIELD_INDICATOR_SIZE = 24
export const FIELD_INDICATOR_GAP = 8
export const comparisonIndicatorSlot = FIELD_INDICATOR_SIZE + FIELD_INDICATOR_GAP
export const [firstLabelTrack] = formDimensions.labels

export const FORM_LABEL_WIDTH = 'var(--admin-field-label-width)'
export const usableInputWidth = {
  ordinary: 160,
  selection: 224,
  dateTime: 256,
  rating: 200,
} as const

export function minimumFormWidth(input: number, columns = 1) {
  for (const [index, label] of formDimensions.labels.entries()) {
    const required = Math.max(label.minimum, label.width + columns * (input + formDimensions.gap))
    if (required < (formDimensions.labels.at(index + 1)?.minimum ?? Infinity)) {
      return required
    }
  }
  return Infinity
}

export function minimumComparisonWidth(input: number, labelled: boolean, indicators: boolean) {
  const column = input + (indicators ? comparisonIndicatorSlot : 0)
  return labelled ? minimumFormWidth(column, 2) : 2 * column + formDimensions.gap
}

export function fieldLayoutQueries() {
  return Object.fromEntries(
    formDimensions.labels.map(({ minimum, width }) => [
      `@container (min-width: ${pixels(minimum)})`,
      { '--admin-field-label-width': pixels(width) },
    ]),
  )
}

export function formInputWidth(width: FormWidth) {
  return width === 'full' ? '100%' : pixels(formDimensions.inputs[width])
}

export const editorPanels = { gap: 12, desktopPadding: 16, borders: 4 } as const
export const editorPanelChrome = 2 * editorPanels.desktopPadding + editorPanels.borders

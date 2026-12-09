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
export const editorFieldGap = 1
export const fieldIndicatorSize = 24
export const fieldIndicatorGap = 8
export const comparisonIndicatorSlot = fieldIndicatorSize + fieldIndicatorGap
export const [firstLabelTrack] = formDimensions.labels
export const mobileEditorInset = 12

export const formLabelWidth = 'var(--admin-field-label-width)'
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

export function fieldLayoutQueries(container: string) {
  return Object.fromEntries(
    formDimensions.labels.map(({ minimum, width }) => [
      `@container ${container} (min-width: ${pixels(minimum)})`,
      { '--admin-field-label-width': pixels(width) },
    ]),
  )
}

export function formInputWidth(width: FormWidth) {
  return width === 'full' ? '100%' : pixels(formDimensions.inputs[width])
}

export const editorPanels = { gap: 12, desktopPadding: 16, borders: 4 } as const
export const editorPanelGap = pixels(editorPanels.gap)
export const editorPanelChrome = 2 * editorPanels.desktopPadding + editorPanels.borders
export const editorSectionInset = 16
export const compactSectionBarHeight = 48
export const stickySectionsScrollMargin = `calc(var(--admin-editor-sticky-top, 0px) + ${pixels(
  compactSectionBarHeight,
)} + 8px)`
export const editorIndexWidth = 224
// Leave room for two 480 px form groups, with their panel insets, beside the index.
export const sideIndexLayout = `@container editorWorkspace (min-width: ${pixels(
  2 * (formDimensions.labels[1].minimum + editorPanelChrome) +
    2 * editorSectionInset +
    editorPanels.gap +
    formDimensions.gap +
    editorIndexWidth,
)})`

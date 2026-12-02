export const formDimensions = {
  label: 192,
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

export const formLabelWidth = pixels(formDimensions.label)
export const formColumnGap = pixels(formDimensions.gap)
export const formHorizontalMinimum =
  formDimensions.label + formDimensions.gap + formDimensions.inputs.compact

export function formInputWidth(width: FormWidth) {
  return width === 'full' ? '100%' : pixels(formDimensions.inputs[width])
}

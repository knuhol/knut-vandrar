import * as tabler from '@tabler/icons-react'
import type { IconProps, TablerIcon } from '@tabler/icons-react'

import registry from './registry.json'

export const supportedIcons = Object.keys(registry)
const iconNames: Readonly<Record<string, string>> = registry
const components: Readonly<Record<string, unknown>> = tabler

export function SupportedIcon({ icon, ...props }: IconProps & { icon: string }) {
  const name = Object.hasOwn(iconNames, icon) ? iconNames[icon] : undefined
  const Component = (name ? components[name] : tabler.IconTag) as TablerIcon
  return <Component aria-hidden="true" {...props} />
}

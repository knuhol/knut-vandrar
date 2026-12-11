// Expose the canonical CSS names to the remaining Tailwind consumers until Batch 10c.
import { readPublicTokens } from './src/styles/publicTokens.mjs'

const { values, breakpoints } = readPublicTokens()
const extend = { screens: breakpoints }
for (const [name, value] of values) {
  const [namespace, ...parts] = name.split('-')
  if (namespace === 'breakpoint') {
    continue
  }
  const key = parts.join('-') || 'DEFAULT'
  const group = namespace === 'container' ? 'containers' : namespace
  const entries = (extend[group] ??= {})
  // Container conditions require literal dimensions. Font families must resolve
  // next/font variables on the element carrying them.
  const literal = namespace === 'container' || (namespace === 'font' && !key.startsWith('weight-'))
  entries[key] = literal ? value : `var(--${name})`
}
export default { theme: { extend } }

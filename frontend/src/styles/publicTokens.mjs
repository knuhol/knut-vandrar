import { readFileSync } from 'node:fs'

/** Public CSS is the source for browser queries, Sass media rules and responsive image sizes. */
export function readPublicTokens(
  css = readFileSync(new URL('./tokens.css', import.meta.url), 'utf8'),
) {
  const values = new Map(
    [...css.matchAll(/^\s*--([\w-]+):\s*([^;]+);/gm)].map(([, name, value]) => [
      name,
      value.trim(),
    ]),
  )
  function namespacedValues(prefix) {
    return Object.fromEntries(
      [...values]
        .filter(([name]) => name.startsWith(prefix))
        .map(([name, value]) => [name.slice(prefix.length), value]),
    )
  }
  const breakpoints = namespacedValues('breakpoint-')
  const containers = namespacedValues('container-')
  function number(name, pattern) {
    const match = values.get(name)?.match(pattern)
    if (!match) {
      throw new Error(`Invalid or missing public design token: --${name}`)
    }

    return Number(match[1])
  }
  for (const name of ['tablet', 'content-columns', 'desktop', 'wide', 'ultra-wide']) {
    number('breakpoint-' + name, /^(\d+(?:\.\d+)?)px$/)
  }
  const spacing = number('spacing', /^(\d+(?:\.\d+)?)px$/)
  const page = number('container-page', /^(\d+)px$/)
  const gutter = (name) =>
    spacing * number('spacing-' + name, /^calc\(var\(--spacing\) \* (\d+)\)$/)
  const featuredCoverSizes = {
    home: `(min-width: ${breakpoints.desktop}) min(${page / 2}px, calc(50vw - ${gutter('wide-gutter-desktop')}px)), min(${page / 2}px, calc(50vw - ${gutter('wide-gutter-tablet')}px))`,
    collection: `calc(min(50vw, ${page / 2}px) - ${gutter('content-gutter-tablet') + gutter('hike-selection-side')}px)`,
  }

  return { values, breakpoints, containers, featuredCoverSizes }
}

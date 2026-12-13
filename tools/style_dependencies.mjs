/** Follow static stylesheet dependencies without evaluating user Sass or reading outside source. */
import path from 'node:path'

import { decodeCssEscapes } from '../frontend/scripts/css-escapes.mjs'
import { sassLoadPaths } from '../frontend/src/styles/sassPaths.mjs'

const SASS_EXTENSIONS = ['.scss', '.sass', '.css']

// Replace strings with numbered slots so text containing an import or a comment stays data.
function styleTokens(name, source) {
  const values = []
  const tokens =
    /"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|url\(\s*(?:https?:)?\/\/[^)]*\)|\/\*[\s\S]*?\*\/|\/\/[^\r\n]*/gi
  const statements = source.replace(tokens, (token) => {
    if (token.startsWith('/*')) return ' '
    if (token.startsWith('//') && name.endsWith('.scss')) return ' '
    if (token[0] !== '"' && token[0] !== "'") return token

    values.push(token.slice(1, -1))
    return `"${values.length - 1}"`
  })

  return { statements, values }
}

function* dependencies(statements, values) {
  // A single import can have several comma-separated targets and media conditions.
  const imports = /@(import|use|forward|reference)\b\s*([^;{}]+)/gi
  const paths = /(?:^|,)\s*(?:url\(\s*)?(?:"(\d+)"|([^"\s;,)]+))/gi
  for (const [, directive, statement] of statements.matchAll(imports)) {
    for (const [, slot, bare] of statement.matchAll(paths)) {
      yield { reference: bare ?? values[slot], legacy: directive.toLowerCase() === 'import' }
    }
  }

  // Sass meta.load-css may be namespaced, aliased or imported with "as *".
  const loadCss = /@include\s+(?:[\w-]+\.)?load[-_]css\s*\(([^;{}]*)/g
  const literalUrl = /(?:^|\$url\s*:)\s*(?:\(\s*)*(?:"(\d+)"|([a-z_-][\w-]*))(?=\s*[,)])/i
  for (const [, args] of statements.matchAll(loadCss)) {
    const literal = literalUrl.exec(args)
    if (literal) yield { reference: literal[2] ?? values[literal[1]] }
  }

  const modules =
    /(?:\b(?:composes|compose-with)\s*:[^;{}]*?\bfrom\s*|@value\s+[^;{}]*?\bfrom\s*|:import\(\s*)"(\d+)"/gi
  for (const [, slot] of statements.matchAll(modules)) yield { reference: values[slot] }
}

function findSheet(files, base, extensions, legacy) {
  const partial = path.posix.join(path.posix.dirname(base), '_' + path.posix.basename(base))
  const variants = legacy ? ['.import', ''] : ['']

  for (const suffix of variants) {
    for (const extension of extensions) {
      for (const stem of [base, partial]) {
        const name = stem + suffix + extension
        if (files.has(name)) return name
      }
    }
  }
}

function resolveStyle(files, base, legacy) {
  if (base.endsWith('/')) {
    return findSheet(files, path.posix.join(base, 'index'), SASS_EXTENSIONS, legacy)
  }

  const extension = path.posix.extname(base)
  if (SASS_EXTENSIONS.includes(extension)) {
    return findSheet(files, base.slice(0, -extension.length), [extension], legacy)
  }

  return (
    findSheet(files, base, SASS_EXTENSIONS, legacy) ??
    findSheet(files, path.posix.join(base, 'index'), SASS_EXTENSIONS, legacy)
  )
}

function resolveReference(files, owner, reference, legacy, failures) {
  if (reference.startsWith('@/')) return resolveStyle(files, reference.slice(2), legacy)
  if (reference.includes(':')) return undefined

  for (const folder of [path.posix.dirname(owner), ...sassLoadPaths]) {
    const base = path.posix.join(folder, reference)
    if (base === '..' || base.startsWith('../')) {
      failures.push(`Dependency outside frontend/src: ${owner} -> ${reference}`)
      return
    }

    const target = resolveStyle(files, base, legacy)
    if (target) return target
  }
}

export function styleReferences(name, source, files, failures) {
  const { statements, values } = styleTokens(name, source)
  const retired =
    /@(?:apply|theme|tailwind|config|utility|variant|custom-variant|reference|source|plugin)\b|--tw-/
  if (retired.test(statements)) failures.push(`Retired utility directive or variable: ${name}`)

  const references = new Set()
  for (const dependency of dependencies(statements, values)) {
    const { legacy } = dependency
    const location = decodeCssEscapes(dependency.reference)
    if (location.includes('#{')) continue

    let reference
    try {
      reference = decodeURIComponent(location.split(/[?#]/, 1)[0])
    } catch {
      failures.push('Invalid URL escape in stylesheet dependency: ' + name)
      continue
    }

    references.add(resolveReference(files, name, reference, legacy, failures) ?? reference)
  }

  return references
}

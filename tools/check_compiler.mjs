/** Verify the pinned Next production transform on the home page's own navigation provider. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import ts from 'typescript'

const PROVIDER = 'ReadingNavigationProvider'

function readsCache(node) {
  if (ts.isFunctionLike(node)) return false
  if (
    ts.isBinaryExpression(node) &&
    ts.isElementAccessExpression(node.left) &&
    node.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken &&
    ts.isCallExpression(node.right) &&
    node.right.expression.getText() === 'Symbol.for' &&
    node.right.arguments[0]?.text === 'react.memo_cache_sentinel'
  ) {
    return true
  }

  return ts.forEachChild(node, readsCache)
}

// React's runtime defines the same symbol with the compiler off. Only inspect the
// function exported by the app in Turbopack's [exportName, kind, value] list.
export function transformedProvider(code) {
  if (!code.includes(PROVIDER)) return false
  const source = ts.createSourceFile('chunk.js', code, ts.ScriptTarget.Latest, true)
  function findExport(node) {
    if (ts.isArrayLiteralExpression(node)) {
      const index = node.elements.findIndex((entry) => entry.text === PROVIDER)
      const value = node.elements[index + 2]
      if (index >= 0 && value && ts.isFunctionExpression(value) && readsCache(value.body)) {
        return true
      }
    }

    return ts.forEachChild(node, findExport)
  }

  return Boolean(findExport(source))
}

export function checkCompiler(build) {
  const manifest = join(build, 'server/app/[locale]/page_client-reference-manifest.js')
  const text = readFileSync(manifest, 'utf8')
  const assignment = text.match(/__RSC_MANIFEST\["\/\[locale\]\/page"\]\s*=\s*(\{.*\});?\s*$/s)
  assert(assignment, 'Expected the Next home page client manifest. Check the pinned build format.')
  const { clientModules } = JSON.parse(assignment[1])
  const provider = Object.keys(clientModules).find((key) =>
    key.endsWith('/src/components/ReadingNavigation.tsx'),
  )
  assert(provider, 'Home page no longer loads ReadingNavigation. Review the compiler check target.')

  const transformed = clientModules[provider].chunks.some((url) => {
    assert.match(url, /^\/_next\/static\/chunks\/[\w.-]+\.js$/)
    const chunk = join(build, 'static/chunks', url.split('/').at(-1))

    return transformedProvider(readFileSync(chunk, 'utf8'))
  })
  assert(
    transformed,
    'Expected a React Compiler cache in ReadingNavigationProvider. Inspect the production output and compiler settings.',
  )
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  checkCompiler(resolve(process.argv[2] ?? 'frontend', '.next'))
}

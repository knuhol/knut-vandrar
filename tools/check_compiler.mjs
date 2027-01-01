/** Verify the pinned Next production transform on the home page's own navigation provider. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runInNewContext } from 'node:vm'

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

// The pinned Turbopack build registers this module as [id, factory] in its chunk.
// The factory exports the provider using its own context's .s([name, kind, value]).
function exportsCachedProvider(factory) {
  if (!factory || !ts.isArrowFunction(factory) || !ts.isBlock(factory.body)) return false
  const context = factory.parameters[0]?.name.getText()

  return factory.body.statements.some((statement) => {
    if (!ts.isExpressionStatement(statement)) return false
    const call = statement.expression
    if (!ts.isCallExpression(call) || call.expression.getText() !== `${context}.s`) return false
    // A second argument registers a different module from a merged factory.
    if (call.arguments.length !== 1) return false
    const entries = call.arguments[0]
    if (!entries || !ts.isArrayLiteralExpression(entries)) return false

    const index = entries.elements.findIndex((entry) => entry.text === PROVIDER)
    if (index < 0 || entries.elements[index + 1]?.getText() !== '0') return false
    const value = entries.elements[index + 2]

    return value && ts.isFunctionExpression(value) && readsCache(value.body)
  })
}

// React's runtime defines the same symbol even when compilation is disabled.
export function transformedProvider(code, moduleId) {
  if (!code.includes(PROVIDER)) return false
  const source = ts.createSourceFile('chunk.js', code, ts.ScriptTarget.Latest, true)
  if (source.parseDiagnostics.length) return false

  return source.statements.some((statement) => {
    if (!ts.isExpressionStatement(statement)) return false
    const call = statement.expression
    if (!ts.isCallExpression(call) || !ts.isPropertyAccessExpression(call.expression)) return false
    const target = call.expression
    const receiver = target.expression.getText()
    if (target.name.text !== 'push' || !/^\(?globalThis\.TURBOPACK\b/.test(receiver)) {
      return false
    }
    const chunk = call.arguments[0]
    if (!chunk || !ts.isArrayLiteralExpression(chunk)) return false

    return chunk.elements.some(
      (entry, index) =>
        ts.isNumericLiteral(entry) &&
        entry.text === String(moduleId) &&
        exportsCachedProvider(chunk.elements[index + 1]),
    )
  })
}

export function checkCompiler(build) {
  const manifest = join(build, 'server/app/[locale]/page_client-reference-manifest.js')
  const source = readFileSync(manifest, 'utf8')
  // Next emits an executable manifest with shared tables for chunk paths.
  const modules = runInNewContext(
    `${source}\n;JSON.stringify(globalThis.__RSC_MANIFEST?.['/[locale]/page']?.clientModules)`,
    Object.create(null),
    { filename: manifest, timeout: 1000, contextCodeGeneration: { strings: false, wasm: false } },
  )
  assert(modules, 'Expected the Next home page client manifest. Check the pinned build format.')
  const clientModules = JSON.parse(modules)
  const providers = Object.keys(clientModules).filter((key) =>
    key.endsWith('/src/components/ReadingNavigation.tsx'),
  )
  assert.equal(providers.length, 1, 'Expected exactly one ReadingNavigation module on the home page.')
  const provider = clientModules[providers[0]]

  const transformed = provider.chunks.some((url) => {
    assert.match(url, /^\/_next\/static\/chunks\/[\w.-]+\.js$/)
    const chunk = join(build, 'static/chunks', url.split('/').at(-1))

    return transformedProvider(readFileSync(chunk, 'utf8'), provider.id)
  })
  assert(
    transformed,
    'Expected a React Compiler cache in ReadingNavigationProvider. Inspect the production output and compiler settings.',
  )
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  checkCompiler(resolve(process.argv[2] ?? 'frontend', '.next'))
}

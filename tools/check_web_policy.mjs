/** Inspect parsed comments and actual compiler directives, including tests and build scripts. */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript-eslint'
import { unwrap } from '../frontend/scripts/expressions.mjs'

const COMMENT =
  /^\s*(?:[*/]+\s*)?(?:eslint(?:-|\s+(?=[\w'"@/.-]+\s*:))|stylelint-disable|prettier-ignore|@ts-(?:expect-error|ignore|nocheck)|@react-compiler-disable)/im

// These negative type tests must keep rejecting the visual override on this exact line.
const NEGATIVE_TESTS = new Map([
  [
    'frontend/tests/specs/components/Heading.spec.tsx',
    [
      '// @ts-expect-error Visual overrides are also rejected by the public TypeScript contract.',
      "render(<Heading {...{ className: 'external', style: { color: 'red' } }}>Trail</Heading>)",
    ],
  ],
  [
    'frontend/tests/specs/components/MenuItem.spec.tsx',
    [
      '{/* @ts-expect-error Visual overrides are also rejected by the TypeScript contract. */}',
      '<MenuItem asChild active level={2} {...visual}>',
    ],
  ],
])

const NEXT_ROUTE_OPTIONS = new Set([
  'dynamic',
  'dynamicParams',
  'revalidate',
  'fetchCache',
  'runtime',
  'preferredRegion',
  'maxDuration',
])
const NEXT_ENTRY = /^(?:.*\/)?(?:layout|page|route)\.[jt]sx?$/
const NEXT_COMPONENT =
  /^(?:global-not-found|global-error|(?:.*\/)?(?:layout|page|default|loading|not-found|error|template|forbidden|unauthorized|opengraph-image|twitter-image|icon|apple-icon))\.[jt]sx?$/
const CONSTANT = /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*$/

function isScalarLiteral(initializer) {
  const value = unwrap(initializer)
  if (value.type === 'TemplateLiteral') return value.expressions.length === 0
  if (value.type === 'UnaryExpression' && ['+', '-'].includes(value.operator)) {
    const operand = unwrap(value.argument)

    return operand.type === 'Literal' && ['number', 'bigint'].includes(typeof operand.value)
  }

  return (
    value.type === 'Literal' &&
    ['number', 'bigint', 'boolean', 'string'].includes(typeof value.value)
  )
}

function nextFile(path) {
  const root = 'frontend/src/app/'
  if (!path.startsWith(root)) return ''

  // Next excludes private folders and their entire subtree from routing.
  const relative = path.slice(root.length)
  if (relative.split('/').some((part) => part.startsWith('_'))) return ''

  return relative
}

function declarationErrors(path, statements) {
  const errors = []
  const entry = NEXT_ENTRY.test(nextFile(path))
  for (const statement of statements) {
    const exported = statement.type === 'ExportNamedDeclaration'
    const declaration = exported ? statement.declaration : statement
    if (declaration?.type !== 'VariableDeclaration' || declaration.kind !== 'const') continue

    for (const { id, init } of declaration.declarations) {
      if (id.type !== 'Identifier' || !init || CONSTANT.test(id.name)) continue
      if (exported && entry && NEXT_ROUTE_OPTIONS.has(id.name)) continue
      if (isScalarLiteral(init)) {
        errors.push(
          `${path}:${id.loc.start.line}: Use UPPER_SNAKE_CASE for module constant ${id.name}.`,
        )
      }
    }
  }

  return errors
}

export function violations(path, code) {
  const { ast, visitorKeys } = ts.parser.parseForESLint(code, {
    filePath: path,
    jsx: true,
    comment: true,
    loc: true,
    range: true,
  })
  const errors = declarationErrors(path, ast.body)
  const lines = code.split(/\r?\n/)
  let expected = NEGATIVE_TESTS.get(path)

  for (const comment of ast.comments) {
    if (!COMMENT.test(comment.value)) continue
    const line = comment.loc.start.line
    if (expected && expected.every((text, index) => lines[line - 1 + index]?.trim() === text)) {
      expected = undefined
      continue
    }

    errors.push(`${path}:${line}: Remove the suppression and fix the source.`)
  }

  if (expected) errors.push(`${path}:1: Review the changed or unused negative test.`)

  let hasMarkup = false
  function visit(node) {
    if (node.type === 'JSXElement' || node.type === 'JSXFragment') hasMarkup = true
    if (
      node.type === 'ExpressionStatement' &&
      ['use no memo', 'use no forget'].includes(node.directive)
    ) {
      errors.push(`${path}:${node.loc.start.line}: Remove the React Compiler opt-out.`)
    }

    for (const key of visitorKeys[node.type] ?? []) {
      const field = node[key]
      if (Array.isArray(field)) field.filter(Boolean).forEach(visit)
      else if (field) visit(field)
    }
  }
  visit(ast)

  const component = /\.[jt]sx$/.test(path) || (hasMarkup && /\.[cm]?js$/.test(path))
  if (component && path.startsWith('frontend/src/') && !NEXT_COMPONENT.test(nextFile(path))) {
    const filename = path.split('/').at(-1)
    if (!/^[A-Z][A-Za-z0-9]*\.(?:[jt]sx|[cm]?js)$/.test(filename)) {
      errors.push(`${path}:1: Use a PascalCase filename for a component.`)
    }
  }

  return errors
}

if (resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const files = execFileSync('git', ['ls-files', '-cz', '--others', '--exclude-standard'], {
    encoding: 'utf8',
  })
  for (const path of files.split('\0')) {
    if (!/\.[cm]?[jt]sx?$/.test(path) || !existsSync(path)) continue
    for (const error of violations(path, readFileSync(path, 'utf8'))) {
      console.error(error)
      process.exitCode = 1
    }
  }
}

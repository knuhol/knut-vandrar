/** Inspect parsed comments and actual compiler directives, including tests and build scripts. */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript-eslint'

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

export function violations(path, code) {
  const { ast, visitorKeys } = ts.parser.parseForESLint(code, {
    filePath: path,
    jsx: true,
    comment: true,
    loc: true,
    range: true,
  })
  const errors = []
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

  function visit(node) {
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

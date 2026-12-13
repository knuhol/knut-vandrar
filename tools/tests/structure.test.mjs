import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { violations } from '../check_web_policy.mjs'

function measure(code) {
  const script = fileURLToPath(new URL('../structure.mjs', import.meta.url))
  const input = JSON.stringify([{ path: 'frontend/src/Card.tsx', code }])

  return spawnSync(process.execPath, [script], { input, encoding: 'utf8' })
}

test('measure callback lifetime and branch depth independently of its component', () => {
  const check = measure(`export function Card({ open }: Props) {
    useEffect(() => {
      if (open) {
        while (pending()) flush()
      }
    }, [open])

    return <article />
  }`)
  assert.equal(check.status, 0, check.stderr)
  const [[file, component, effect]] = JSON.parse(check.stdout)
  assert.equal(file.values['file lines'], 8)
  assert.equal(component.values.parameters, 1)
  assert.equal(component.values['function lines'], 8)
  assert.equal(component.values.complexity, 1)
  assert.equal(effect.values.statements, 2)
  assert.equal(effect.values.depth, 2)
  assert.equal(effect.values.complexity, 3)
  assert.match(effect.name, /Card\.useEffect callback/)
})

test('broken source cannot produce a clean report', () => {
  const check = measure('export function Card(')
  assert.notEqual(check.status, 0)
  assert.match(check.stderr, /Card\.tsx:1/)
})

test('methods retain separate counts even when a sibling is larger', () => {
  const check = measure(`class Reader {
    load(a,b,c,d,e,f,g) {}
    save(a,b,c,d,e,f) {}
    clear = (a,b,c,d,e,f) => {}
  }
  const adapter = { load(a,b,c,d,e,f) {}, get: (a,b,c,d,e,f) => {} }`)
  assert.equal(check.status, 0, check.stderr)
  const [[file, load, save, clear, adapter, get]] = JSON.parse(check.stdout)
  assert.equal(file.values.parameters, undefined)
  assert.equal(load.name, '<file>.Reader.load')
  assert.equal(load.values.parameters, 7)
  assert.equal(save.values.parameters, 6)
  for (const method of [clear, adapter, get]) assert.equal(method.values.parameters, 6)
})

test('web policy distinguishes comments and directives from examples in strings', () => {
  const check = (code) => violations('test.ts', code)
  assert.deepEqual(check("const guide = '// @ts-ignore'"), [])
  assert.deepEqual(check('// ESLint locates method diagnostics on the key'), [])
  for (const code of [
    '// @ts-ignore',
    '/// @ts-nocheck',
    '/* eslint-disable */',
    '/* eslint "no-console": "off" */',
    '// prettier-ignore',
    "function Hook() { 'use no memo' }",
    "'use no forget'",
  ]) {
    assert.match(check(code)[0], /test\.ts:1:/, code)
  }
})

test('negative type controls cannot be borrowed by another statement', () => {
  const path = 'frontend/tests/specs/components/Heading.spec.tsx'
  const comment =
    '// @ts-expect-error Visual overrides are also rejected by the public TypeScript contract.'
  const line =
    "render(<Heading {...{ className: 'external', style: { color: 'red' } }}>Trail</Heading>)"
  assert.deepEqual(violations(path, [comment, line].join('\n')), [])
  assert.ok(violations(path, [comment, "const n: number = 'hello'"].join('\n')).length)
  assert.ok(violations(path, [comment, line, comment, line].join('\n')).length)
})

test('type signatures cannot conceal new parameter findings', () => {
  const check = measure(`interface Commands { run: (a,b,c,d,e,f,g) => void }
    declare function save(a,b,c,d,e,f): void`)
  assert.equal(check.status, 0, check.stderr)
  const [[file, run, save]] = JSON.parse(check.stdout)
  assert.equal(file.values.parameters, undefined)
  assert.equal(run.values.parameters, 7)
  assert.equal(save.values.parameters, 6)
})

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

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

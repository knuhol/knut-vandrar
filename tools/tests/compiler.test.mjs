import assert from 'node:assert/strict'
import { test } from 'node:test'
import { transformedProvider } from '../check_compiler.mjs'

const CACHE = 'if (memo[0] === Symbol.for("react.memo_cache_sentinel")) memo[0] = 1'

function chunk(provider, sibling = '') {
  const entries = `["ReadingNavigationProvider",0,function(){${provider}},"other",0,function(){${sibling}}]`

  return `globalThis.TURBOPACK.push([document.currentScript,42,m=>{m.s(${entries})}])`
}

test('recognizes the cache check inside the navigation provider', () => {
  assert.equal(transformedProvider(chunk(CACHE), 42), true)
})

test('only the manifest module and its own export registration count', () => {
  const actual = chunk(CACHE)
  assert.equal(transformedProvider(actual, 27), false)
  assert.equal(transformedProvider(chunk('') + ';' + actual.replace('42,', '27,'), 42), false)
  assert.equal(transformedProvider(actual.replace('m.s(', 'other.s('), 42), false)
  assert.equal(transformedProvider(actual.replace('m.s(', 'void ('), 42), false)
  assert.equal(transformedProvider(actual.replace('])}', '],27)}'), 42), false)
  assert.equal(transformedProvider(actual.slice(0, -2), 42), false)
  assert.equal(transformedProvider(actual.replace(',0,function', ',1,function'), 42), false)
  assert.equal(transformedProvider(actual.replace('globalThis.TURBOPACK', 'other'), 42), false)
})

test('the React runtime, another component and comments cannot satisfy the compiler check', () => {
  const runtime = 'const marker = Symbol.for("react.memo_cache_sentinel")'
  assert.equal(transformedProvider(runtime, 42), false)
  assert.equal(transformedProvider(chunk(runtime, CACHE), 42), false)
  assert.equal(transformedProvider(chunk('/* ' + CACHE + ' */'), 42), false)
  assert.equal(transformedProvider(chunk('', CACHE), 42), false)
  assert.equal(transformedProvider(chunk('function nested() {' + CACHE + '}'), 42), false)
})

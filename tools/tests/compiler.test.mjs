import assert from 'node:assert/strict'
import { test } from 'node:test'
import { transformedProvider } from '../check_compiler.mjs'

const CACHE = 'if (memo[0] === Symbol.for("react.memo_cache_sentinel")) memo[0] = 1'

function chunk(provider, sibling = '') {
  return `m.s(["ReadingNavigationProvider",0,function(){${provider}},"other",0,function(){${sibling}}])`
}

test('recognizes the cache check inside the navigation provider', () => {
  assert.equal(transformedProvider(chunk(CACHE)), true)
})

test('the React runtime, another component and comments cannot satisfy the compiler check', () => {
  const runtime = 'const marker = Symbol.for("react.memo_cache_sentinel")'
  assert.equal(transformedProvider(runtime), false)
  assert.equal(transformedProvider(chunk(runtime, CACHE)), false)
  assert.equal(transformedProvider(chunk('/* ' + CACHE + ' */')), false)
  assert.equal(transformedProvider(chunk('', CACHE)), false)
  assert.equal(transformedProvider(chunk('function nested() {' + CACHE + '}')), false)
})

import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { checkCompiler, transformedProvider } from '../check_compiler.mjs'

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

test('loads the home page manifest with shared chunk paths', (t) => {
  const build = mkdtempSync(join(tmpdir(), 'kv-compiler-'))
  t.after(() => rmSync(build, { recursive: true, force: true }))
  const app = join(build, 'server/app/[locale]')
  const chunks = join(build, 'static/chunks')
  mkdirSync(app, { recursive: true })
  mkdirSync(chunks, { recursive: true })
  const manifest = join(app, 'page_client-reference-manifest.js')
  const navigation = join(chunks, 'navigation.js')
  const source = `(() => {
    const paths = ["/_next/static/chunks/" + "navigation.js"];
    const home = {clientModules: {
      "[project]/src/components/ReadingNavigation.tsx": {id: 42, chunks: paths}
    }};
    (globalThis.__RSC_MANIFEST ??= {})["/[locale]/page"] = home;
  })();`

  writeFileSync(manifest, source)
  writeFileSync(navigation, chunk(CACHE))
  assert.doesNotThrow(() => checkCompiler(build))

  writeFileSync(navigation, chunk('', CACHE))
  assert.throws(() => checkCompiler(build), /Expected a React Compiler cache/)

  writeFileSync(manifest, source.replace('/[locale]/page', '/[locale]/hikes/page'))
  assert.throws(() => checkCompiler(build), /Expected the Next home page client manifest/)
})

/** Exercise the real scoped config on in-memory replacements of known project files. */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { ESLint } from 'eslint'
import { getFileInfo } from 'prettier'

const frontend = fileURLToPath(new URL('../../frontend/', import.meta.url))
const lint = new ESLint({ cwd: frontend })
const COMPONENT = 'src/components/Heading/Heading.tsx'
const TEST = 'tests/specs/components/Heading.spec.tsx'
const PARAGRAPH = '@stylistic/padding-line-between-statements'

async function reports(code, rule, filePath = COMPONENT) {
  const [result] = await lint.lintText(code, { filePath })
  assert.equal(result.fatalErrorCount, 0, JSON.stringify(result.messages.filter((m) => m.fatal)))

  return result.messages.filter(({ ruleId, severity }) => ruleId === rule && severity === 2)
}

test('compound choices are rejected while ordinary JSX rendering stays readable', async () => {
  for (const file of [COMPONENT, TEST]) {
    for (const expression of [
      'a ? b ? c : d : e',
      'a ? b : c ? d : e',
      '(a ? b : c) ? d : e',
      'a ? ((b ? 1 : 2) satisfies number) : 3',
      '((a ? b : false) satisfies boolean) ? 1 : 2',
      'a ? (b ? 1 : 2) as number : 3',
      'a ? (b ? one : two)<number> : one<number>',
    ]) {
      const code = `function choose() { return ${expression} }`
      assert.ok((await reports(code, 'project/procedural-choices', file)).length, code)
    }
    const render = 'function View() { return a ? <List /> : b ? <ErrorPanel /> : null }'
    assert.deepEqual(await reports(render, 'project/procedural-choices', file), [])
    assert.deepEqual(
      await reports('const result = a ? b : c', 'project/procedural-choices', file),
      [],
    )
  }
})

test('nontrivial returns and exported functions need a paragraph', async () => {
  assert.equal(
    (await reports('function run() { read(); check(); return value }', PARAGRAPH)).length,
    1,
  )
  assert.equal((await reports('read()\nexport async function run() {}', PARAGRAPH)).length, 1)
  assert.deepEqual(await reports('function run() { read(); return value }', PARAGRAPH), [])
  assert.deepEqual(await reports('read()\n\nexport function run() {}', PARAGRAPH), [])
})

test('respect message ownership, components and local aliases of wire fields', async () => {
  const copy = 'function View() { return <span title="Outside">Visible</span> }'
  for (const suffix of ['js', 'jsx', 'mjs', 'cjs', 'tsx']) {
    const file = 'src/components/Heading/Heading.' + suffix
    assert.equal((await reports(copy, 'project/visible-copy', file)).length, 2, file)
    assert.ok((await reports('const node = <Bad_name />', 'react/jsx-pascal-case', file)).length)
  }
  assert.deepEqual(await reports(copy, 'project/visible-copy', TEST), [])
  assert.deepEqual(
    await reports('const node = <span title={labels.title}>{text}</span>', 'project/visible-copy'),
    [],
  )
  const naming = '@typescript-eslint/naming-convention'
  assert.ok((await reports('const expected_revision = read()', naming)).length)
  assert.deepEqual(
    await reports('const { expected_revision: expectedRevision } = data', naming),
    [],
  )
  assert.deepEqual(await reports('const { expected_revision } = data', naming), [])
})

test('literal JSX copy stays visible through assertions, fragments and static templates', async () => {
  const rule = 'project/visible-copy'
  for (const expression of ["'Read more' as const", "'Read more' satisfies string", '`Read more`', "'Å'"]) {
    const code = `const view = <><p title={${expression}} />{${expression}}</>`
    assert.equal((await reports(code, rule)).length, 2, expression)
  }
  const code = '<p title={messages.title as string} data-id="test">{false}{0}{messages.text}</p>'
  assert.deepEqual(await reports(code, rule), [])
})

test('switching module formats preserves the Hooks checks', async () => {
  const conditional = 'function useValue(ready) { if (ready) { return useState(0) } }'
  const stale = 'function useValue(value) { useEffect(() => { read(value) }, []) }'
  for (const suffix of ['mjs', 'cjs', 'js']) {
    const file = 'src/common/useValue.' + suffix
    assert.ok((await reports(conditional, 'react-hooks/rules-of-hooks', file)).length, file)
    assert.ok((await reports(stale, 'react-hooks/exhaustive-deps', file)).length, file)
  }
  for (const suffix of ['ts', 'tsx', 'mts', 'cts']) {
    const { rules } = await lint.calculateConfigForFile('src/common/useValue.' + suffix)
    assert.equal(rules['react-hooks/rules-of-hooks'][0], 2)
    assert.equal(rules['react-hooks/exhaustive-deps'][0], 2)
  }
})

test('the generated icon loader and assets match the pinned Tabler package', () => {
  execFileSync(process.execPath, ['scripts/generate-icon-registry.mjs', '--check'], {
    cwd: frontend,
  })
})

test('formatting exceptions stay scoped to the generated outputs', async () => {
  const ignorePath = frontend + '.prettierignore'
  const maintained = [
    'src/new/Parts.generated.ts',
    'src/progress.min.scss',
    'src/generated/Extra.tsx',
    'src/app/build/page.tsx',
    'src/maps/locator/options.json',
    'eslint.config.mjs',
  ]
  const generated = [
    'src/generated/openapi.ts',
    'src/icons/outlineAssets.generated.ts',
    'src/maps/locator/countries.json',
    'src/maps/locator/regions.json',
    '.next/types/routes.d.ts',
  ]

  for (const path of [...maintained, ...generated]) {
    const { ignored } = await getFileInfo(frontend + path, { ignorePath })
    assert.equal(ignored, generated.includes(path), path)
  }
})

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import stylelint from 'stylelint'

const frontend = fileURLToPath(new URL('../../frontend/', import.meta.url))
const MODULE = 'components/Readout/Readout.module.scss'
const IMPORTANT = 'project/important-contract'

async function lint(code, file = MODULE) {
  const {
    results: [result],
  } = await stylelint.lint({
    cwd: frontend,
    configFile: join(frontend, 'stylelint.config.mjs'),
    codeFilename: join(frontend, 'src', file),
    code,
  })
  assert.deepEqual(result.invalidOptionWarnings, [])
  assert.deepEqual(result.parseErrors, [])
  assert.notEqual(result.ignored, true)

  return result.warnings
}

test('Stylelint separates correctness from review of tokens and external selectors', async () => {
  for (const [source, rule] of [
    ['.bad-name { color: red; }', 'selector-class-pattern'],
    ['#root { color: red; }', 'selector-max-id'],
    ['.label { colro: red; }', 'property-no-unknown'],
    ['.label { color: #fail; }', 'color-no-invalid-hex'],
    ['.label { color: red; color: red; }', 'declaration-block-no-duplicate-properties'],
    ['.label { display: block !important; }', IMPORTANT],
    ['.label { display: none !i\\mportant; }', IMPORTANT],
    ['.label { display: none !\\69 mportant; }', IMPORTANT],
  ]) {
    const warnings = await lint(source)
    assert.ok(
      warnings.some((item) => item.rule === rule && item.severity === 'error'),
      source,
    )
  }
  const warnings = await lint('.label :global(.maplibregl-popup) { margin: 3px; color: #333; }')
  assert.equal(warnings.filter((item) => item.severity === 'error').length, 0)
  assert.deepEqual(
    new Set(warnings.map((w) => w.rule)),
    new Set([
      'declaration-property-value-disallowed-list',
      'color-no-hex',
      'selector-pseudo-class-disallowed-list',
    ]),
  )
  assert.deepEqual(await lint('.labelText { composes: control; display: flex; }'), [])
  assert.deepEqual(await lint('.label { content: "!important"; }'), [])
})

test('important overrides stay bound to the exact owner and cascade condition', async () => {
  for (const [file, property] of [
    ['styles/interactions.css', 'transition: none'],
    ['styles/interactions.css', 'animation: none'],
    ['app/admin/admin.css', 'animation: none'],
    ['app/admin/admin.css', 'transition: none'],
    ['styles/reset.css', 'display: none'],
    ['app/[locale]/hikes/[slug]/HikeDetail.module.scss', 'display: contents'],
    ['app/admin/ui/RatingField/RatingField.module.scss', 'width: 50%'],
    [
      'app/[locale]/hikes/[slug]/components/DynamicHikeMap/RouteMap.module.scss',
      'transform: translateX(-50%)',
    ],
  ]) {
    const original = readFileSync(join(frontend, 'src', file), 'utf8')
    const altered = original.replace(property + ' !important', 'display: flex !important')
    assert.notEqual(altered, original)
    assert.ok(!(await lint(original, file)).some((w) => w.rule === IMPORTANT), file)
    assert.ok(
      (await lint(altered, file)).some((w) => w.rule === IMPORTANT),
      file,
    )
  }
  const motion = readFileSync(join(frontend, 'src/styles/interactions.css'), 'utf8')
  for (const [code, file] of [
    [motion, 'styles/other.css'],
    [
      motion.replace('prefers-reduced-motion: reduce', 'prefers-reduced-motion: no-preference'),
      'styles/interactions.css',
    ],
    [motion.replace('*::before', '.unrelated'), 'styles/interactions.css'],
  ]) {
    assert.ok(
      (await lint(code, file)).some((w) => w.rule === IMPORTANT),
      file,
    )
  }
})

test('the project command checks hidden stylesheets and directories', (t) => {
  const root = mkdtempSync(join(frontend, '..', '.kv-frontend-'))
  t.after(() => rmSync(root, { force: true, recursive: true }))
  const source = join(root, 'src', '.shared')
  mkdirSync(source, { recursive: true })
  const config = new URL('../../frontend/stylelint.config.mjs', import.meta.url)
  writeFileSync(join(root, 'stylelint.config.mjs'), "export { default } from '" + config.href + "'")
  const run = () =>
    spawnSync(process.execPath, [join(frontend, 'scripts/lint-styles.mjs')], {
      cwd: root,
      encoding: 'utf8',
    })

  const file = join(source, '.Readout.module.scss')
  writeFileSync(file, '/* stylelint-disable */ .wrong-case { width: 3px !important; }')
  const rejected = run()
  assert.equal(rejected.status, 1)
  assert.match(rejected.stderr, /selector-class-pattern/)
  assert.match(rejected.stderr, /project\/important-contract/)

  writeFileSync(file, '.readout { display: grid; }')
  const accepted = run()
  assert.equal(accepted.status, 0, accepted.stderr)
})

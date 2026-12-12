import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { frontendBoundaries } from '../check_frontend_boundaries.mjs'

function check(t, files) {
  const root = mkdtempSync(path.join(tmpdir(), 'kv-boundaries-'))
  t.after(() => rmSync(root, { force: true, recursive: true }))
  for (const [file, text] of Object.entries(files)) {
    const target = path.join(root, file)
    mkdirSync(path.dirname(target), { recursive: true })
    writeFileSync(target, text)
  }
  return frontendBoundaries(root)
}

test('the application respects client, server and style boundaries', () => {
  assert.deepEqual(frontendBoundaries(), [])
})

test('both builds use native Sass without the retired plugins', () => {
  for (const path of ['../../', '../../frontend/']) {
    const root = new URL(path, import.meta.url)
    const read = (file) => readFileSync(new URL(file, root), 'utf8')
    assert.doesNotMatch(read('package.json'), /tailwindcss|"postcss"/i)
    // Next still brings its own transitive PostCSS dependency.
    assert.doesNotMatch(read('package-lock.json'), /tailwindcss/i)
    for (const name of readdirSync(root)) {
      assert.doesNotMatch(name, /^(?:(?:tailwind|postcss)\.config\.|\.postcssrc)/)
    }
  }
})

test('unused modules, CSS directives and plugin imports still fail outside the route graph', (t) => {
  assert.deepEqual(
    check(t, {
      'unused.module.css': '.unused {}',
      'styles.scss': "@import 'tailwindcss/preflight';",
      'globals.css': '.article { @apply flex; }',
      'app/admin/page.ts': "import '@tailwindcss/postcss'",
    }),
    [
      'Retired style import: app/admin/page.ts -> @tailwindcss/postcss',
      'Retired style import: styles.scss -> tailwindcss/preflight',
      'Retired utility directive or variable: globals.css',
      'Use a colocated SCSS Module: unused.module.css',
    ],
  )
})

test('literal classes must be shared behavior or root hooks, including inside templates', (t) => {
  assert.deepEqual(
    check(t, {
      'page.tsx': [
        '<main className="flex content-enter">',
        '  <h1 className={title === "hidden" ? "visually-hidden" : styles.title} />',
        '  <div className={`${styles.body} ${compact ? "md:p-4" : ""}`} />',
        '  <aside className={[styles.panel, side && "px-2"].filter(Boolean).join(" ")} />',
        '</main>',
      ].join('\n'),
      'map.ts': "el.className = 'hidden'; el.classList.add('focus-inset', 'text-lg')",
      'app/admin/layout.tsx': '<body className="admin-theme content-enter" />',
    }),
    [
      'Unscoped class: app/admin/layout.tsx -> content-enter',
      'Unscoped class: map.ts -> hidden',
      'Unscoped class: map.ts -> text-lg',
      'Unscoped class: page.tsx -> flex',
      'Unscoped class: page.tsx -> md:p-4',
      'Unscoped class: page.tsx -> px-2',
    ],
  )
})

test('local class constants, helper returns and DOM attribute writes are checked', (t) => {
  assert.deepEqual(
    check(t, {
      'page.tsx': [
        "const layout = 'flex px-4' as const",
        "const fallback = () => 'p-4'",
        'function classes(wide) {',
        "  if (wide) return 'md:flex'",
        '  return fallback()',
        '}',
        '<main className={layout}><div className={classes(true)} /></main>',
      ].join('\n'),
      'map.ts': "el.setAttribute('class', 'absolute left-0')",
    }),
    [
      'Unscoped class: map.ts -> absolute',
      'Unscoped class: map.ts -> left-0',
      'Unscoped class: page.tsx -> flex',
      'Unscoped class: page.tsx -> md:flex',
      'Unscoped class: page.tsx -> p-4',
      'Unscoped class: page.tsx -> px-4',
    ],
  )
})

test('class checks respect shadowing, ignore nested helpers and terminate on cycles', (t) => {
  assert.deepEqual(
    check(t, {
      'page.tsx': [
        "const layout = 'unrelated'",
        'function panel() {',
        "  const label = () => 'unrelated'",
        '  const layout = styles.panel',
        '  return ready ? layout : panel()',
        '}',
        'el.setAttribute("class", panel())',
        'el.setAttribute("title", layout)',
      ].join('\n'),
    }),
    [],
  )
})

test('client re-exports, dynamic imports and private environment reads cannot cross the boundary', (t) => {
  const errors = check(t, {
    'client.ts': "'use client'; export * from './shared'",
    'shared.ts': "export const late = () => import('@/server')",
    'server.ts': "import 'server-only'; export const token = process.env['API_WRITE_TOKEN']",
  })
  assert.equal(errors.length, 2)
  assert.ok(errors.every((line) => line.includes('client.ts -> shared.ts -> server.ts')))
  assert.ok(errors.some((line) => line.endsWith('process.env.API_WRITE_TOKEN')))
})

test('type-only imports and server rendering a client boundary are supported', (t) => {
  assert.deepEqual(
    check(t, {
      'app/layout.tsx': "import { widget } from '../client'; export default widget",
      'client.ts':
        "'use client'; import 'client-only'; import { type Config } from './server'; " +
        "export type { Config as Data } from './server'; export const widget = process.env.NEXT_PUBLIC_API_URL",
      'server.ts': "import 'server-only'; export type Config = string",
    }),
    [],
  )
})

test('server entries cannot reach a client-only dependency through an unmarked helper', (t) => {
  assert.deepEqual(
    check(t, {
      'app/page.tsx': "export * from '../reader'",
      'reader.ts': "import 'client-only'",
    }),
    ['Server entry imports client-only code: app/page.tsx -> reader.ts -> client-only'],
  )
})

test('admin and public styles stay separate across JS and Sass imports', (t) => {
  const errors = check(t, {
    'app/admin/page.tsx': "import './admin.scss'",
    'app/admin/admin.scss': "@use '../../styles/colors';",
    'styles/_colors.scss': '',
    'app/page.tsx': "import '@/ui'",
    'ui.ts': "import './app/admin/admin.scss'",
  })
  assert.ok(
    errors.some((line) =>
      line.includes('Admin imports public styling: app/admin/admin.scss -> styles/_colors.scss'),
    ),
  )
  assert.ok(
    errors.some((line) =>
      line.includes(
        'Public code imports admin styling: app/page.tsx -> ui.ts -> app/admin/admin.scss',
      ),
    ),
  )
})

test('shared developer accents and neutral Flag geometry have narrow exceptions', (t) => {
  const files = {
    'app/admin/layout.ts': "import '@/styles/developerTokens.css'; import '@/components/Flag/Flag'",
    'styles/developerTokens.css': '',
    'components/Flag/Flag.tsx': "import './Flag.module.scss'",
    'components/Flag/Flag.module.scss': '',
  }
  assert.deepEqual(check(t, files), [])
  assert.equal(
    check(t, { ...files, 'app/admin/other.ts': "import '@/components/Flag/Flag.module.scss'" })
      .length,
    1,
  )
  assert.equal(
    check(t, {
      ...files,
      'components/Flag/Flag.module.scss': "@import '../../styles/colors.css'",
      'styles/colors.css': '',
    }).length,
    1,
  )
})

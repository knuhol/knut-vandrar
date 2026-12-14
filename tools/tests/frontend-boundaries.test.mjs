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

test('static dependencies cannot leave the checked application tree', (t) => {
  for (const [file, code] of [
    ['app/admin/page.tsx', "import '../../../public/theme.css'"],
    ['app/admin/page.tsx', "import '@/../scripts/other'"],
    ['styles/surface.scss', "@use '../../public/theme'"],
    ['styles/surface.scss', "@import '../../public/reset.css'"],
    ['app/admin/test.scss', "@use '../../public/theme'"],
  ]) {
    const errors = check(t, { [file]: code })
    assert.match(errors.join('\n'), /outside frontend\/src/, code)
  }

  assert.deepEqual(check(t, {
    'app/admin/page.tsx': "import '../../admin/theme.css'",
    'app/admin/test.scss': "@use '../../admin/theme'",
    'admin/theme.css': '.notice {}',
  }), [])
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

test('Sass uses the same load paths as the application and prefers local partials', (t) => {
  for (const directive of ['use', 'forward', 'import']) {
    const files = {
      'app/admin/panel.scss': `@${directive} 'public-typography';`,
      'styles/_public-typography.scss': '',
    }
    assert.ok(check(t, files).some((item) => item.includes('Admin imports public styling')))
    assert.deepEqual(check(t, { ...files, 'app/admin/_public-typography.scss': '' }), [])
  }
})

test('a module needs a real import from its component or page with matching spelling', (t) => {
  const sheet = { 'components/Card/Card.module.scss': '' }
  const owner = 'components/Card/Card.tsx'
  const code = "import styles from './Card.module.scss'"
  assert.deepEqual(check(t, { ...sheet, [owner]: code }), [])
  for (const files of [
    sheet,
    { ...sheet, [owner]: code.toLowerCase() },
    { ...sheet, 'components/Card/Other.tsx': code },
  ]) {
    assert.ok(check(t, files).some((item) => item.includes('Missing matching SCSS Module owner')))
  }
  assert.deepEqual(
    check(t, { 'app/[locale]/page.tsx': code, 'app/[locale]/Card.module.scss': '' }),
    [],
  )
})

test('indented Sass cannot bypass the SCSS parser', (t) => {
  const files = {
    'components/Test/Test.tsx': "import './Test.module.sass'",
    'components/Test/Test.module.sass': '.label\\n  display: block !important',
  }
  assert.ok(check(t, files).some((item) => item.includes('Use a colocated SCSS Module')))
})

test('each Sass import and CSS Modules composition respects the surface boundary', (t) => {
  const panel = 'app/admin/Panel.module.scss'
  const targets = {
    'app/admin/Panel.tsx': "import './Panel.module.scss'",
    'app/admin/_local.scss': '',
    'styles/_colors.scss': '',
    'components/Card/Card.tsx': "import './Card.module.scss'",
    'components/Card/Card.module.scss': '.accent { color: red }',
  }
  for (const code of [
    "@import 'local',\n /* theme */ '../../styles/colors';",
    "@import url('local'), url('../../styles/colors');",
    ".label { composes: accent from '../../components/Card/Card.module.scss'; }",
    "@value accent from '../../components/Card/Card.module.scss';",
    ":import('../../components/Card/Card.module.scss') { label: accent; }",
  ]) {
    const failures = check(t, { ...targets, [panel]: code })
    assert.ok(
      failures.some((line) => line.includes('Admin imports public styling')),
      code,
    )
  }
  assert.deepEqual(
    check(t, { ...targets, [panel]: "@use 'local'; .label { composes: base; }" }),
    [],
  )
})

test('Sass line comments can explain imports but cannot hide or create them', (t) => {
  const checkPanel = (code) =>
    check(t, {
      'app/admin/panel.scss': code,
      'app/admin/_local.scss': '',
      'styles/_colors.scss': '',
    })
  for (const code of [
    "@import 'local',\n // theme\n '../../styles/colors';",
    "@use // theme\n '../../styles/colors';",
    "@import url(https://example.invalid/a), '../../styles/colors';",
    "@import 'https://example.invalid/a', '../../styles/colors';",
  ]) {
    assert.ok(
      checkPanel(code).some((line) => line.includes('Admin imports public styling')),
      code,
    )
  }
  for (const code of [
    "// @use '../../styles/colors';\n@use 'local';",
    "/* @import '../../styles/colors'; */ @use 'local';",
    ".local { content: '//'; } // @import '../../styles/colors';",
  ]) {
    assert.deepEqual(checkPanel(code), [], code)
  }
})

test('static Sass dependencies match quoted directives and load-css mixin arguments', (t) => {
  const panel = 'app/admin/panel.scss'
  const targets = { 'styles/_typography.scss': '' }
  for (const code of [
    "@use'typography';",
    "@forward'../../styles/typography';",
    "@import'typography';",
    "@use 'sass:meta'; @include meta.load-css('typography');",
    "@use 'sass:meta' as *; .panel { @include load-css('../../styles/typography'); }",
    "@use 'sass:meta' as m; @include m.load_css($url: 'typography');",
    "@use 'sass:meta' as m; @include m.load-css($with: (), $url: 'typography');",
    "@use 'sass:meta'; @include meta.load-css(typography);",
    "@use 'sass:meta'; @include meta.load-css($url: typography);",
    "@use 'sass:meta'; @include meta.load-css(('typography'));",
    "@use 'typo%67raphy' as text;",
    "@use 'typo\\67 raphy' as text;",
    "@use 'typo\\graphy' as text;",
    "@use 'typography?query' as text;",
    "@use 'typography#fragment' as text;",
  ]) {
    const failures = check(t, { ...targets, [panel]: code })
    assert.deepEqual(
      failures,
      ['Admin imports public styling: ' + panel + ' -> styles/_typography.scss'],
      code,
    )
    assert.deepEqual(
      check(t, {
        ...targets,
        [panel]: code.replace('../../styles/', ''),
        'app/admin/_typography.scss': '',
      }),
      [],
      code,
    )
  }
  for (const text of [
    "@use 'typography';",
    "@include meta.load-css('typography')",
    "composes: label from 'typography'",
  ]) {
    assert.deepEqual(check(t, { ...targets, [panel]: `.panel { content: "${text}"; }` }), [])
  }
})

test('only legacy imports search import-only partials before regular Sass files', (t) => {
  const panel = 'app/admin/panel.scss'
  assert.deepEqual(
    check(t, { [panel]: "@use '../../styles/' as theme;", 'styles/_index.scss': '' }),
    ['Admin imports public styling: app/admin/panel.scss -> styles/_index.scss'],
  )
  for (const target of ['styles/_colors.import.scss', 'styles/colors/_index.import.scss']) {
    const files = { [target]: '' }
    assert.deepEqual(check(t, { ...files, [panel]: "@use 'colors';" }), [])
    assert.deepEqual(check(t, { ...files, [panel]: "@import 'colors';" }), [
      `Admin imports public styling: ${panel} -> ${target}`,
    ])
  }
  const sources = {
    'styles/_colors.import.scss': '',
    'styles/_colors.scss': '',
    'styles/colors.css': '',
  }
  assert.deepEqual(check(t, { ...sources, [panel]: "@import 'colors.scss';" }), [
    `Admin imports public styling: ${panel} -> styles/_colors.import.scss`,
  ])
  assert.deepEqual(check(t, { ...sources, [panel]: "@use 'colors';" }), [
    `Admin imports public styling: ${panel} -> styles/_colors.scss`,
  ])
})

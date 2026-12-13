import path from 'node:path'
import { fileURLToPath } from 'node:url'
import stylelint from 'stylelint'

import { decodeCssEscapes } from './scripts/css-escapes.mjs'

const SOURCE = fileURLToPath(new URL('./src/', import.meta.url))
const RULE_NAME = 'project/important-contract'

// Declarations must match the owning file, full selector and enclosing conditions.
// The reset and streamed content use the same cascade layer. Popups and half-stars
// override vendor inline styles. Reduced motion must win over component animation.
const contracts = [
  [
    'styles/reset.css',
    ['@layer base', "[hidden]:where(:not([hidden='until-found']))"],
    { display: 'none' },
  ],
  [
    'app/[locale]/hikes/[slug]/HikeDetail.module.scss',
    [
      '@media (scripting: none)',
      '@layer base',
      ':global(body) > [hidden]:has(> :is(.gallery, .adjacent, .pageEnd))',
    ],
    { display: 'contents' },
  ],
  [
    'app/[locale]/hikes/[slug]/components/DynamicHikeMap/RouteMap.module.scss',
    ['@include viewport.below(tablet)', '.mapCanvas [data-map-popup]'],
    { transform: 'translateX(-50%)' },
  ],
  [
    'app/admin/ui/RatingField/RatingField.module.scss',
    ['.rating.rating', '& :global(.MuiRating-decimal) > label:first-of-type'],
    { width: '50%' },
  ],
  [
    'styles/interactions.css',
    ['@media (prefers-reduced-motion: reduce)', '*, *::before, *::after'],
    { animation: 'none', transition: 'none' },
  ],
  [
    'app/admin/admin.css',
    [
      '@media (prefers-reduced-motion: reduce)',
      'body.admin-theme *, body.admin-theme *::before, body.admin-theme *::after',
    ],
    { animation: 'none', transition: 'none' },
  ],
]

function context(declaration) {
  const ancestry = []
  for (let node = declaration.parent; node && node.type !== 'root'; node = node.parent) {
    const selector = node.type === 'atrule' ? `@${node.name} ${node.params}` : node.selector
    ancestry.unshift(selector.replace(/\s+/g, ' '))
  }

  return ancestry
}

function matchesContract(file, declaration) {
  const ancestry = context(declaration)

  return contracts.some(
    ([owner, selectors, properties]) =>
      owner === file &&
      properties[declaration.prop] === declaration.value &&
      selectors.length === ancestry.length &&
      selectors.every((selector, index) => selector === ancestry[index]),
  )
}

const importantContract = stylelint.createPlugin(RULE_NAME, () => (root, result) => {
  const file = path.relative(SOURCE, root.source.input.file).split(path.sep).join('/')
  root.walkDecls((declaration) => {
    const important =
      declaration.important || /!\s*important\s*$/i.test(decodeCssEscapes(declaration.value))
    if (!important || matchesContract(file, declaration)) {
      return
    }

    stylelint.utils.report({
      ruleName: RULE_NAME,
      message: 'Remove !important or review the precise cascade requirement.',
      node: declaration,
      result,
    })
  })
})

const warn = { severity: 'warning' }
const LITERAL_SIZE = '/^-?(?:\\d+|\\d*\\.\\d+)(?:px|em|rem)\\b/'
const modulePattern = (external) => `^(?:[a-z][a-zA-Z0-9]*|${external})$`

export default {
  plugins: [importantContract],
  reportDescriptionlessDisables: true,
  reportNeedlessDisables: true,
  reportInvalidScopeDisables: true,
  rules: {
    'color-no-invalid-hex': true,
    'declaration-block-no-duplicate-properties': true,
    [RULE_NAME]: true,
  },
  overrides: [
    {
      files: ['src/**/*.scss'],
      extends: ['stylelint-config-recommended-scss'],
      rules: {
        // Stylelint 18.2.0 crashes on an unknown pseudo after an attribute selector.
        'selector-pseudo-class-no-unknown': null,
        // Prettier owns SCSS operator spacing and line breaks.
        'scss/operator-no-newline-after': null,
        'scss/operator-no-newline-before': null,
        'scss/operator-no-unspaced': null,
        'max-nesting-depth': [3, warn],
        'selector-pseudo-class-disallowed-list': [['global'], warn],
      },
    },
    {
      files: ['src/**/*.module.scss'],
      rules: {
        'property-no-unknown': [true, { ignoreProperties: ['composes'] }],
        'selector-class-pattern': modulePattern('maplibregl-[a-z-]+|hike-map-credit-group'),
        'selector-max-id': 0,
        'selector-max-class': [3, warn],
        'color-no-hex': [true, warn],
        'declaration-property-value-disallowed-list': [
          {
            '/^(?:font-size|margin(?:-.+)?|padding(?:-.+)?|(?:row-|column-)?gap)$/': [LITERAL_SIZE],
          },
          warn,
        ],
      },
    },
    {
      files: ['src/app/admin/**/*.module.scss'],
      rules: {
        'selector-class-pattern': modulePattern('Mui[A-Za-z]*-[A-Za-z]+|tabler-icon'),
      },
    },
  ],
}

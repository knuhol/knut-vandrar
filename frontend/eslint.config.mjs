import { fixupConfigRules, fixupPluginRules } from '@eslint/compat'
import eslint from '@eslint/js'
import stylistic from '@stylistic/eslint-plugin'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import globals from 'globals'
import typescriptEslint from 'typescript-eslint'

import ConfusingGlobals from 'confusing-browser-globals'
import reactPluginLegacy from 'eslint-plugin-react'
import reactHooksPlugin from 'eslint-plugin-react-hooks'
import jsxA11yPluginLegacy from 'eslint-plugin-jsx-a11y'
import unicornPlugin from 'eslint-plugin-unicorn'
import promisePlugin from 'eslint-plugin-promise'
import importPlugin from 'eslint-plugin-import'
import nextPlugin from '@next/eslint-plugin-next'
import { proceduralChoices } from './scripts/expressions.mjs'

// Preserve rules from plugins that still use APIs removed in ESLint 10.
const reactPlugin = fixupPluginRules(reactPluginLegacy)
const jsxA11yPlugin = fixupPluginRules(jsxA11yPluginLegacy)

const configDirectory = dirname(fileURLToPath(import.meta.url))

const typeNames = [
  'error',
  {
    selector: 'typeLike',
    format: ['PascalCase'],
  },
]
const restrictedSyntax = [
  'error',
  {
    selector: 'ImportExpression[source.value=/^lucide-react(?:$|\\x2f)/]',
    message: 'Use the approved Tabler icons and shared semantic definitions.',
  },
  {
    selector: 'ForStatement[init=null][test=null][update=null]',
    message:
      'Avoid unbounded for (;;) loops. Prefer forEach for arrays or a loop with an explicit stopping condition.',
  },
  {
    selector: 'JSXAttribute[name.name=/role/][value.value=/presentation/]',
    message:
      'Avoid using role="presentation". It\'s bad for accessibility. If you\'re using this to be able to add a click handler, then please try to use a semantic element that that is made for clicks instead, like a button or a button role.',
  },
  {
    selector: 'ExportNamedDeclaration > ExportSpecifier',
    message: 'Prefer inline exports instead.',
  },
]
const visibleCopy = [
  'JSXText[value=/[a-zA-Z]/]',
  ':matches(JSXElement, JSXFragment) > JSXExpressionContainer > Literal[value=/[a-zA-Z]/]',
  'JSXAttribute[name.name=/^(aria-label|aria-description|aria-valuetext|alt|placeholder|title|helperText)$/] > Literal[value=/[a-zA-Z]/]',
  'JSXAttribute[name.name=/^(aria-label|aria-description|aria-valuetext|alt|placeholder|title|helperText)$/] > JSXExpressionContainer > Literal[value=/[a-zA-Z]/]',
].map((selector) => ({
  selector,
  message: 'Resolve user-facing text through the appropriate messages.',
}))

export default typescriptEslint.config(
  {
    ignores: ['**/node_modules/**', '**/.next/**', '**/eslint.config.*', 'next-env.d.ts'],
  },
  { linterOptions: { noInlineConfig: true, reportUnusedDisableDirectives: 'error' } },
  {
    files: ['tests/browser/adminTheme.mjs'],
    languageOptions: {
      globals: { window: 'readonly', document: 'readonly', getComputedStyle: 'readonly' },
    },
  },
  {
    files: ['tests/browser/adminRadioTransition.mjs'],
    languageOptions: {
      globals: {
        window: 'readonly',
        requestAnimationFrame: 'readonly',
        cancelAnimationFrame: 'readonly',
      },
    },
  },
  eslint.configs.recommended,
  ...fixupConfigRules(importPlugin.flatConfigs.recommended),
  typescriptEslint.configs.recommendedTypeChecked,
  {
    files: ['**/*.{js,ts,tsx,mjs}'],
    plugins: {
      '@next/next': nextPlugin,
    },
    rules: {
      ...nextPlugin.configs.recommended.rules,
      ...nextPlugin.configs['core-web-vitals'].rules,
      '@next/next/no-img-element': 'error',

      '@next/next/no-duplicate-head': 'off',
    },
  },
  {
    files: ['src/app/**/*'],
    rules: {
      'unicorn/filename-case': ['off'],
    },
  },
  {
    languageOptions: {
      parserOptions: {
        tsconfigRootDir: configDirectory,
        projectService: true,
        ecmaFeatures: {
          jsx: true,
        },
      },
      globals: {
        ...globals.node,
      },
    },
    settings: {
      'import/resolver': {
        typescript: {
          alwaysTryTypes: true,
        },
      },
      'import/external-module-folders': ['node_modules', 'node_modules/@types'],
      'import/parsers': {
        '@typescript-eslint/parser': ['.ts', '.tsx'],
      },
      react: {
        version: 'detect',
      },
    },
  },
  {
    files: ['**/*.{js,jsx,cjs,mjs,json}'],
    extends: [typescriptEslint.configs.disableTypeChecked],
    rules: {
      'no-redeclare': ['error'],
      'no-import-assign': ['error'],
    },
  },
  {
    files: ['tests/**/*.mjs'],
    languageOptions: { globals: globals.jest },
  },
  {
    files: ['**/*.json'],
    rules: {
      '@typescript-eslint/no-unused-expressions': ['off'],
    },
  },
  {
    files: ['**/*.{js,jsx,cjs,mjs,ts,tsx,d.ts}'],
    rules: {
      curly: ['error', 'all'],
      'for-direction': ['error'],
      'getter-return': ['error'],
      'no-async-promise-executor': ['error'],
      'no-compare-neg-zero': ['error'],
      'no-cond-assign': ['error'],
      'no-constant-condition': ['error'],
      'no-control-regex': ['error'],
      'no-debugger': ['error'],
      'no-dupe-args': ['error'],
      'no-dupe-else-if': ['error'],
      'no-dupe-keys': ['error'],
      'no-duplicate-case': ['error'],
      'no-empty': ['error'],
      'no-empty-character-class': ['error'],
      'no-ex-assign': ['error'],
      'no-extra-boolean-cast': ['error'],
      'no-extra-semi': ['error'],
      'no-func-assign': ['error'],
      'no-import-assign': ['off'],
      'no-inner-declarations': ['error'],
      'no-invalid-regexp': ['error'],
      'no-irregular-whitespace': ['error'],
      'no-misleading-character-class': ['error'],
      'no-obj-calls': ['error'],
      'no-prototype-builtins': ['error'],
      'no-regex-spaces': ['error'],
      'no-setter-return': ['error'],
      'no-sparse-arrays': ['error'],
      'no-unexpected-multiline': ['error'],
      'no-unreachable': ['error'],
      'no-unsafe-finally': ['error'],
      'no-unsafe-negation': ['error'],
      'use-isnan': ['error'],
      'valid-typeof': ['error'],
      'no-console': ['error'],
      'no-case-declarations': ['error'],
      'no-empty-pattern': ['error'],
      'no-fallthrough': ['error'],
      'no-global-assign': ['error'],
      'no-octal': ['error'],
      'no-redeclare': ['off'],
      'no-self-assign': ['error'],
      'no-unused-labels': ['error'],
      'no-useless-catch': ['error'],
      'no-useless-escape': ['error'],
      'no-with': ['error'],
      'no-implicit-coercion': ['error'],
      'no-var': ['error'],
      'no-delete-var': ['error'],
      'no-shadow-restricted-names': ['error'],
      'no-undef': ['error'],
      'no-unused-vars': ['error'],
      'no-mixed-spaces-and-tabs': ['error'],
      'constructor-super': ['error'],
      'no-empty-function': ['error'],
      'no-class-assign': ['error'],
      'no-const-assign': ['error'],
      'no-dupe-class-members': ['error'],
      'no-new-symbol': ['error'],
      'no-this-before-super': ['error'],
      'require-yield': ['error'],
      'object-shorthand': ['error'],
      'prefer-const': ['error'],
      'no-restricted-exports': [
        'error',
        {
          restrictDefaultExports: {
            direct: true,
            named: true,
            defaultFrom: true,
            namedFrom: true,
            namespaceFrom: true,
          },
        },
      ],
      'no-restricted-globals': ['error'].concat(ConfusingGlobals),
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['lucide-react', 'lucide-react/**'],
              message: 'Use the approved Tabler icons and shared semantic definitions.',
            },
            {
              group: ['next/router'],
              message: "Please use 'next/navigation' instead.",
            },
          ],
        },
      ],
      'no-restricted-syntax': restrictedSyntax,
    },
  },
  {
    files: [
      'src/**/{page.tsx,page.ts,layout.tsx,error.tsx,global-error.tsx,not-found.tsx,global-not-found.tsx,default.tsx,loading.tsx}',
      '**/*.config.*',
      '**/*.stories.*',
    ],
    rules: {
      'no-restricted-exports': ['off'],
    },
  },
  {
    files: ['**/*.{ts,tsx}'],
    rules: {
      'no-array-constructor': ['off'],
      'no-empty-function': ['off'],
      'no-extra-semi': ['off'],
      'no-implied-eval': ['off'],
      'no-loss-of-precision': ['off'],
      'no-unused-vars': ['off'],
      'require-await': ['off'],
      'no-undef': ['off'],
      'no-prototype-builtins': ['error'],
      '@typescript-eslint/adjacent-overload-signatures': ['error'],
      '@typescript-eslint/await-thenable': ['error'],
      '@typescript-eslint/ban-ts-comment': ['error'],
      '@typescript-eslint/naming-convention': typeNames,
      '@typescript-eslint/no-restricted-types': ['error'],
      '@typescript-eslint/no-empty-object-type': ['error'],
      '@typescript-eslint/no-unsafe-function-type': ['error'],
      '@typescript-eslint/no-wrapper-object-types': ['error'],
      '@typescript-eslint/no-empty-interface': ['error'],
      '@typescript-eslint/no-explicit-any': ['error'],
      '@typescript-eslint/no-extra-non-null-assertion': ['error'],
      '@typescript-eslint/no-floating-promises': ['error'],
      '@typescript-eslint/no-for-in-array': ['error'],
      '@typescript-eslint/no-inferrable-types': ['error'],
      '@typescript-eslint/no-misused-new': ['error'],
      '@typescript-eslint/no-misused-promises': ['error'],
      '@typescript-eslint/no-namespace': ['error'],
      '@typescript-eslint/no-non-null-asserted-optional-chain': ['error'],
      '@typescript-eslint/no-non-null-assertion': ['error'],
      '@typescript-eslint/no-this-alias': ['error'],
      '@typescript-eslint/no-unnecessary-type-assertion': ['error'],
      '@typescript-eslint/no-unnecessary-type-constraint': ['error'],
      '@typescript-eslint/no-unsafe-argument': ['error'],
      '@typescript-eslint/no-unsafe-assignment': ['error'],
      '@typescript-eslint/no-unsafe-call': ['error'],
      '@typescript-eslint/no-unsafe-member-access': ['error'],
      '@typescript-eslint/no-unsafe-return': ['error'],
      '@typescript-eslint/no-var-requires': ['error'],
      '@typescript-eslint/prefer-as-const': ['error'],
      '@typescript-eslint/prefer-namespace-keyword': ['error'],
      '@typescript-eslint/triple-slash-reference': ['error'],
      '@typescript-eslint/unbound-method': ['error'],
      '@typescript-eslint/no-unnecessary-template-expression': ['error'],
      '@typescript-eslint/switch-exhaustiveness-check': [
        'error',
        {
          allowDefaultCaseForExhaustiveSwitch: false,
          requireDefaultForNonUnion: true,
        },
      ],
      '@typescript-eslint/no-array-constructor': ['error'],
      '@typescript-eslint/restrict-template-expressions': [
        'error',
        {
          allowAny: false,
          allowBoolean: false,
          allowNullish: false,
          allowNumber: false,
          allowRegExp: false,
          allowNever: false,
        },
      ],
      '@typescript-eslint/no-empty-function': ['error'],
      '@typescript-eslint/no-unnecessary-boolean-literal-compare': ['error'],
      '@typescript-eslint/no-unnecessary-type-arguments': ['error'],
      '@typescript-eslint/no-implied-eval': ['error'],
      '@typescript-eslint/no-meaningless-void-operator': ['error'],
      '@typescript-eslint/no-loss-of-precision': ['error'],
      '@typescript-eslint/no-unused-vars': ['error', { varsIgnorePattern: '^_' }],
      '@typescript-eslint/restrict-plus-operands': [
        'error',
        {
          allowAny: false,
          allowBoolean: false,
          allowNullish: false,
          allowNumberAndString: false,
          allowRegExp: false,
          skipCompoundAssignments: false,
        },
      ],
      '@typescript-eslint/require-await': ['error'],
      '@typescript-eslint/no-confusing-void-expression': ['error'],
      '@typescript-eslint/no-unnecessary-condition': ['error'],
      '@typescript-eslint/prefer-reduce-type-parameter': ['error'],
      '@typescript-eslint/consistent-type-imports': ['error', { prefer: 'type-imports' }],
      '@typescript-eslint/no-duplicate-type-constituents': ['off'],
      '@typescript-eslint/no-deprecated': ['error'],
      '@typescript-eslint/no-misused-spread': ['error'],
    },
  },
  {
    files: ['**/*.{js,jsx,ts,tsx}'],
    ...reactPlugin.configs.flat.recommended,
    plugins: {
      react: reactPlugin,
      'react-hooks': reactHooksPlugin,
    },
    languageOptions: {
      parserOptions: {
        ecmaFeatures: {
          jsx: true,
        },
      },
    },
    rules: {
      ...reactHooksPlugin.configs.recommended.rules,
      'react/display-name': ['error'],
      'react/no-children-prop': ['error'],
      'react/no-danger-with-children': ['error'],
      'react/no-deprecated': ['error'],
      'react/no-direct-mutation-state': ['error'],
      'react/no-find-dom-node': ['error'],
      'react/no-is-mounted': ['error'],
      'react/no-render-return-value': ['error'],
      'react/no-string-refs': ['error'],
      'react/no-unescaped-entities': ['error'],
      'react/no-unknown-property': ['error', { ignore: ['vocab', 'typeof', 'property'] }],
      'react/react-in-jsx-scope': ['off'],
      'react/require-render-return': ['error'],
      'react/hook-use-state': ['error'],
      'react/jsx-key': ['error'],
      'react/jsx-no-comment-textnodes': ['error'],
      'react/jsx-no-duplicate-props': ['error'],
      'react/jsx-no-target-blank': ['error'],
      'react/jsx-no-undef': ['error'],
      'react/jsx-uses-react': ['error'],
      'react/jsx-uses-vars': ['error'],
      'react/jsx-curly-brace-presence': ['error'],
      'react/destructuring-assignment': ['error', 'always', { destructureInSignature: 'always' }],
      'react-hooks/rules-of-hooks': ['error'],
      'react-hooks/exhaustive-deps': ['error'],
      'react-hooks/error-boundaries': ['off'],
    },
  },
  {
    files: ['**/*.{jsx,tsx}'],
    plugins: {
      'jsx-a11y': {
        rules: {
          ...jsxA11yPlugin.rules,
          'jsx-a11y/alt-text': ['error'],
          'jsx-a11y/anchor-has-content': ['error'],
          'jsx-a11y/anchor-is-valid': ['error'],
          'jsx-a11y/aria-activedescendant-has-tabindex': ['error'],
          'jsx-a11y/aria-props': ['error'],
          'jsx-a11y/aria-proptypes': ['error'],
          'jsx-a11y/aria-role': ['error'],
          'jsx-a11y/aria-unsupported-elements': ['error'],
          'jsx-a11y/autocomplete-valid': ['error'],
          'jsx-a11y/click-events-have-key-events': ['error'],
          'jsx-a11y/heading-has-content': ['error'],
          'jsx-a11y/html-has-lang': ['error'],
          'jsx-a11y/iframe-has-title': ['error'],
          'jsx-a11y/img-redundant-alt': ['error'],
          'jsx-a11y/interactive-supports-focus': ['error'],
          'jsx-a11y/label-has-associated-control': ['error'],
          'jsx-a11y/lang': ['error'],
          'jsx-a11y/media-has-caption': ['error'],
          'jsx-a11y/mouse-events-have-key-events': ['error'],
          'jsx-a11y/no-access-key': ['error'],
          'jsx-a11y/no-autofocus': ['error'],
          'jsx-a11y/no-distracting-elements': ['error'],
          'jsx-a11y/no-interactive-element-to-noninteractive-role': ['error'],
          'jsx-a11y/no-noninteractive-element-interactions': ['error'],
          'jsx-a11y/no-noninteractive-element-to-interactive-role': ['error'],
          'jsx-a11y/no-noninteractive-tabindex': ['error'],
          'jsx-a11y/no-onchange': ['off'],
          'jsx-a11y/no-redundant-roles': ['error'],
          'jsx-a11y/no-static-element-interactions': ['error'],
          'jsx-a11y/role-has-required-aria-props': ['error'],
          'jsx-a11y/role-supports-aria-props': ['error'],
          'jsx-a11y/scope': ['error'],
          'jsx-a11y/tabindex-no-positive': ['error'],
        },
      },
    },
    rules: jsxA11yPlugin.configs.recommended.rules,
  },
  {
    files: ['**/*.{ts,tsx,d.ts,js,jsx}'],
    plugins: {
      unicorn: unicornPlugin,
    },
    rules: {
      // better-regex was removed upstream and was already inactive in Unicorn 65.
      'unicorn/catch-error-name': ['error'],
      'unicorn/consistent-destructuring': ['error'],
      'unicorn/consistent-function-scoping': ['error', { checkArrowFunctions: false }],
      'unicorn/empty-brace-spaces': ['error'],
      'unicorn/error-message': ['error'],
      'unicorn/escape-case': ['error'],
      'unicorn/expiring-todo-comments': ['error'],
      'unicorn/explicit-length-check': ['error'],
      'unicorn/filename-case': ['error', { cases: { camelCase: true, pascalCase: true } }],
      'unicorn/import-style': ['error'],
      'unicorn/new-for-builtins': ['error'],
      'unicorn/no-abusive-eslint-disable': ['error'],
      'unicorn/no-array-callback-reference': ['error'],
      'unicorn/no-array-method-this-argument': ['error'],
      'unicorn/prefer-single-call': ['error'],
      'unicorn/no-console-spaces': ['error'],
      'unicorn/no-document-cookie': ['error'],
      'unicorn/no-for-loop': ['error'],
      'unicorn/prefer-literal-ascii': ['error'],
      'unicorn/prefer-unicode-code-point-escapes': ['error'],
      'unicorn/no-instanceof-builtins': ['error', { include: ['Array'] }],
      'unicorn/no-lonely-if': ['error'],
      'unicorn/no-nested-ternary': ['off'],
      'unicorn/no-new-array': ['error'],
      'unicorn/no-new-buffer': ['error'],
      'unicorn/no-null': ['off'],
      'unicorn/no-object-as-default-parameter': ['error'],
      'unicorn/no-process-exit': ['error'],
      'unicorn/no-static-only-class': ['error'],
      'unicorn/no-this-assignment': ['error'],
      'unicorn/no-unreadable-array-destructuring': ['error'],
      'unicorn/no-useless-undefined': ['off'],
      'unicorn/no-zero-fractions': ['error'],
      'unicorn/number-literal-case': ['error'],
      'unicorn/numeric-separators-style': ['error'],
      'unicorn/prefer-add-event-listener': ['error'],
      'unicorn/prefer-array-find': ['error'],
      'unicorn/prefer-array-flat': ['error'],
      'unicorn/prefer-array-flat-map': ['off'],
      'unicorn/prefer-array-index-of': ['error'],
      'unicorn/prefer-array-some': ['error'],
      'unicorn/prefer-date-now': ['error'],
      'unicorn/prefer-default-parameters': ['error'],
      'unicorn/prefer-dom-node-append': ['error'],
      'unicorn/dom-node-dataset': ['error'],
      'unicorn/prefer-dom-node-remove': ['error'],
      'unicorn/prefer-dom-node-text-content': ['error'],
      'unicorn/prefer-includes': ['error'],
      'unicorn/prefer-keyboard-event-key': ['error'],
      'unicorn/prefer-math-trunc': ['error'],
      'unicorn/prefer-modern-dom-apis': ['error'],
      'unicorn/prefer-module': ['off'],
      'unicorn/prefer-negative-index': ['error'],
      'unicorn/prefer-node-protocol': ['off'],
      'unicorn/prefer-number-properties': ['error'],
      'unicorn/prefer-optional-catch-binding': ['error'],
      'unicorn/prefer-prototype-methods': ['error'],
      'unicorn/prefer-query-selector': ['off'],
      'unicorn/prefer-reflect-apply': ['error'],
      'unicorn/prefer-regexp-test': ['error'],
      'unicorn/prefer-set-has': ['off'],
      'unicorn/prefer-spread': ['error'],
      'unicorn/prefer-string-slice': ['error'],
      'unicorn/prefer-string-starts-ends-with': ['error'],
      'unicorn/prefer-string-trim-start-end': ['error'],
      'unicorn/prefer-switch': ['error'],
      'unicorn/prefer-ternary': ['off'],
      'unicorn/prefer-type-error': ['error'],
      'unicorn/name-replacements': [
        'error',
        {
          replacements: { props: false, ref: false, params: false, args: false, utils: false },
          allowList: { Prop: true },
        },
      ],
      'unicorn/require-array-join-separator': ['error'],
      'unicorn/require-number-to-fixed-digits-argument': ['error'],
      'unicorn/require-post-message-target-origin': ['error'],
      'unicorn/throw-new-error': ['error'],
    },
  },
  {
    files: ['**/*.{ts,tsx,js,jsx}'],
    rules: {
      'import/no-unresolved': ['error'],
      'import/named': ['error'],
      'import/default': ['error'],
      'import/namespace': ['error'],
      'import/no-restricted-paths': [
        'error',
        {
          basePath: configDirectory,
          zones: [
            {
              target: ['./src/admin', './src/app/admin'],
              from: './src/styles',
              except: ['./developerTokens.css'],
              message: 'Keep public styling out of admin.',
            },
            {
              target: ['./src/admin', './src/app/admin'],
              from: './src/app/globals.css',
              message: 'Admin owns its stylesheet entry.',
            },
            {
              target: './src/config/public.ts',
              from: ['./src/config/server.ts', './src/admin/config.ts', './src/preview/config.ts'],
              message: 'Browser config may only depend on intentionally public values.',
            },
          ],
        },
      ],
      'import/no-absolute-path': ['error'],
      'import/no-dynamic-require': ['error'],
      'import/no-webpack-loader-syntax': ['error'],
      'import/no-self-import': ['error'],
      'import/no-cycle': ['error', { ignoreExternal: false, maxDepth: 3 }],
      'import/no-useless-path-segments': ['error'],
      'import/no-relative-packages': ['error'],
      'import/export': ['error'],
      'import/no-named-as-default': ['error'],
      'import/no-named-as-default-member': ['error'],
      'import/no-deprecated': ['error'],
      'import/no-extraneous-dependencies': ['error'],
      'import/no-mutable-exports': ['error'],
      'import/no-unused-modules': ['error'],
      'import/unambiguous': ['error'],
      'import/no-commonjs': ['error'],
      'import/no-amd': ['error'],
      'import/no-import-module-exports': ['error'],
      'import/first': ['error'],
      'import/exports-last': ['off'],
      'import/no-duplicates': ['error'],
      'import/no-namespace': ['off'],
      'import/extensions': ['error', { json: 'always' }],
      'import/order': ['error'],
      'import/newline-after-import': ['error'],
      'import/prefer-default-export': ['off'],
      'import/no-unassigned-import': [
        'error',
        { allow: ['**/*.css', '**/*.scss', 'server-only', '@testing-library/jest-dom'] },
      ],
      'import/no-named-default': ['error'],
      'import/no-anonymous-default-export': ['error'],
      'import/dynamic-import-chunkname': ['error'],
    },
  },
  {
    files: ['**/*.d.ts'],
    rules: {
      'import/unambiguous': ['off'],
      'import/no-unassigned-import': 'off',
    },
  },
  {
    files: ['**/*.{ts,tsx,js,jsx}'],
    plugins: {
      promise: promisePlugin,
    },
    rules: {
      'promise/always-return': ['error'],
      'promise/no-return-wrap': ['error'],
      'promise/param-names': ['error'],
      'promise/catch-or-return': ['error'],
      'promise/no-native': ['off'],
      'promise/no-nesting': ['error'],
      'promise/no-promise-in-callback': ['error'],
      'promise/no-callback-in-promise': ['error'],
      'promise/avoid-new': ['off'],
      'promise/no-new-statics': ['error'],
      'promise/no-return-in-finally': ['error'],
      'promise/valid-params': ['error'],
      'promise/prefer-await-to-then': ['off'],
      'promise/prefer-await-to-callbacks': ['off'],
    },
  },
  {
    files: ['src/i18n/request.ts', 'src/proxy.ts'],
    rules: { 'no-restricted-exports': 'off' },
  },
  {
    files: ['src/app/**/{not-found,global-not-found}.tsx'],
    rules: { 'unicorn/filename-case': 'off' },
  },

  {
    files: ['{src,tests}/**/*.{js,jsx,cjs,mjs,ts,tsx,mts,cts}'],
    plugins: {
      '@stylistic': stylistic,
      project: { rules: { 'procedural-choices': proceduralChoices } },
    },
    rules: {
      'project/procedural-choices': 'error',
      '@stylistic/padding-line-between-statements': [
        'error',
        {
          blankLine: 'always',
          prev: '*',
          next: {
            selector:
              ':matches(ExportNamedDeclaration, ExportDefaultDeclaration)[declaration.type="FunctionDeclaration"]',
          },
        },
        {
          blankLine: 'always',
          prev: '*',
          next: { selector: 'BlockStatement[body.length>=3] > ReturnStatement' },
        },
      ],
    },
  },
  {
    files: ['src/**/*.{js,jsx,tsx}'],
    rules: {
      'no-restricted-syntax': [...restrictedSyntax, ...visibleCopy],
      'react/jsx-pascal-case': 'error',
    },
  },
  {
    files: ['src/**/*.{ts,tsx,mts,cts}'],
    // Ambient declarations mirror third-party spelling, including Tabler's __iconNode.
    ignores: ['**/*.d.{ts,mts,cts}'],
    rules: {
      '@typescript-eslint/naming-convention': [
        ...typeNames,
        { selector: 'variable', modifiers: ['destructured'], format: null },
        {
          selector: 'variable',
          format: ['camelCase', 'PascalCase', 'UPPER_CASE'],
          leadingUnderscore: 'allow',
        },
        { selector: 'function', format: ['camelCase', 'PascalCase'] },
      ],
    },
  },
)

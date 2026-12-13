/** Measure the same in-memory source on either side of a review with the installed ESLint. */
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { Linter } from 'eslint'
import typescript from 'typescript-eslint'

const metrics = {
  complexity: 'complexity',
  'max-statements': 'statements',
  'max-params': 'parameters',
  'max-depth': 'depth',
  'max-lines': 'file lines',
  'max-lines-per-function': 'function lines',
}
const lineOptions = { max: 0, skipBlankLines: true, skipComments: true }
const rules = {
  complexity: ['warn', { max: 0, variant: 'classic' }],
  'max-statements': ['warn', 0],
  'max-params': ['warn', { max: 0, countThis: 'never' }],
  'max-depth': ['warn', 0],
  'max-lines': ['warn', lineOptions],
  'max-lines-per-function': ['warn', { ...lineOptions, IIFEs: true }],
}

function describe(node, source) {
  const parent = node.parent
  if (node.type === 'Program') return '<file>'
  if (node.id) return node.id.name
  if (parent.type === 'VariableDeclarator') return source.getText(parent.id)
  if (parent.key) return source.getText(parent.key)
  if (parent.type === 'CallExpression')
    return source.getText(parent.callee).slice(0, 100) + ' callback'
  return '<anonymous>'
}

function collectFunctions(symbols) {
  return {
    create({ sourceCode }) {
      const scopes = []

      function enter(node) {
        const name = describe(node, sourceCode)
        scopes.push(name)
        const tokens = sourceCode.getTokens(node).map((token) => token.value)
        const fingerprint = createHash('sha256').update(JSON.stringify(tokens)).digest('hex')

        symbols.push({
          name: scopes.join('.'),
          line: node.loc.start.line,
          start: node.range[0],
          end: node.range[1],
          fingerprint,
          values: {},
        })
      }

      function leave() {
        scopes.pop()
      }

      return {
        Program: enter,
        FunctionDeclaration: enter,
        FunctionExpression: enter,
        ArrowFunctionExpression: enter,
        'FunctionDeclaration:exit': leave,
        'FunctionExpression:exit': leave,
        'ArrowFunctionExpression:exit': leave,
      }
    },
  }
}

function measure(filename, code) {
  const symbols = []
  const configuration = {
    files: ['**/*.{tsx,ts,jsx,js,mjs,cjs,mts,cts}'],
    languageOptions: { parser: typescript.parser, parserOptions: { ecmaFeatures: { jsx: true } } },
    plugins: { review: { rules: { scope: collectFunctions(symbols) } } },
    rules: { ...rules, 'review/scope': 'error' },
    linterOptions: { noInlineConfig: true },
  }
  const findings = new Linter().verify(code, configuration, { filename, allowInlineConfig: false })
  const offsets = [0]
  for (const match of code.matchAll(/\n/g)) offsets.push(match.index + 1)

  for (const finding of findings) {
    const { message, ruleId, line, column } = finding
    const metric = metrics[ruleId]
    const count = message.match(/(?:\(|complexity of )(\d+)\)?\. Maximum allowed is 0\.$/)
    if (!metric || !count) throw new Error(`${filename}:${line}: ${message}`)

    const offset = offsets[line - 1] + column - 1
    const owner =
      ruleId === 'max-lines'
        ? symbols[0]
        : symbols.findLast((symbol) => symbol.start <= offset && offset < symbol.end)
    if (!owner) throw new Error(`Cannot locate ${metric} in ${filename}:${line}`)

    owner.values[metric] = Math.max(owner.values[metric] ?? 0, Number(count[1]))
  }

  if (!symbols.length) throw new Error(`No syntax tree for ${filename}`)
  return symbols
}

const inputs = JSON.parse(readFileSync(0, 'utf8'))
const results = inputs.map(({ path, code }) => measure(path, code))
process.stdout.write(JSON.stringify(results))

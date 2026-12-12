/** Check transitive style ownership and the browser boundary on the same source graph. */
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const requireFrontend = createRequire(new URL('../frontend/package.json', import.meta.url))
const ts = requireFrontend('typescript')
const frontend = fileURLToPath(new URL('../frontend/src/', import.meta.url))
const scriptExtensions = ['.ts', '.tsx', '.js', '.jsx', '.mjs']
const styleExtensions = ['.css', '.scss', '.sass']
const isStyle = (name) => styleExtensions.includes(path.extname(name))
const isAdmin = (name) => /^(?:app\/admin|admin)\//.test(name)
const sharedStyle = 'styles/developerTokens.css'
// Today's shared Flag owns just its neutral asset geometry. Its imports still undergo
// the ownership check. No other module may import this stylesheet on the admin path.
const flagOwner = 'components/Flag/Flag.tsx'
const flagStyle = 'components/Flag/Flag.module.scss'

// Literal classes bypass module scoping. Keep them limited to the public interaction helpers.
const publicClasses = new Set([
  'content-enter',
  'focus-inset',
  'link-dotted',
  'section-anchor-flush',
  'visually-hidden',
])

function* sourceFiles(directory, relative = '') {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const name = path.posix.join(relative, entry.name)
    if (entry.isDirectory()) yield* sourceFiles(path.join(directory, entry.name), name)
    else if (isStyle(name) || scriptExtensions.includes(path.extname(name))) yield name
  }
}

function onlyTypes(clause) {
  if (!clause) return false
  if (clause.isTypeOnly) return true
  const bindings = clause.namedBindings ?? clause
  return (
    !clause.name && bindings.elements?.length && bindings.elements.every((item) => item.isTypeOnly)
  )
}

// Inspect the values that reach className, skipping conditions and module lookups.
function collectClasses(node, classes) {
  if (!node) return
  if (ts.isJsxExpression(node) || ts.isParenthesizedExpression(node)) {
    collectClasses(node.expression, classes)
  } else if (ts.isConditionalExpression(node)) {
    collectClasses(node.whenTrue, classes)
    collectClasses(node.whenFalse, classes)
  } else if (
    ts.isBinaryExpression(node) &&
    ['+', '||', '??', '&&'].includes(node.operatorToken.getText())
  ) {
    if (node.operatorToken.kind !== ts.SyntaxKind.AmpersandAmpersandToken)
      collectClasses(node.left, classes)
    collectClasses(node.right, classes)
  } else if (ts.isArrayLiteralExpression(node)) {
    for (const element of node.elements) collectClasses(element, classes)
  } else if (
    ts.isCallExpression(node) &&
    ts.isPropertyAccessExpression(node.expression) &&
    ['join', 'filter'].includes(node.expression.name.text)
  ) {
    collectClasses(node.expression.expression, classes)
  } else if (ts.isTemplateExpression(node)) {
    collectClasses(node.head, classes)
    for (const span of node.templateSpans) {
      collectClasses(span.expression, classes)
      collectClasses(span.literal, classes)
    }
  } else if (ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node)) {
    for (const value of node.text.match(/\S+/g) ?? []) classes.add(value)
  }
}

function scriptReferences(name, source) {
  const file = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true)
  const references = new Set()
  const classes = new Set()
  let client = false
  let server = false
  for (const statement of file.statements) {
    if (!ts.isExpressionStatement(statement) || !ts.isStringLiteral(statement.expression)) break
    if (statement.expression.text === 'use client') client = true
    if (statement.expression.text === 'use server') server = true
  }
  function visit(node) {
    if (
      (ts.isJsxAttribute(node) || ts.isPropertyAssignment(node)) &&
      node.name.text === 'className'
    ) {
      collectClasses(node.initializer, classes)
    }
    if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      ts.isPropertyAccessExpression(node.left) &&
      node.left.name.text === 'className'
    ) {
      collectClasses(node.right, classes)
    }
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      ts.isPropertyAccessExpression(node.expression.expression) &&
      node.expression.expression.name.text === 'classList'
    ) {
      const args =
        node.expression.name.text === 'toggle' ? node.arguments.slice(0, 1) : node.arguments
      for (const argument of args) collectClasses(argument, classes)
    }
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier &&
      !node.isTypeOnly &&
      !onlyTypes(node.importClause ?? node.exportClause)
    ) {
      references.add(node.moduleSpecifier.text)
    }
    if (
      ts.isCallExpression(node) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) && node.expression.text === 'require')) &&
      node.arguments.length === 1 &&
      ts.isStringLiteralLike(node.arguments[0])
    ) {
      references.add(node.arguments[0].text)
    }
    // A client must never read a private key, even from a new, unmarked helper.
    if (
      ts.isPropertyAccessExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === 'process' &&
      node.name.text === 'env'
    ) {
      const parent = node.parent
      const key = ts.isPropertyAccessExpression(parent)
        ? parent.name.text
        : ts.isElementAccessExpression(parent) && ts.isStringLiteralLike(parent.argumentExpression)
          ? parent.argumentExpression.text
          : ''
      if (key !== 'NODE_ENV' && !key.startsWith('NEXT_PUBLIC_'))
        references.add('process.env.' + (key || '[computed]'))
    }
    ts.forEachChild(node, visit)
  }
  visit(file)
  return { client, server, references, classes }
}

function styleReferences(name, source, failures) {
  // Support local CSS imports and Sass modules, including named partials.
  const statements = source.replace(/\/\*[\s\S]*?\*\//g, '')
  const retired =
    /@(?:apply|theme|tailwind|config|utility|variant|custom-variant|reference|source|plugin)\b|--tw-/
  if (retired.test(statements)) failures.push(`Retired utility directive or variable: ${name}`)
  const imports =
    /@(?:import|use|forward|reference)\s+(?:url\(\s*)?(?:["']([^"']+)["']|([^"'\s;)]+))/g
  return [...statements.matchAll(imports)].map((match) => match[1] ?? match[2])
}

function resolve(files, owner, reference) {
  let base
  if (reference.startsWith('@/')) base = reference.slice(2)
  else if (reference.startsWith('.') || (isStyle(owner) && !reference.includes(':'))) {
    base = path.posix.join(path.posix.dirname(owner), reference)
  } else return undefined
  if (files.has(base)) return base
  const extensions = isStyle(owner) ? styleExtensions : [...scriptExtensions, ...styleExtensions]
  for (const ext of extensions) {
    const partial = path.posix.join(path.posix.dirname(base), '_' + path.posix.basename(base))
    for (const candidate of [
      partial,
      base + ext,
      base + '/index' + ext,
      partial + ext,
      base + '/_index' + ext,
    ]) {
      if (files.has(candidate)) return candidate
    }
  }
  if (base.endsWith('.js'))
    return ['.ts', '.tsx'].map((ext) => base.slice(0, -3) + ext).find((p) => files.has(p))
  return undefined
}

// Collect a shortest witness for each violation. Shared behavior modules can be reached
// from either UI. Only stylesheet ownership and explicit server-only imports are restricted.
function violations(graph, roots, invalid, description, stop = new Set()) {
  const previous = new Map(roots.map((root) => [root, undefined]))
  const queue = [...roots]
  const failures = []
  for (let i = 0; i < queue.length; i++) {
    const owner = queue[i]
    for (const dependency of graph.get(owner) ?? []) {
      if (invalid(dependency, owner)) {
        const chain = [dependency]
        for (let name = owner; name; name = previous.get(name)) chain.push(name)
        failures.push(description + ': ' + chain.reverse().join(' -> '))
      } else if (graph.has(dependency) && !previous.has(dependency) && !stop.has(dependency)) {
        previous.set(dependency, owner)
        queue.push(dependency)
      }
    }
  }
  return failures
}

export function frontendBoundaries(directory = frontend) {
  const files = new Set(sourceFiles(directory))
  const graph = new Map()
  const failures = []
  const clients = []
  const servers = []
  for (const name of files) {
    const content = fs.readFileSync(path.join(directory, name), 'utf8')
    const { references, client, server, classes } = isStyle(name)
      ? { references: styleReferences(name, content, failures) }
      : scriptReferences(name, content)
    if (name.endsWith('.module.css')) failures.push(`Use a colocated SCSS Module: ${name}`)
    for (const reference of references) {
      if (/(?:^|\/)@?tailwindcss(?:\/|$)/.test(reference))
        failures.push(`Retired style import: ${name} -> ${reference}`)
    }
    for (const value of classes ?? []) {
      const allowed = isAdmin(name) ? value === 'admin-theme' : publicClasses.has(value)
      if (!allowed) failures.push(`Unscoped class: ${name} -> ${value}`)
    }
    if (client) clients.push(name)
    else if (
      server ||
      references.has?.('server-only') ||
      /^app\/(?:.*\/)?(?:page|layout|route)\.[tj]sx?$/.test(name)
    ) {
      servers.push(name)
    }
    graph.set(
      name,
      [...references].map((reference) => resolve(files, name, reference) ?? reference),
    )
  }
  const names = [...files]
  return [
    ...failures,
    ...violations(
      graph,
      names.filter(isAdmin),
      (name, owner) =>
        files.has(name) &&
        isStyle(name) &&
        !isAdmin(name) &&
        name !== sharedStyle &&
        !(owner === flagOwner && name === flagStyle),
      'Admin imports public styling',
    ),
    ...violations(
      graph,
      names.filter((name) => /^(?:app|components)\//.test(name) && !isAdmin(name)),
      (name) => isAdmin(name) && isStyle(name),
      'Public code imports admin styling',
    ),
    ...violations(
      graph,
      clients,
      (name) =>
        ['server-only', 'next/headers', 'node:fs', 'node:fs/promises'].includes(name) ||
        name.startsWith('process.env.'),
      'Client entry imports server-only code',
    ),
    ...violations(
      graph,
      servers,
      (name) => name === 'client-only',
      'Server entry imports client-only code',
      new Set(clients),
    ),
  ].sort()
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const failures = frontendBoundaries()
  if (failures.length) {
    console.error(failures.join('\n'))
    process.exitCode = 1
  } else console.log('Frontend style and client/server boundaries pass.')
}

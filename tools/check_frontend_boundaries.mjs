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

function scriptReferences(name, source) {
  const file = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true)
  const references = new Set()
  let client = false
  let server = false
  for (const statement of file.statements) {
    if (!ts.isExpressionStatement(statement) || !ts.isStringLiteral(statement.expression)) break
    if (statement.expression.text === 'use client') client = true
    if (statement.expression.text === 'use server') server = true
  }
  function visit(node) {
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
  return { client, server, references }
}

function styleReferences(source) {
  // Support local CSS imports and Sass modules, including named partials.
  const statements = source.replace(/\/\*[\s\S]*?\*\//g, '')
  return [
    ...statements.matchAll(/@(?:import|use|forward|reference)\s+(?:url\(\s*)?["']([^"']+)["']/g),
  ].map((match) => match[1])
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
  const clients = []
  const servers = []
  for (const name of files) {
    const content = fs.readFileSync(path.join(directory, name), 'utf8')
    const { references, client, server } = isStyle(name)
      ? { references: styleReferences(content) }
      : scriptReferences(name, content)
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
    ...violations(
      graph,
      names.filter(isAdmin),
      (name, owner) =>
        name === 'tailwindcss' ||
        (files.has(name) &&
          isStyle(name) &&
          !isAdmin(name) &&
          name !== sharedStyle &&
          !(owner === flagOwner && name === flagStyle)),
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

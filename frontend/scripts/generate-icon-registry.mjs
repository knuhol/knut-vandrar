import { readFile, readdir, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

const require = createRequire(import.meta.url)
const directory = join(
  dirname(require.resolve('@tabler/icons-react/package.json')),
  'dist/esm/icons',
)
const entries = await Promise.all(
  (await readdir(directory))
    .filter((name) => /^Icon[A-Za-z0-9]+\.mjs$/.test(name))
    .map(async (name) => {
      const content = await readFile(join(directory, name), 'utf8')
      const id = content.match(/createReactComponent\("outline", "([^"]+)"/)?.[1]
      return id ? [id, name.slice(0, -4)] : null
    }),
)
const registry = Object.fromEntries(
  entries.filter(Boolean).sort(([a], [b]) => a.localeCompare(b, 'en')),
)
const output = JSON.stringify(registry, null, 2) + '\n'
const targets = [
  new URL('../src/icons/registry.json', import.meta.url),
  new URL('../../backend/src/knut_vandrar_backend/tags/icons.txt', import.meta.url),
]
const contents = [output, Object.keys(registry).join('\n') + '\n']
for (const [index, target] of targets.entries()) {
  if (process.argv.includes('--check')) {
    if ((await readFile(target, 'utf8')) !== contents[index]) {
      throw new Error(`Outdated icon registry: ${target.pathname}`)
    }
  } else {
    await writeFile(target, contents[index])
  }
}

import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import path from 'node:path'
import countries from 'flag-icons/country.json'

const squareFlags = new Map(countries.map(({ code, flag_1x1 }) => [code, flag_1x1]))

export function hasCountryFlag(country: string) {
  return squareFlags.has(country.toLowerCase())
}

export async function readCountryFlag(country: string) {
  const flag = squareFlags.get(country)
  if (!flag) {
    return undefined
  }

  const resolve = createRequire(path.join(process.cwd(), 'package.json')).resolve
  const library = path.dirname(resolve('flag-icons/package.json'))

  return readFile(path.join(library, flag), 'utf8')
}

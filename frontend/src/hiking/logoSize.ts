import 'server-only'

import { unstable_cache } from 'next/cache'
import sharp from 'sharp'

import { viewerFetch } from '@/api/client'
import { serverConfig } from '@/config/server'

// Preferred sizes are relative to the desktop CSS base. CSS owns all viewport limits.
const BASE = 180
const SAMPLE_WIDTH = 1600

function bands(counts: Uint16Array, threshold: number) {
  const lengths: number[] = []
  let length = 0
  for (const count of counts) {
    if (count > threshold) {
      length++
    } else if (length) {
      lengths.push(length)
      length = 0
    }
  }
  if (length) {
    lengths.push(length)
  }

  return lengths
}

function similar(lengths: number[]) {
  return Math.min(...lengths) >= 0.8 * Math.max(...lengths)
}

function featureWidth(alpha: Buffer, width: number, height: number) {
  const rows = new Uint16Array(height)
  const columns = new Uint16Array(width)
  const lettering = new Uint16Array(height)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (alpha[y * width + x] <= 64) {
        continue
      }
      rows[y]++
      columns[x]++
      // Skip a possible leading illustration when measuring the lettering.
      if (x >= width / 4) {
        lettering[y]++
      }
    }
  }

  // Generous clear space makes the lettering estimate unreliable.
  if (span(rows) < height * 0.8 || span(columns) < width * 0.8) {
    return null
  }

  const artwork = bands(rows, 0)
  const lines = bands(lettering, width * 0.05).filter((n) => n > height * 0.04)
  if (lines.length === 2 * artwork.length && similar(lines) && similar(artwork)) {
    const averageHeight = artwork.reduce((sum, n) => sum + n) / artwork.length
    return (74 * width) / averageHeight
  }

  const bodies = bands(lettering, width * 0.2)
  const body = Math.max(...bodies)
  // A full-height band needs separated glyphs to distinguish it from a solid badge.
  if (
    body > 0.12 * height &&
    (body < 0.8 * height || bands(columns, 0).length >= 3) &&
    bodies.filter((n) => n >= body * 0.8).length === 1
  ) {
    return (27.85 * width) / body
  }

  return null
}

function span(counts: Uint16Array) {
  const start = counts.findIndex(Boolean)

  return start < 0 ? 0 : counts.findLastIndex(Boolean) - start + 1
}

function analysisSvg(bytes: Buffer) {
  const svg = bytes.toString('utf8')
  // Sharp's SVG detector does not recognise ElementTree's prefixed root.
  if (!svg.startsWith('<ns0:svg xmlns:ns0="http://www.w3.org/2000/svg"')) {
    return svg
  }

  return svg.replace('xmlns:ns0=', 'xmlns=').replace(/<(\/?)ns0:/g, '<$1')
}

async function measure(bytes: Buffer, svg: boolean) {
  const source = svg ? analysisSvg(bytes) : ''
  const image = sharp(svg ? Buffer.from(source) : bytes, {
    density: 144,
    limitInputPixels: 32_000_000,
  }).timeout({ seconds: 2 })
  const { width, height, format } = await image.metadata()
  if (svg !== (format === 'svg')) {
    return null
  }
  let ratio = width / height
  // Sharp rounds the raster dimensions. Recover the exact viewBox ratio only
  // when it agrees with the rendered canvas to within that rounding.
  const root = source.match(/<svg\b[^>]*>/)?.[0]
  const view = root?.match(/\sviewBox\s*=\s*["']([^"']*)["']/)?.[1]
  if (view !== undefined) {
    const values = view
      .trim()
      .split(/[\s,]+/)
      .map(Number)
    const w = values[2]
    const h = values[3]
    if (
      values.length !== 4 ||
      !values.every((value) => Number.isFinite(value)) ||
      w <= 0 ||
      h <= 0
    ) {
      return null
    }
    if (Math.abs(width - height * (w / h)) <= (1 + w / h) / 2) {
      ratio = w / h
    }
  }
  if (ratio < 0.05 || ratio > 20) {
    return null
  }

  let preferred = 178 * Math.cbrt(ratio)
  if (svg && ratio >= 2 && !/<text\b/.test(source)) {
    // Give equivalent viewBoxes the same sampling grid even with physical units.
    let sample = image
    if (root && view) {
      const tag = root.replace(/\s(?:width|height)\s*=\s*(?:"[^"]*"|'[^']*')/g, '')
      const sized = tag.replace(
        '<svg',
        `<svg width="${String(SAMPLE_WIDTH)}" height="${String(SAMPLE_WIDTH / ratio)}"`,
      )
      sample = sharp(Buffer.from(source.replace(root, () => sized)), {
        limitInputPixels: 32_000_000,
      }).timeout({ seconds: 2 })
    }
    const { data, info } = await sample
      .resize(SAMPLE_WIDTH)
      .ensureAlpha()
      .extractChannel('alpha')
      .raw()
      .toBuffer({ resolveWithObject: true })
    preferred = featureWidth(data, info.width, info.height) ?? preferred
  }

  return { ratio, factor: preferred / BASE }
}

async function readLogo(id: string, revision: string, draft = false) {
  const url = `${serverConfig.apiBaseUrl}/api/locations/${encodeURIComponent(id)}/logo`
  const request = draft ? viewerFetch : fetch
  const response = await request(url, {
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(3000),
  })
  // The endpoint is mutable. Never cache a replacement under the previous digest.
  const length = Number(response.headers.get('content-length'))
  if (
    !response.ok ||
    response.headers.get('etag') !== `"${revision}"` ||
    !(length > 0 && length <= 5 * 1024 * 1024)
  ) {
    throw new Error('Logo unavailable or changed')
  }
  const bytes = Buffer.from(await response.arrayBuffer())
  if (bytes.length !== length) {
    throw new Error('Unexpected logo size')
  }

  return measure(bytes, response.headers.get('content-type') === 'image/svg+xml')
}

const publicLogo = unstable_cache(readLogo, ['location-logo-v2'])

export async function logoSize(id: string, revision: string | null | undefined, draft: boolean) {
  if (!revision) {
    return null
  }
  try {
    return draft ? await readLogo(id, revision, true) : await publicLogo(id, revision)
  } catch {
    // Keep transient failures outside the cache. CSS reserves a contained fallback box.
    return null
  }
}

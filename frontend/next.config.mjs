import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import createNextIntlPlugin from 'next-intl/plugin'

import { sassLoadPaths } from './src/styles/sassPaths.mjs'
import { readPublicTokens } from './src/styles/publicTokens.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

/** @type {import('next').NextConfig} */
const publicApiUrl = process.env.NEXT_PUBLIC_API_URL
if (!publicApiUrl) {
  throw new Error('NEXT_PUBLIC_API_URL must be configured before the frontend builds')
}

const { breakpoints, containers, featuredCoverSizes } = readPublicTokens()
const allowedDevOrigins = ['knuholmac.tailbb043d.ts.net']
if (process.env.ADMIN_SESSION_COOKIE && process.env.ADMIN_ORIGIN) {
  allowedDevOrigins.push(new URL(process.env.ADMIN_ORIGIN).hostname)
}

function sassMap(values) {
  return Object.entries(values)
    .map(([name, width]) => `"${name}": ${width}`)
    .join(', ')
}

const nextConfig = {
  reactCompiler: {
    compilationMode: 'infer',
    environment: { enablePreserveExistingMemoizationGuarantees: true },
  },
  sassOptions: {
    loadPaths: sassLoadPaths.map((folder) => path.join(__dirname, 'src', folder)),
    additionalData: `@use "public-viewport" as viewport with ($breakpoints: (${sassMap(breakpoints)}), $containers: (${sassMap(containers)}));`,
  },
  allowedDevOrigins,
  experimental: { globalNotFound: true },
  // Let next-intl resolve the original localized URL before rewriting it.
  // Normalizing first can redirect rewritten routes back to their public URL.
  skipProxyUrlNormalize: true,
  outputFileTracingRoot: fs.existsSync(path.join(path.resolve(__dirname, '..'), 'frontend'))
    ? path.resolve(__dirname, '..')
    : __dirname,
  // This is intentionally public and contains no credentials.
  env: {
    NEXT_PUBLIC_API_URL: publicApiUrl,
    NEXT_PUBLIC_BREAKPOINTS: JSON.stringify(breakpoints),
    NEXT_PUBLIC_FEATURED_COVER_SIZES: JSON.stringify(featuredCoverSizes),
  },
  async redirects() {
    return [
      {
        source: '/cs/poznamky-k-prekladum',
        destination: '/cs/poznamky-k-terminologii',
        permanent: true,
      },
      { source: '/en/poznamky-k-prekladum', destination: '/en/translation-notes', permanent: true },
      {
        source: '/sv/poznamky-k-prekladum',
        destination: '/sv/oversattningsanteckningar',
        permanent: true,
      },
    ]
  },
  async headers() {
    return [
      {
        source: '/assets/tag-icons/:file',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }],
      },
      {
        source: '/fonts/:file',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }],
      },
      {
        source: '/preview',
        headers: [
          { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
          { key: 'Cache-Control', value: 'private, no-store' },
        ],
      },
      {
        source: '/admin/:path*',
        headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }],
      },
      {
        source: '/api/:path*',
        headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }],
      },
    ]
  },
}

const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts')
export default withNextIntl(nextConfig)

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import nextEnv from '@next/env'
import createNextIntlPlugin from 'next-intl/plugin'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const loadEnvConfig = Reflect.get(nextEnv, 'loadEnvConfig')

// Also load the repository-root .env for commands run from frontend/.
loadEnvConfig(
  path.resolve(__dirname, '..'),
  process.env.NODE_ENV === 'development',
  undefined,
  true,
)

/** @type {import('next').NextConfig} */
const publicApiUrl = process.env.NEXT_PUBLIC_API_URL
if (!publicApiUrl) {
  throw new Error('NEXT_PUBLIC_API_URL must be configured before the frontend builds')
}

// Picture media queries must use the same values as Tailwind's design tokens.
const tokenCss = fs.readFileSync(path.join(__dirname, 'src/styles/tokens.css'), 'utf8')
const breakpoints = Object.fromEntries(
  [...tokenCss.matchAll(/--breakpoint-([a-z]+(?:-[a-z]+)*):\s*([\d.]+px);/g)].map((match) => [
    match[1],
    match[2],
  ]),
)

const nextConfig = {
  allowedDevOrigins: ['knuholmac.tailbb043d.ts.net'],
  experimental: { globalNotFound: true },
  // Let next-intl resolve the original localized URL before rewriting it.
  // Normalizing first can redirect rewritten routes back to their public URL.
  skipProxyUrlNormalize: true,
  outputFileTracingRoot: fs.existsSync(path.join(path.resolve(__dirname, '..'), 'frontend'))
    ? path.resolve(__dirname, '..')
    : __dirname,
  // This is intentionally public and contains no credentials.
  env: { NEXT_PUBLIC_API_URL: publicApiUrl, NEXT_PUBLIC_BREAKPOINTS: JSON.stringify(breakpoints) },
  async headers() {
    return [
      {
        source: '/assets/tag-icons/:file',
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

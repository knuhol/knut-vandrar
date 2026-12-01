import { readCountryFlag } from '@/components/Flag/assets'

export async function GET(_request: Request, { params }: RouteContext<'/assets/flags/[file]'>) {
  const { file } = await params
  const country = /^([a-z]{2})\.svg$/.exec(file)?.[1]
  const svg = country && (await readCountryFlag(country))
  if (!svg) {
    return new Response(null, { status: 404 })
  }

  return new Response(svg, {
    headers: {
      'Content-Type': 'image/svg+xml',
      'Cache-Control': 'public, max-age=86400',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}

// Injected at build time from styles/tokens.css by next.config.mjs.
const values = JSON.parse(process.env.NEXT_PUBLIC_BREAKPOINTS || '{}') as Record<string, string>

function minimumWidth(name: string) {
  const width = values[name]
  if (!width || !/^\d+(?:\.\d+)?px$/.test(width)) {
    throw new Error(`Missing responsive design token: ${name}`)
  }

  return `(min-width: ${width})`
}

const desktop = minimumWidth('desktop')
const wide = minimumWidth('wide')
const ultraWide = minimumWidth('ultra-wide')
const featuredCoverSizes = JSON.parse(process.env.NEXT_PUBLIC_FEATURED_COVER_SIZES || '{}') as {
  home?: string
  collection?: string
}

export const responsiveMedia = {
  tablet: minimumWidth('tablet'),
  contentColumns: minimumWidth('content-columns'),
  desktop,
  wide,
  ultraWide,
  homeFeatureCover: featuredCoverSizes.home,
  collectionFeatureCover: featuredCoverSizes.collection,
  fullHikeCover: `${ultraWide}, ${wide} and (min-resolution: 2dppx)`,
  desktopHikeCover: `${wide}, ${desktop} and (min-resolution: 1.5dppx)`,
}

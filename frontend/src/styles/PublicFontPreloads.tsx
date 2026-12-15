import './fonts.css'

const textFonts = [
  '/fonts/montserrat-latin.cbcba0f7387d.woff2',
  '/fonts/source-sans-3-latin.587435ca9d90.woff2',
]
const statisticFonts = [
  '/fonts/barlow-condensed-500-latin.31ff5e6e96a0.woff2',
  '/fonts/barlow-condensed-600-latin.5bc49d41f328.woff2',
]

export function PublicFontPreloads({ statistics = true }: { statistics?: boolean }) {
  const fonts = statistics ? [...textFonts, ...statisticFonts] : textFonts
  return fonts.map((href) => (
    <link
      key={href}
      rel="preload"
      as="font"
      type="font/woff2"
      href={href}
      crossOrigin="anonymous"
    />
  ))
}

import { composeGallery } from '@/app/[locale]/hikes/[slug]/components/HikeGallery/composition'

jest.mock('@/config/breakpoints', () => ({
  responsiveMedia: { tablet: 'tablet', desktop: 'desktop', wide: 'wide', ultraWide: 'ultra-wide' },
}))

const landscape = { width: 1200, height: 900, featured: false }

function pixels(length: string, width: number) {
  const match = /calc\((-?[\d.]+)cqw \+ (-?[\d.]+) \* var\(--spacing-gallery-gap\)\)/.exec(length)
  if (!match) {
    throw new Error(`Unexpected gallery length: ${length}`)
  }

  return (Number(match[1]) * width) / 100 + Number(match[2]) * 3
}

test.each([landscape, { width: 1600, height: 900, featured: false }])(
  'gives a middle feature more space in a short mobile gallery with $width × $height photos',
  (photo) => {
    const { tiles } = composeGallery([photo, { ...photo, featured: true }, photo], [3])
    const heights = tiles.map(({ style }) => pixels(style['--mobile-height'], 390))
    expect(heights[0]).toBeCloseTo(heights[1] * 0.75)
    expect(heights[2]).toBeCloseTo(heights[1] * 0.75)
  },
)

test('preserves the full frame of a narrow featured portrait and an extreme panorama', () => {
  const { tiles } = composeGallery(
    [
      landscape,
      { width: 640, height: 1600, featured: true },
      { width: 1200, height: 200, featured: false },
    ],
    [3],
  )
  expect(tiles[1].style['--ultra-fit']).toBe('contain')
  expect(tiles[2].style['--ultra-fit']).toBe('contain')
})

test('blends an isolated final page into the trailing rows while retaining early tiles', () => {
  const photos = Array.from({ length: 25 }, () => landscape)
  const before = composeGallery(photos.slice(0, 24), [24])
  const after = composeGallery(photos, [24, 1])
  expect(after.tiles[0]).toEqual(before.tiles[0])
  expect(pixels(after.tiles[24].style['--ultra-width'], 2560)).toBeLessThan(800)
})

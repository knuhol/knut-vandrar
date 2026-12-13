import { responsiveMedia } from '@/config/breakpoints'

export type MosaicPhoto = { width: number; height: number; featured?: boolean }

const profiles = [
  { name: 'mobile', media: '', width: 390, height: 145, featuredHeight: 295, columns: 2, span: 4 },
  {
    name: 'tablet',
    media: responsiveMedia.tablet,
    width: 768,
    height: 190,
    featuredHeight: 310,
    columns: 4,
    span: 8,
  },
  {
    name: 'desktop',
    media: responsiveMedia.desktop,
    width: 1440,
    height: 285,
    featuredHeight: 540,
    columns: 4,
    span: 10,
  },
  {
    name: 'wide',
    media: responsiveMedia.wide,
    width: 1920,
    height: 290,
    featuredHeight: 550,
    columns: 6,
    span: 13,
  },
  {
    name: 'ultra',
    media: responsiveMedia.ultraWide,
    width: 2560,
    height: 300,
    featuredHeight: 550,
    columns: 8,
    span: 17,
  },
] as const

type Profile = (typeof profiles)[number]
type Band = { stacks: number[]; count: number }
const MINIMUM_ASPECT = 0.65
const MAXIMUM_ASPECT = 5

function shape(
  columns: readonly number[],
  ratios: readonly number[],
  start: number,
  width: number,
  gap: number,
) {
  let index = start
  let widthPerHeight = 0
  let stackedGaps = 0
  const stacks = columns.map((count) => {
    const heights = ratios.slice(index, index + count).map((ratio) => 1 / ratio)
    index += count
    const aspect = 1 / heights.reduce((sum, height) => sum + height, 0)
    widthPerHeight += aspect
    stackedGaps += aspect * (count - 1)

    return { aspect, heights }
  })
  const height = (width + gap * (stackedGaps - columns.length + 1)) / widthPerHeight
  let x = 0
  const tiles = stacks.flatMap(({ aspect, heights }) => {
    const columnWidth = (height - gap * (heights.length - 1)) * aspect
    let y = 0
    const column = heights.map((relativeHeight) => {
      const tileHeight = columnWidth * relativeHeight
      const tile = { x, y, width: columnWidth, height: tileHeight }
      y += tileHeight + gap

      return tile
    })
    x += columnWidth + gap

    return column
  })

  return { height, tiles }
}

function chooseBands(photos: readonly MosaicPhoto[], ratios: readonly number[], profile: Profile) {
  const choices: Band[] = []
  const costs = [...photos.map(() => Infinity), 0]
  const mobile = profile.name === 'mobile'
  const large = profile.name === 'wide' || profile.name === 'ultra'

  // Compare only nearby bands. Each column consumes the next one to three photos,
  // and a featured photo always occupies a full column by itself.
  let nextFeature = photos.length
  for (let start = photos.length - 1; start >= 0; start -= 1) {
    const end = Math.min(photos.length, start + profile.span)
    if (photos[start].featured) {
      nextFeature = start
    }
    const canStack =
      nextFeature < end || (mobile && photos.length > 3 && photos.length - start === 3)
    function compare(stacks: number[], stop: number, features: number) {
      const count = stop - start
      const beforeFeature = stop === nextFeature
      const groupedRegular =
        mobile && (beforeFeature || stop === photos.length) && count === 3 && stacks.length === 2
      if (!features && stacks.some((count) => count > 1) && !groupedRegular) {
        return
      }
      if (mobile && !features && photos.length <= 3 && !canStack && count > 1) {
        return
      }
      const { height, tiles } = shape(stacks, ratios, start, profile.width, 0)
      const featuredRatios = ratios
        .slice(start, stop)
        .filter((_, index) => photos[start + index].featured)
      const portraitBand = featuredRatios.some((ratio) => ratio < 1)
      const wideFeature = featuredRatios.some((ratio) => ratio >= 1.5)
      const landscapeEnd =
        profile.name === 'desktop' &&
        stop === photos.length &&
        photos[stop - 1].featured &&
        !portraitBand
      if (
        profile.name === 'desktop' &&
        features &&
        stacks.includes(3) &&
        !portraitBand &&
        !wideFeature
      ) {
        return
      }

      let prominence
      if (landscapeEnd) {
        prominence = 1.28
      } else if (mobile && portraitBand) {
        prominence = 1.1
      } else {
        prominence = 1
      }

      const target = features ? profile.featuredHeight * prominence : profile.height
      const heightError = Math.log(height / target)
      let score = heightError ** 2 * count
      // A wide landscape can anchor shorter supporting stacks on both sides.
      if (
        profile.name === 'desktop' &&
        wideFeature &&
        features === 1 &&
        nextFeature > 0 &&
        nextFeature < photos.length - 1 &&
        (nextFeature === start || nextFeature === stop - 1)
      ) {
        score += 0.3
      }
      if (features) {
        const areas = tiles.map((tile) => tile.width * tile.height)
        const smallestFeature = Math.min(...areas.filter((_, n) => photos[start + n].featured))
        const largestSupport = Math.max(0, ...areas.filter((_, n) => !photos[start + n].featured))
        // A featured portrait can remain narrow while the neighbouring stack adds balance.
        score += Math.max(0, largestSupport / smallestFeature - 0.53) ** 2 * count * 2

        let supportRatio
        if (mobile) {
          supportRatio = 0.75
        } else if (large) {
          supportRatio = 0.48
        } else if (wideFeature) {
          supportRatio = 0.55
        } else {
          supportRatio = 0.79
        }

        const supportFloor = profile.height * supportRatio
        for (const [index, tile] of tiles.entries()) {
          if (!photos[start + index].featured) {
            score += Math.max(0, 1 - tile.height / supportFloor) ** 2 * 4
          } else if (ratios[start + index] < 1) {
            score += Math.max(0, tile.height / target - 1.12) ** 2 * 12
          }
        }
      }
      score += tiles.reduce(
        (penalty, tile) => penalty + Math.max(0, 1 - tile.width / (mobile ? 106 : 168)) ** 2,
        0,
      )
      if (features === 0 && count === 1 && photos.length > 3 && !beforeFeature) {
        score += 1
      }
      if (!mobile && features === 0 && count === 1 && photos.length > 1) {
        score += Math.max(0, Math.log(height / (profile.height * 1.6))) ** 2 * 10
      }
      if (groupedRegular) {
        score -= 0.25
      }
      const cost = score + costs[stop]
      if (cost < costs[start] - 1e-8) {
        costs[start] = cost
        choices[start] = { stacks, count }
      }
    }

    function extend(stacks: number[], position: number, features: number) {
      if (stacks.length > 0) {
        compare(stacks, position, features)
      }
      if (position === end || stacks.length === profile.columns) {
        return
      }
      if (photos[position].featured) {
        if (!mobile || features === 0) {
          extend([...stacks, 1], position + 1, features + 1)
        }
        return
      }
      for (let size = 1; size <= (canStack ? 3 : 1) && position + size <= end; size += 1) {
        if (photos[position + size - 1].featured) {
          break
        }
        extend([...stacks, size], position + size, features)
      }
    }
    extend([], start, 0)
  }
  const bands: Band[] = []
  for (let index = 0; index < photos.length; index += choices[index].count) {
    bands.push(choices[index])
  }

  return bands
}

// Solve each layout twice to express its coordinates as a share of the gallery
// width plus a multiple of the gallery gap, keeping it fixed across widths.
function layout(photos: readonly MosaicPhoto[], batches: readonly number[], profile: Profile) {
  const boundedRatios = photos.map(({ width, height }) =>
    Math.min(MAXIMUM_ASPECT, Math.max(MINIMUM_ASPECT, width / height)),
  )
  const widestFeature = Math.max(0, ...boundedRatios.filter((_, index) => photos[index].featured))
  const compactSupport = profile.name === 'mobile' && photos.length <= 3 && widestFeature > 0
  const ratios = compactSupport
    ? boundedRatios.map((ratio, index) =>
        photos[index].featured ? ratio : Math.max(16 / 9, (Math.max(ratio, widestFeature) * 4) / 3),
      )
    : boundedRatios
  const bands: Band[] = []
  let stableCount = 0
  let received = 0
  for (const [index, count] of batches.entries()) {
    received += count
    const tail = chooseBands(
      photos.slice(stableCount, received),
      ratios.slice(stableCount, received),
      profile,
    )
    // Keep earlier rows in place when extending the gallery. The last two
    // rows can lend neighbours to a short or portrait-heavy following page.
    const settled = index === batches.length - 1 ? tail : tail.slice(0, -2)
    bands.push(...settled)
    stableCount += settled.reduce((sum, band) => sum + band.count, 0)
  }
  let start = 0
  let top = 0
  let topWithGap = 0
  const tiles = bands.flatMap(({ stacks, count }) => {
    const rowRatios = ratios.slice(start, start + count)
    const natural = shape(stacks, rowRatios, 0, 1, 0)
    const maximumHeight = (profile.featuredHeight * 1.24) / profile.width
    // A band made entirely of portraits may have no neighbours to balance its height.
    // Fit those portraits inside a shorter band and retain their original framing.
    const contain = rowRatios.every((ratio) => ratio < 1) && natural.height > maximumHeight
    const framing = contain
      ? rowRatios.map((ratio) => ratio * (natural.height / maximumHeight))
      : rowRatios
    const base = contain ? shape(stacks, framing, 0, 1, 0) : natural
    const withGap = shape(stacks, framing, 0, 1, 1)
    const row = base.tiles.map((tile, index) => ({
      base: { ...tile, y: tile.y + top },
      withGap: { ...withGap.tiles[index], y: withGap.tiles[index].y + topWithGap },
      contain,
    }))
    start += count
    top += base.height
    topWithGap += withGap.height + 1

    return row
  })

  return { tiles, height: top, heightWithGap: topWithGap - 1 }
}

function length(base: number, withGap: number) {
  return `calc(${(base * 100).toFixed(6)}cqw + ${(withGap - base).toFixed(6)} * var(--spacing-gallery-gap))`
}

export function composeGallery(photos: readonly MosaicPhoto[], batches: readonly number[]) {
  const canvas: Record<string, string> = {}
  const tiles = photos.map<{ style: Record<string, string>; sizes: string[] }>(() => ({
    style: {},
    sizes: [],
  }))
  if (photos.length === 0) {
    return { canvas, tiles }
  }

  for (const profile of profiles) {
    const row = layout(photos, batches, profile)
    canvas[`--${profile.name}-height`] = length(row.height, row.heightWithGap)
    for (const [index, { base, withGap, contain: containBand }] of row.tiles.entries()) {
      const tile = tiles[index]
      for (const key of ['x', 'y', 'width', 'height'] as const) {
        tile.style[`--${profile.name}-${key}`] = length(base[key], withGap[key])
      }
      const originalAspect = photos[index].width / photos[index].height
      const framedWidth = base.height * originalAspect
      const retainedFraction = Math.min(framedWidth / base.width, base.width / framedWidth)
      const contain =
        containBand ||
        originalAspect < MINIMUM_ASPECT ||
        originalAspect > MAXIMUM_ASPECT ||
        retainedFraction < 0.74
      tile.style[`--${profile.name}-fit`] = contain ? 'contain' : 'cover'
      const sourceWidth = contain
        ? Math.min(base.width, framedWidth)
        : Math.max(base.width, framedWidth)
      tile.sizes.unshift(
        `${profile.media ? profile.media + ' ' : ''}${(sourceWidth * 100).toFixed(2)}vw`,
      )
    }
  }

  return { canvas, tiles }
}

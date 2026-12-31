import { trailScale } from '../Hero/heroPath'

export function frameLayout(width: number, heights: number[], empty: boolean) {
  const stacked = width <= 1000
  const k = trailScale(width)
  const [stories, note, plan] = heights
  if (stacked) {
    const gutter = (width - 390 * k) / 2
    const first = 40 * k
    const u = first + 364 * k
    const second = u + stories + Math.max(22, 28 * k) - 781 * k
    const v = second + 1098 * k
    const third = v + note + Math.max(18, 22 * k) - 1408 * k
    const z = third + 1747 * k

    return {
      stacked,
      k,
      width,
      heights,
      left: [gutter * 1.36, gutter * 0.64, gutter * 1.36],
      top: [first, second, third],
      text: [u, v, z],
      height: Math.ceil(z + plan + 83 * k),
    }
  }
  const u = 107 * k
  const end = Math.max(552 * k, u + stories + 43 * k)
  const middle = Math.max(506 * k, note + 115 * k)
  const last = Math.max(552 * k, plan + (width <= 1210 ? 164 : 109) * k)
  const second = end - 552 * k + (middle - 506 * k) / 2
  const third = end + middle - 1058 * k + (last - 552 * k) * 0.45
  const v = end + (middle - note) / 2 - 12 * k
  const z = end + middle + (empty ? (last - plan) * 0.44 : 26 * k)

  return {
    stacked,
    k,
    width,
    heights,
    left: [0, 0, 0],
    top: [0, second, third],
    text: [u, v, z],
    height: Math.ceil(end + middle + last),
  }
}

export type Layout = ReturnType<typeof frameLayout>
function point(x: number, y: number) {
  return [x, y].join(' ')
}

// Control points live in the approved artwork's local coordinates. Only the
// connectors stretch as the adjacent text reflows or rows disappear.
export function route(layout: Layout) {
  const { stacked, k, width, left, top, text, heights, height } = layout
  const [u, v, z] = text
  const [h0, h1, h2] = heights
  const scale = stacked ? 0.54 * k : k
  function scene(index: number, x: number, y: number) {
    const originX = left[index] + k * x,
      originY = top[index] + k * y
    return {
      x: originX,
      y: originY,
      transform: 'translate(' + point(originX, originY) + ') scale(' + String(scale) + ')',
      at: (a: number, b: number) => point(originX + a * scale, originY + b * scale),
    }
  }
  const forest = stacked ? scene(0, 47, 25) : scene(0, 722, 64)
  const mountain = stacked ? scene(1, 10, 781) : scene(1, 112, 554)
  const bog = stacked ? scene(2, 48, 1408) : scene(2, 742, 1065)
  const f = forest.at,
    m = mountain.at,
    b = bog.at
  const right = width - 24 * k
  const edge = 28 * k
  const end = Math.max(552 * k, u + h0 + 43 * k)
  const lower = end + Math.max(506 * k, h1 + 115 * k)
  const approach = stacked
    ? `M${point(left[0] + 190 * k, 0)} C${point(left[0] + 190 * k, 63 * k)} ${f(66, 92)} ${f(80, 165)}`
    : `M${point(752 * k, 0)} C${point(752 * k, 63 * k)} ${point(704 * k, 95 * k)} ${point(759 * k, 153 * k)} C${point(780 * k, 176 * k)} ${f(72, 137)} ${f(80, 165)}`
  const start = approach + ` C${f(88, 193)} ${f(76, 218)} ${f(102, 240)}`
  const shore = `C${f(131, 263)} ${f(163, 276)} ${f(207, 286)} C${f(248, 294)} ${f(315, 289)} ${f(321, 310)} C${f(326, 331)} ${f(264, 344)} ${f(286, 368.8)}`
  const toMountain = stacked
    ? `C${f(298.15, 390.74)} ${point(left[0] + 48 * k, top[0] + 228 * k)} ${point(left[0] + 58 * k, top[0] + 274 * k)}
 C${point(left[0] + 70 * k, top[0] + 323 * k)} ${point(right - 6 * k, u - 71 * k)} ${point(right, u + 26 * k)}
 C${point(right - 5 * k, u + h0 * 0.5)} ${point(right - 21 * k, u + h0 - 91 * k)} ${point(right + 3 * k, u + h0 - 30 * k)}
 C${point(right + 15 * k, u + h0 + 17 * k)} ${m(430, -9)} ${m(326, 60)}`
    : `C${f(300, 408)} ${point(835 * k, end - 53 * k)} ${point(645 * k, end - 12 * k)} C${point(531 * k, end + 13 * k)} ${m(413, 8)} ${m(326, 60)}`
  const ridge = `C${m(245, 109)} ${m(150, 133)} ${m(93, 155)} C${m(64, 166)} ${m(55, 184)} ${m(55, 198)}
 C${m(55, 217)} ${m(114, 207)} ${m(154, 246)} C${m(192, 283)} ${m(174, 301)} ${m(154, 324)} C${m(145, 334)} ${m(139, 349)} ${m(148, 358)}`
  const toBog = stacked
    ? `C${m(176, 384)} ${point(edge - 9 * k, v - 73 * k)} ${point(edge, v + 14 * k)}
 C${point(edge + 15 * k, v + h1 * 0.4)} ${point(edge - 27 * k, v + h1 - 78 * k)} ${point(edge, v + h1 - 11 * k)}
 C${point(edge + 20 * k, v + h1 + 60 * k)} ${b(185, -38)} ${b(256, 58)} Q${b(298, 102)} ${b(310, 147)}`
    : `C${m(224, 418)} ${point(477 * k, lower - 24 * k)} ${point(700 * k, lower - 15 * k)} C${point(923 * k, lower - 6 * k)} ${b(287, 35)} ${b(310, 147)}`
  const planks = `C${b(312, 155)} ${b(314, 167)} ${b(320.46, 170.69)} C${b(330.2, 178.25)} ${b(355.85, 176.95)} ${b(355, 187.5)}
 L${b(349, 222)} L${b(268, 274.5)} L${b(207, 347)} Q${b(200, 357)} ${b(190.84375, 364.453125)}`
  const exit = stacked
    ? `C${point(left[2] + 129 * k, top[2] + 1623 * k)} ${point(left[2] + 15 * k, top[2] + 1607 * k)} ${point(left[2] + 42 * k, top[2] + 1681 * k)}
 C${point(left[2] + 67 * k, top[2] + 1748 * k)} ${point(right - 5 * k, z - 66 * k)} ${point(right, z + 23 * k)}
 C${point(right + 12 * k, z + 169 * k)} ${point(right - 25 * k, z + h2 - 130 * k)} ${point(right - 4 * k, z + h2 - 24 * k)}
 C${point(right + 14 * k, z + h2 + 63 * k)} ${point(width / 2 + 56 * k, height - 73 * k)} ${point(width / 2 + 13 * k, height)}`
    : `C${b(149, 398)} ${b(138, 426)} ${b(89, 441)} C${b(-19, 476)} ${point(716 * k, height - 56 * k)} ${point(719 * k, height)}`

  return {
    forest,
    mountain,
    bog,
    scale,
    start,
    middle: 'M' + f(286, 368.8) + toMountain,
    lower: 'M' + m(148, 358) + toBog,
    finish: 'M' + b(190.84375, 364.453125) + exit,
    walk: [start, shore, toMountain, ridge, toBog, planks, exit].join(' '),
  }
}
export type Route = ReturnType<typeof route>

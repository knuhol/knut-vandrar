import sylarnaSmall from './photos/sylarna-960.avif'
import sylarnaMedium from './photos/sylarna-1600.avif'
import sylarnaLarge from './photos/sylarna-2560.avif'
import sylarnaWide from './photos/sylarna-3840.avif'
import storeMosseSmall from './photos/store-mosse-960.avif'
import storeMosseMedium from './photos/store-mosse-1600.avif'
import storeMosseLarge from './photos/store-mosse-2560.avif'
import storeMosseWide from './photos/store-mosse-3840.avif'
import muddusfalletSmall from './photos/muddusfallet-960.avif'
import muddusfalletMedium from './photos/muddusfallet-1600.avif'
import muddusfalletLarge from './photos/muddusfallet-2560.avif'
import muddusfalletWide from './photos/muddusfallet-3840.avif'
import olovsjonSmall from './photos/olovsjon-960.avif'
import olovsjonMedium from './photos/olovsjon-1600.avif'
import olovsjonLarge from './photos/olovsjon-2560.avif'
import olovsjonWide from './photos/olovsjon-3840.avif'
import glaskogenSmall from './photos/glaskogen-960.avif'
import glaskogenMedium from './photos/glaskogen-1600.avif'
import glaskogenLarge from './photos/glaskogen-2560.avif'
import glaskogenWide from './photos/glaskogen-3840.avif'
import storUlvanSmall from './photos/stor-ulvan-960.avif'
import storUlvanMedium from './photos/stor-ulvan-1600.avif'
import storUlvanLarge from './photos/stor-ulvan-2560.avif'
import storUlvanWide from './photos/stor-ulvan-3840.avif'
import lungalvsmossenSmall from './photos/lungalvsmossen-960.avif'
import lungalvsmossenMedium from './photos/lungalvsmossen-1600.avif'
import lungalvsmossenLarge from './photos/lungalvsmossen-2560.avif'
import lungalvsmossenWide from './photos/lungalvsmossen-3840.avif'
import abiskoSmall from './photos/abisko-960.avif'
import abiskoMedium from './photos/abisko-1600.avif'
import abiskoLarge from './photos/abisko-2560.avif'
import abiskoWide from './photos/abisko-3840.avif'
import bruksledenSmall from './photos/bruksleden-960.avif'
import bruksledenMedium from './photos/bruksleden-1600.avif'
import bruksledenLarge from './photos/bruksleden-2560.avif'
import bruksledenWide from './photos/bruksleden-3840.avif'
import finnhamnSmall from './photos/finnhamn-960.avif'
import finnhamnMedium from './photos/finnhamn-1600.avif'
import finnhamnLarge from './photos/finnhamn-2560.avif'
import finnhamnWide from './photos/finnhamn-3840.avif'

// Resize each original directly with Lanczos, then use the cover AVIF encoder
// at qualities 62, 65, 68 and 76. Boost luminance detail before encoding.
// For each Gaussian radius/gain/limit (1.15/1.05/13, 6/0.48/27, 28/0.27/44),
// add gain × (luma − blur) / (1 + ((luma − blur) / limit)²) to all channels.
export const heroPhotos = [
  // Sylarna massif from the mountain station, Jämtland Mountains
  {
    sources: [sylarnaSmall, sylarnaMedium, sylarnaLarge, sylarnaWide],
    position: '56% 63%',
  },
  // Open bog, Store Mosse. Panorama crop (x, y, width, height) 180, 550, 5650, 3326.
  {
    sources: [storeMosseSmall, storeMosseMedium, storeMosseLarge, storeMosseWide],
    position: '13% 64%',
  },
  // Rainbow above Muddusfallet, Muddus
  {
    sources: [muddusfalletSmall, muddusfalletMedium, muddusfalletLarge, muddusfalletWide],
    position: '41% 37%',
  },
  // Sunset over Olovsjön, Bergslagsleden
  {
    sources: [olovsjonSmall, olovsjonMedium, olovsjonLarge, olovsjonWide],
    position: '55% 58%',
  },
  // Boardwalk near Övre Gla, Glaskogen
  {
    sources: [glaskogenSmall, glaskogenMedium, glaskogenLarge, glaskogenWide],
    position: '55% 83%',
  },
  // Evening light along Stor-Ulvån, Jämtland Mountains
  {
    sources: [storUlvanSmall, storUlvanMedium, storUlvanLarge, storUlvanWide],
    position: '44% 69%',
  },
  // Frozen pond by Järnsjöleden, Lungälvsmossen
  {
    sources: [lungalvsmossenSmall, lungalvsmossenMedium, lungalvsmossenLarge, lungalvsmossenWide],
    position: '45% 70%',
  },
  // Abiskoeatnu canyon, Abisko
  {
    sources: [abiskoSmall, abiskoMedium, abiskoLarge, abiskoWide],
    position: '54% 62%',
  },
  // Tent by Stora Abborrtjärn, Bruksleden
  {
    sources: [bruksledenSmall, bruksledenMedium, bruksledenLarge, bruksledenWide],
    position: '35% 65%',
  },
  // Channel at Finnhamn, Stockholm Archipelago Trail. Crop 0, 884, 4032, 2140.
  {
    sources: [finnhamnSmall, finnhamnMedium, finnhamnLarge, finnhamnWide],
    position: '51% 84%',
  },
]

export function shuffleHeroPhotos(
  order: readonly number[] = heroPhotos.map((_, index) => index),
  previous?: number,
) {
  const shuffled = [...order]
  for (let index = shuffled.length - 1; index > 0; index--) {
    const swap = Math.floor(Math.random() * (index + 1))
    const photo = shuffled[index]
    shuffled[index] = shuffled[swap]
    shuffled[swap] = photo
  }
  if (shuffled.length > 1 && shuffled[0] === previous) {
    const swap = 1 + Math.floor(Math.random() * (shuffled.length - 1))
    shuffled[0] = shuffled[swap]
    shuffled[swap] = previous
  }

  return shuffled
}

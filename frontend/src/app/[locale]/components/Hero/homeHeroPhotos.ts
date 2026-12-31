import sylarnaSmall from './photos/sylarna-960.avif'
import sylarnaMedium from './photos/sylarna-1600.avif'
import sylarnaLarge from './photos/sylarna-2560.avif'
import sylarnaWide from './photos/sylarna-3840.avif'
import ahkkaSmall from './photos/ahkka-960.avif'
import ahkkaMedium from './photos/ahkka-1600.avif'
import ahkkaLarge from './photos/ahkka-2560.avif'
import ahkkaWide from './photos/ahkka-3840.avif'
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
import vuojatadnoSmall from './photos/vuojatadno-960.avif'
import vuojatadnoMedium from './photos/vuojatadno-1600.avif'
import vuojatadnoLarge from './photos/vuojatadno-2560.avif'
import vuojatadnoWide from './photos/vuojatadno-3840.avif'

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
  // Áhkká massif across Lake Akkajaure
  {
    sources: [ahkkaSmall, ahkkaMedium, ahkkaLarge, ahkkaWide],
    position: '50% 97%',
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
  // Suspension bridge over Vuojatädno, Padjelanta
  {
    sources: [vuojatadnoSmall, vuojatadnoMedium, vuojatadnoLarge, vuojatadnoWide],
    position: '36% 78%',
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

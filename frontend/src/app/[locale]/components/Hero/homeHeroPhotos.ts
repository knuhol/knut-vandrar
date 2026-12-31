import sylarnaSmall from './photos/sylarna-960.avif'
import sylarnaMedium from './photos/sylarna-1600.avif'
import sylarnaLarge from './photos/sylarna-2560.avif'
import sylarnaWide from './photos/sylarna-3840.avif'
import treparksmotetSmall from './photos/treparksmotet-960.avif'
import treparksmotetMedium from './photos/treparksmotet-1600.avif'
import treparksmotetLarge from './photos/treparksmotet-2560.avif'
import treparksmotetWide from './photos/treparksmotet-3840.avif'
import muddusSmall from './photos/muddus-960.avif'
import muddusMedium from './photos/muddus-1600.avif'
import muddusLarge from './photos/muddus-2560.avif'
import muddusWide from './photos/muddus-3840.avif'
import bogesundSmall from './photos/bogesund-960.avif'
import bogesundMedium from './photos/bogesund-1600.avif'
import bogesundLarge from './photos/bogesund-2560.avif'
import bogesundWide from './photos/bogesund-3840.avif'
import glaskogenSmall from './photos/glaskogen-960.avif'
import glaskogenMedium from './photos/glaskogen-1600.avif'
import glaskogenLarge from './photos/glaskogen-2560.avif'
import glaskogenWide from './photos/glaskogen-3840.avif'
import storaJolpanSmall from './photos/stora-jolpan-960.avif'
import storaJolpanMedium from './photos/stora-jolpan-1600.avif'
import storaJolpanLarge from './photos/stora-jolpan-2560.avif'
import storaJolpanWide from './photos/stora-jolpan-3840.avif'
import storeMosseSmall from './photos/store-mosse-960.avif'
import storeMosseMedium from './photos/store-mosse-1600.avif'
import storeMosseLarge from './photos/store-mosse-2560.avif'
import storeMosseWide from './photos/store-mosse-3840.avif'
import abiskoSmall from './photos/abisko-960.avif'
import abiskoMedium from './photos/abisko-1600.avif'
import abiskoLarge from './photos/abisko-2560.avif'
import abiskoWide from './photos/abisko-3840.avif'
import lemmenjokiSmall from './photos/lemmenjoki-960.avif'
import lemmenjokiMedium from './photos/lemmenjoki-1600.avif'
import lemmenjokiLarge from './photos/lemmenjoki-2560.avif'
import lemmenjokiWide from './photos/lemmenjoki-3840.avif'
import fulufjalletSmall from './photos/fulufjallet-960.avif'
import fulufjalletMedium from './photos/fulufjallet-1600.avif'
import fulufjalletLarge from './photos/fulufjallet-2560.avif'
import fulufjalletWide from './photos/fulufjallet-3840.avif'

// Wide slides use the cover encoder on the original photos at 3840 px and AVIF quality 72.
// After resizing, apply Pillow UnsharpMask(1, 50, 3), limiting each channel change to ±8.
export const heroPhotos = [
  // Sylarna massif from the mountain station, Jämtland Mountains
  {
    sources: [sylarnaSmall, sylarnaMedium, sylarnaLarge, sylarnaWide],
    position: '56% 63%',
  },
  // Sjnjuvtjudisjåhkå near Treparksmötet, Padjelanta & Stora Sjöfallet
  {
    sources: [treparksmotetSmall, treparksmotetMedium, treparksmotetLarge, treparksmotetWide],
    position: 'center',
  },
  // Rámsojávrre at sunset, Muddus
  {
    sources: [muddusSmall, muddusMedium, muddusLarge, muddusWide],
    position: '58% 47%',
  },
  // Västerhaga lighthouse, Bogesundslandet
  {
    sources: [bogesundSmall, bogesundMedium, bogesundLarge, bogesundWide],
    position: '21% 32%',
  },
  // Boardwalk near Övre Gla, Glaskogen
  {
    sources: [glaskogenSmall, glaskogenMedium, glaskogenLarge, glaskogenWide],
    position: '55% 83%',
  },
  // Rocky cove on Stora Jolpan, Stockholm Archipelago Trail
  {
    sources: [storaJolpanSmall, storaJolpanMedium, storaJolpanLarge, storaJolpanWide],
    position: '34% 72%',
  },
  // Wetland footbridge, Store Mosse
  {
    sources: [storeMosseSmall, storeMosseMedium, storeMosseLarge, storeMosseWide],
    position: '66% 54%',
  },
  // Abiskoeatnu canyon, Abisko
  {
    sources: [abiskoSmall, abiskoMedium, abiskoLarge, abiskoWide],
    position: '54% 62%',
  },
  // Riverside forest path, Lemmenjoki
  {
    sources: [lemmenjokiSmall, lemmenjokiMedium, lemmenjokiLarge, lemmenjokiWide],
    position: '64% 49%',
  },
  // Njupeskär gorge, Fulufjället
  {
    sources: [fulufjalletSmall, fulufjalletMedium, fulufjalletLarge, fulufjalletWide],
    position: '52% 54%',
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

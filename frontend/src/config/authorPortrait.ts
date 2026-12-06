import { responsiveMedia } from './breakpoints'

export const authorPortrait = {
  src: '/knut.webp',
  fill: true,
  sizes: `${responsiveMedia.contentColumns} min(calc(50vw - 44px), 552px), 245px`,
} as const

export const homePortraitSizes = `${responsiveMedia.tablet} clamp(168px, 19vw, 218px), 114px`

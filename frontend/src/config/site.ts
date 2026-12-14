// Public identity, independent of the backend address and deployment environment.
export const siteIdentity = Object.freeze({
  name: 'Knut vandrar',
  alternateName: 'knutvandrar',
  productionUrl: 'https://knut.vandrar.se',
  author: 'Knut Holm',
  authorBirthDate: '1990-01-18',
  authorSwedenMoveDate: '2018-01-03',
  timeZone: 'Europe/Stockholm',
  profiles: {
    instagram: 'https://www.instagram.com/knutvandrar/',
    youtube: 'https://www.youtube.com/@knutvandrar',
    plotaroute: 'https://www.plotaroute.com/userprofile/596708',
  },
  sharingImage: { width: 1200, height: 630 },
})

const SOURCE_REPOSITORY = 'https://github.com/knuhol/knut-vandrar'
const sourceRevision = process.env.NEXT_PUBLIC_SOURCE_REVISION || ''
const hasSourceRevision = /^[0-9a-f]{40}$/.test(sourceRevision)

export const softwareLinks = Object.freeze({
  source: hasSourceRevision ? `${SOURCE_REPOSITORY}/tree/${sourceRevision}` : SOURCE_REPOSITORY,
  license: `${SOURCE_REPOSITORY}/blob/${hasSourceRevision ? sourceRevision : 'main'}/LICENSE`,
})

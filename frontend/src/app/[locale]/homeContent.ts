import type { CollectionHike } from '@/api/hikes'
import type { Film } from '@/config/featuredFilm'
import { sortHikeCollection } from '@/hiking/collection'

export const stories = [
  {
    article: '2025/bergslagsleden',
    id: 'f67adcd5-3311-4b61-81b0-4e27f286c93f',
    photo: '166accbf-a6f2-4656-b3f5-c6973579087f',
  },
  {
    article: '2026/sörmlandsleden',
    id: '7dc423ea-ea1b-4423-b4d3-afc3cf15eff7',
    photo: 'c7697a3e-0a4a-427e-b921-d7fc6c3169b8',
  },
  {
    article: '2025/fulufjället',
    id: '9e276061-d93c-42c1-af02-46550637dd7b',
    photo: 'f50c81d8-5605-4036-b5f1-bb749a179a13',
  },
] as const

export const notes = [
  { article: '2026/jämtland', id: '80a02d64-eecf-4285-8c54-a6e53d3b561f' },
  stories[1],
  { article: '2026/bruksleden', id: '8275df26-f78b-45bb-8638-afee0da03c7e' },
  { article: '2026/bergslagsleden', id: 'ccdc51f5-89d8-4eec-bb91-a97cb7813cb6' },
  { article: '2025/jämtlandstriangeln', id: 'c87d88b0-429a-4293-aad1-9fe157bcee61' },
  { article: '2021/syöte', id: '2134332f-122c-447a-816d-eb81c8beb1bd' },
  { article: '2018/bogesund', id: '432b1bdc-e94a-439c-a174-f1d1b2023f1b' },
] as const

export function publicRows(rows: CollectionHike[]) {
  return rows.filter(
    (row) => Object.is(row.published, true) && row.slug && /^[\p{L}\p{N}_-]+$/u.test(row.slug),
  )
}

export type Highlight = 'film' | 'plan' | 'latest' | 'pick' | 'locations' | 'hikes'

export function selectHighlights(rows: CollectionHike[], film: Film | null, hasPick: boolean) {
  const { planned, historical } = sortHikeCollection(rows)
  const plan = planned.at(0)
  const latest = historical.at(0)
  const filmId = film?.hikeId
  const known = filmId && rows.some((row) => row.id === filmId)
  const destination = hasPick ? 'pick' : 'locations'
  let pair: [Highlight, Highlight]
  if (film) {
    let second: Highlight = destination
    if (plan && plan.id !== filmId) {
      second = 'plan'
    } else if (known && latest && latest.id !== filmId) {
      second = 'latest'
    }
    pair = ['film', second]
  } else if (plan || latest) {
    pair = [destination, plan ? 'plan' : 'latest']
  } else {
    pair = hasPick ? ['pick', 'hikes'] : ['hikes', 'locations']
  }

  return { pair, plan, latest, historical }
}

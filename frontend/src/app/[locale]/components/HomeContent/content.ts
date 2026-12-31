import 'server-only'
import { randomInt } from 'node:crypto'
import { cookies } from 'next/headers'
import { editorial } from '../../editorial'
import { stories, notes } from '../../homeContent'
import { getHike, getPublicPhoto, type CollectionHike } from '@/api/hikes'
import type { Locale } from '@/i18n/routing'

// A collection row supplies the localized slug. Verify the destination as well:
// it may have disappeared or changed owners since the collection was read.
export async function homeEditorial(locale: Locale, historical: CollectionHike[]) {
  const copy = editorial[locale]
  const lookup = (id: string) => historical.find((row) => row.id === id)
  async function destination(id: string) {
    const row = lookup(id)
    if (!row) {
      return
    }
    const hike = await getHike(locale, row.slug, 'public').catch(() => undefined)
    if (
      hike?.published === true &&
      hike.id === id &&
      hike.translation.locale === locale &&
      hike.translation.slug === row.slug &&
      (hike.status === 'completed' || hike.status === 'aborted')
    ) {
      return row.slug
    }
  }
  async function story({ id, article, photo }: (typeof stories)[number], index: number) {
    const slug = await destination(id)
    if (!slug) {
      return
    }
    const image = await getPublicPhoto(id, photo, locale).catch(() => undefined)

    return { index, slug, ...copy.stories[article], image }
  }
  async function fieldNote() {
    const retained = (await cookies()).get('kv_note')?.value
    const eligible = notes.filter((note) => lookup(note.id))
    // Check only the chosen candidate. Retry another eligible candidate only on a fresh visit.
    while (eligible.length > 0) {
      const entry =
        retained === undefined
          ? eligible.splice(randomInt(eligible.length), 1)[0]
          : notes.find((_, index) => index === Number(retained))
      if (!entry) {
        break
      }
      const slug = await destination(entry.id)
      const index = notes.indexOf(entry)
      if (slug) {
        return { index, note: { slug, ...copy.notes[entry.article] } }
      }
      if (retained !== undefined) {
        break
      }
    }

    return { index: retained === undefined ? -1 : Number(retained), note: undefined }
  }
  const [rows, selection] = await Promise.all([
    Promise.all(stories.map((entry, index) => story(entry, index))),
    fieldNote(),
  ])

  return { rows: rows.filter((item) => item !== undefined), ...selection }
}

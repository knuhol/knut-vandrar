import { notFound } from 'next/navigation'

import { StaticPage } from '@/components/StaticPage/StaticPage'
import { PageKey } from '@/content/staticPages'
import { resolvePage, staticPageMetadata, type PageProps } from '@/content/pages'

const key = PageKey.CzechTranslationNotes

export async function generateMetadata({ params }: PageProps) {
  const { page } = await resolvePage(key, params)
  return staticPageMetadata(page)
}

export default async function TranslationNotesPage({ params }: PageProps) {
  const { page } = await resolvePage(key, params)
  if (page.content.type !== 'standard') {
    notFound()
  }

  return <StaticPage content={page.content} />
}

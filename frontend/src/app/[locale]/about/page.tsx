import { getTranslations } from 'next-intl/server'
import { notFound } from 'next/navigation'
import { connection } from 'next/server'
import {
  IconArrowUpRight,
  IconBrandInstagram,
  IconBrandYoutube,
  IconViewfinder,
} from '@tabler/icons-react'

import { AboutHero } from './components/AboutHero/AboutHero'
import { AboutTrailCallout } from './components/AboutTrailCallout/AboutTrailCallout'
import { Container } from '@/components/Container/Container'
import { Heading } from '@/components/Heading/Heading'
import { Markdown } from '@/components/Markdown/Markdown'
import { siteIdentity } from '@/config/site'
import { formatAuthorContent } from '@/content/author'
import { PageKey } from '@/content/staticPages'
import { resolvePage, staticPageMetadata, type PageProps } from '@/content/pages'
import { profileData } from '@/seo/structuredData'
import { StructuredData } from '@/components/StructuredData'
import { Signature } from '@/components/Signature/Signature'

export async function generateMetadata({ params }: PageProps) {
  const { page } = await resolvePage(PageKey.About, params)
  return staticPageMetadata(page)
}

export default async function AboutPage({ params }: PageProps) {
  const { page, locale } = await resolvePage(PageKey.About, params)
  if (page.content.type !== 'about') {
    notFound()
  }
  const content = page.content
  const site = await getTranslations({ locale, namespace: 'Site' })

  // Calculate age for each request so a deployment never freezes it at build time.
  await connection()
  const biography = formatAuthorContent(content.body_markdown, new Date())
  const profiles = [
    { key: 'instagram', href: siteIdentity.profiles.instagram, Icon: IconBrandInstagram },
    { key: 'youtube', href: siteIdentity.profiles.youtube, Icon: IconBrandYoutube },
    { key: 'plotaroute', href: siteIdentity.profiles.plotaroute, Icon: IconViewfinder },
  ] as const

  return (
    <article className="[overflow-anchor:none]">
      <StructuredData data={profileData(locale, content.title, content.introduction)} />
      <AboutHero
        eyebrow={content.eyebrow}
        title={content.title}
        introduction={content.introduction}
        portraitAlt={content.portrait_alt}
        caption={content.caption}
      />
      <Container>
        <div className="grid items-start gap-public-section-mobile py-public-section-mobile tablet:gap-10 tablet:py-section-block desktop:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] desktop:gap-20">
          <div className="min-w-0 max-w-reading">
            <Markdown>{biography}</Markdown>
            <div className="mt-6 ml-auto w-signature-signoff text-ink">
              <Signature variant="firstName" label={siteIdentity.author} />
            </div>
          </div>
          <aside className="rounded-lg bg-cream p-6 tablet:p-8" aria-labelledby="author-follow">
            <Heading as="h2" variant="subsection" id="author-follow">
              {content.aside_title}
            </Heading>
            <p className="mt-heading-copy text-muted">{content.aside_text}</p>
            <ul className="mt-copy-action space-y-4">
              {profiles.map(({ key, href, Icon }) => (
                <li key={key}>
                  <a href={href} className="flex items-center gap-3 font-semibold">
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-orange-soft text-forest">
                      <Icon className="size-6" aria-hidden="true" />
                    </span>
                    {site(`social.${key}`)}
                    <IconArrowUpRight className="ml-auto size-4 shrink-0" aria-hidden="true" />
                  </a>
                </li>
              ))}
            </ul>
          </aside>
        </div>
        <AboutTrailCallout
          title={content.cta_title}
          description={content.cta_text}
          action={content.cta}
        />
      </Container>
    </article>
  )
}

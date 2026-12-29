import { getTranslations } from 'next-intl/server'
import { notFound } from 'next/navigation'
import { connection } from 'next/server'
import {
  IconArrowUpRight,
  IconBrandInstagram,
  IconBrandYoutube,
  IconViewfinder,
} from '@tabler/icons-react'

import styles from './About.module.scss'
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
    <article className={styles.article}>
      <StructuredData data={profileData(locale, content.title, content.introduction)} />
      <AboutHero
        eyebrow={content.eyebrow}
        title={content.title}
        introduction={content.introduction}
        portraitAlt={content.portrait_alt}
        caption={content.caption}
      />
      <div className={styles.body}>
        <Container>
          <div className={styles.layout}>
            <div className={styles.biography}>
              <Markdown>{biography}</Markdown>
              <div className={styles.signature}>
                <Signature variant="firstName" label={siteIdentity.author} />
              </div>
            </div>
            <aside className={styles.follow} aria-labelledby="author-follow">
              <Heading as="h2" variant="subsection" id="author-follow">
                {content.aside_title}
              </Heading>
              <p className={styles.followCopy}>{content.aside_text}</p>
              <ul className={styles.profiles}>
                {profiles.map(({ key, href, Icon }) => (
                  <li key={key}>
                    <a href={href} className={styles.profileLink}>
                      <span className={styles.profileIcon}>
                        <Icon aria-hidden="true" />
                      </span>
                      {site(`social.${key}`)}
                      <IconArrowUpRight className={styles.externalIcon} aria-hidden="true" />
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
      </div>
    </article>
  )
}

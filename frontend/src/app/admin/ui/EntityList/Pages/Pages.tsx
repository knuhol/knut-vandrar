import { Stack, Typography } from '@mui/material'

import { LanguageIndicator } from '../../LanguageIndicator/LanguageIndicator'
import { DraftBadge } from '../../DraftBadge/DraftBadge'
import { DirectoryGroup, DirectoryLink, DirectoryRow } from '../DirectoryParts/DirectoryParts'
import styles from './Pages.module.scss'
import type { AdminListItem } from '@/admin/listings'
import { adminLocaleRank } from '@/admin/locales'
import messages from '@/admin/messages/en.json'
import { adminHref } from '@/admin/routes'
import { staticPages, type PageKey } from '@/content/staticPages'
import { getPathname } from '@/i18n/navigation'
import type { Locale } from '@/i18n/routing'

export function Pages({ items, descending }: { items: AdminListItem[]; descending: boolean }) {
  const pages = Map.groupBy(items, (item) => item.context as PageKey)
  for (const variants of pages.values()) {
    variants.sort((a, b) => adminLocaleRank(a.status) - adminLocaleRank(b.status))
  }
  const keys = [...pages.keys()].sort((a, b) => a.localeCompare(b, 'en') * (descending ? -1 : 1))

  return (
    <>
      {keys.map((key) => (
        <DirectoryGroup key={key} title={messages.entityList.pageNames[key] || key}>
          {pages.get(key)?.map((item) => {
            const locale = item.status as Locale
            const slug = getPathname({ locale, href: staticPages[key].href })

            return (
              <DirectoryRow key={item.id} layout="page">
                <Stack direction="row" spacing={0.75} className={styles.identity}>
                  <DirectoryLink
                    primary
                    href={adminHref('page-locales', item.id)}
                    leading={<LanguageIndicator locale={locale} />}
                  >
                    {item.title || messages.entityList.untitled}
                  </DirectoryLink>
                  {item.published === false && <DraftBadge />}
                </Stack>
                {slug && (
                  <Typography
                    component="code"
                    variant="listingMetadata"
                    color="text.secondary"
                    noWrap
                    className={styles.pageKey}
                  >
                    {slug}
                  </Typography>
                )}
              </DirectoryRow>
            )
          })}
        </DirectoryGroup>
      ))}
    </>
  )
}

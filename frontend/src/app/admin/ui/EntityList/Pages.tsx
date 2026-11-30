import { Box, Stack, Typography } from '@mui/material'

import { LanguageIndicator } from '../LanguageIndicator'
import { DraftBadge } from '../DraftBadge'
import { DirectoryGroup, DirectoryLink, DirectoryRow } from './DirectoryParts'
import type { AdminListItem } from '@/admin/listings'
import messages from '@/admin/messages/en.json'
import { adminHref } from '@/admin/routes'
import { staticPages, type PageKey } from '@/content/staticPages'
import { getPathname } from '@/i18n/navigation'
import { routing, type Locale } from '@/i18n/routing'

export function Pages({ items, descending }: { items: AdminListItem[]; descending: boolean }) {
  const pages = Map.groupBy(items, (item) => item.context as PageKey)
  for (const variants of pages.values()) {
    variants.sort(
      (a, b) =>
        routing.locales.indexOf(a.status as Locale) - routing.locales.indexOf(b.status as Locale),
    )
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
              <DirectoryRow
                key={item.id}
                columns={{ xs: 'minmax(0,1fr)', sm: '9em minmax(0,1.3fr) minmax(0,1fr)' }}
              >
                <Box sx={{ pl: { xs: 0.75, sm: 0 } }}>
                  <LanguageIndicator locale={locale} />
                </Box>
                <Stack direction="row" spacing={0.75} alignItems="center">
                  <DirectoryLink primary href={adminHref('page-locales', item.id)}>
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
                    sx={{ px: { xs: 0.75, sm: 0 }, fontFamily: 'monospace' }}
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

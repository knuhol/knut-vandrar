import { Paper, Stack, Typography } from '@mui/material'

import { DraftBadge } from '../DraftBadge'
import { DirectoryGroup, DirectoryLink } from './DirectoryParts'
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
        <DirectoryGroup key={key} title={messages.entityList.pageNames[key] || key} entity="page">
          {pages.get(key)?.map((item) => {
            const locale = item.status as Locale
            const slug = getPathname({ locale, href: staticPages[key].href })
            return (
              <Paper
                component="li"
                key={item.id}
                sx={{
                  display: 'grid',
                  gridTemplateColumns: { xs: '1fr', sm: '9em minmax(0,1.3fr) minmax(0,1fr)' },
                  alignItems: 'center',
                  gap: 0.5,
                  px: 1.5,
                  py: 0.75,
                }}
              >
                <Typography variant="subtitle1">
                  {messages.entityList.languages[locale] || locale}
                </Typography>
                <Stack direction="row" spacing={0.75} alignItems="center">
                  <DirectoryLink href={adminHref('page-locales', item.id)}>
                    {item.title || messages.entityList.untitled}
                  </DirectoryLink>
                  {item.published === false && <DraftBadge />}
                </Stack>
                {slug && (
                  <Typography variant="body2" color="text.secondary">
                    {slug}
                  </Typography>
                )}
              </Paper>
            )
          })}
        </DirectoryGroup>
      ))}
    </>
  )
}

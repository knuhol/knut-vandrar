'use client'

import * as DropdownMenu from '@radix-ui/react-dropdown-menu'
import { IconMenu2 } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { usePathname } from 'next/navigation'
import { useRef, useState } from 'react'

import type { ComponentProps } from 'react'

import { MenuItem } from '../MenuItem/MenuItem'
import { DropdownSurface } from '../DropdownSurface/DropdownSurface'
import type { UIComponentProps } from '../uiComponentProps'

import styles from './Navigation.module.scss'

import { trackHomeAction } from '@/analytics/umami'
import { Link } from '@/i18n/navigation'
import { routing, type Locale } from '@/i18n/routing'
import { loadOverviewGeometry } from '@/locations/overviewGeometry'
import { prefetchAuthorPortrait } from '@/navigation/prefetchAuthorPortrait'
import { openShortcutDestination } from '@/navigation/shortcutDestination'
import { useCharacterShortcutsEnabled } from '@/navigation/shortcutPreferences'
import { useDraftHikesShortcut } from '@/navigation/useDraftHikesShortcut'
import { useClickShortcut } from '@/navigation/usePageShortcut'
import { useRepeatedShortcut } from '@/navigation/useRepeatedShortcut'

function NavigationLink({
  label,
  menuLabel = false,
  ...props
}: UIComponentProps<ComponentProps<typeof Link>> & {
  label: string
  menuLabel?: boolean
}) {
  return <Link {...props}>{menuLabel ? <span data-menu-label="">{label}</span> : label}</Link>
}

export function Navigation({ locale }: UIComponentProps<{ locale: Locale }>) {
  const t = useTranslations('Site')
  const pathname = usePathname()
  const homeRouteActive = pathname === `/${locale}` || pathname === `/${locale}/`
  const homepageShortcutsEnabled = useCharacterShortcutsEnabled() && homeRouteActive
  const authorLink = useRef<HTMLAnchorElement>(null)
  const hikesLink = useClickShortcut<HTMLAnchorElement>('h', { enabled: homeRouteActive })
  useRepeatedShortcut(
    'a',
    (newTab) => {
      openShortcutDestination('/admin', newTab)
    },
    () => {
      if (homepageShortcutsEnabled) {
        authorLink.current?.click()
      }
    },
  )
  useDraftHikesShortcut(locale)

  const locationsPath = `/${locale}${routing.pathnames['/locations'][locale]}`
  const hikesPath = `/${locale}${routing.pathnames['/hikes'][locale]}`
  const hikeActive = pathname === hikesPath || pathname.startsWith(`${hikesPath}/`)
  const navigating = useRef(false)
  const [open, setOpen] = useState(false)
  const links = [
    {
      id: 'home',
      href: '/',
      label: t('home'),
      'aria-current': homeRouteActive ? 'page' : undefined,
    },
    {
      id: 'hikes',
      href: '/hikes',
      label: t('hikes'),
      'aria-keyshortcuts': homepageShortcutsEnabled ? 'H' : undefined,
      'aria-current': hikeActive ? 'page' : undefined,
    },
    {
      id: 'locations',
      href: '/locations',
      label: t('locations.title'),
      onNavigate: () => {
        if (pathname !== locationsPath) {
          void loadOverviewGeometry(locale).catch(() => undefined)
        }
      },
      'aria-current':
        pathname === locationsPath || pathname.startsWith(`${locationsPath}/`) ? 'page' : undefined,
    },
    {
      id: 'about',
      href: '/about',
      label: t('aboutMe'),
      onPointerEnter: prefetchAuthorPortrait,
      onFocus: prefetchAuthorPortrait,
      onClick: prefetchAuthorPortrait,
      'aria-keyshortcuts': homepageShortcutsEnabled ? 'A' : undefined,
      'aria-current':
        pathname === `/${locale}${routing.pathnames['/about'][locale]}` ? 'page' : undefined,
    },
  ] as const

  return (
    <>
      <nav className={styles.links} aria-label={t('navigation')}>
        {links.map(({ id, ...link }) => {
          let linkRef
          if (id === 'about') {
            linkRef = authorLink
          } else if (id === 'hikes') {
            linkRef = hikesLink
          }

          return (
            <NavigationLink data-home-action={'header_' + id} key={id} ref={linkRef} {...link} />
          )
        })}
      </nav>
      <DropdownMenu.Root
        open={open}
        onOpenChange={(value) => {
          setOpen(value)
          if (value) {
            trackHomeAction('header_menu', locale)
          }
        }}
      >
        <DropdownMenu.Trigger
          data-keyboard-focus-only=""
          className={styles.menuTrigger}
          aria-label={t('navigation')}
        >
          <IconMenu2 className={styles.menuIcon} aria-hidden="true" />
        </DropdownMenu.Trigger>
        <DropdownSurface
          align="end"
          sideOffset={10}
          onCloseAutoFocus={(event) => {
            if (navigating.current) {
              event.preventDefault()
            }
            navigating.current = false
          }}
        >
          {links.map(({ id, ...link }) => (
            <MenuItem key={id} asChild active={Boolean(link['aria-current'])}>
              <NavigationLink
                data-home-action={'menu_' + id}
                menuLabel
                {...link}
                onClick={() => {
                  if ('onClick' in link) {
                    link.onClick()
                  }
                  navigating.current = true
                  setOpen(false)
                }}
              />
            </MenuItem>
          ))}
        </DropdownSurface>
      </DropdownMenu.Root>
    </>
  )
}

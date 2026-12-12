import {
  IconArrowUpRight,
  IconBrandInstagram,
  IconBrandYoutube,
  IconViewfinder,
} from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import styles from './SocialLinks.module.scss'

import { siteIdentity } from '@/config/site'

const profileIcons = {
  instagram: IconBrandInstagram,
  youtube: IconBrandYoutube,
  plotaroute: IconViewfinder,
}

type Profile = keyof typeof profileIcons

export function SocialLinks({
  profiles,
  stackOnMobile = false,
}: {
  profiles: readonly Profile[]
  stackOnMobile?: boolean
}) {
  const t = useTranslations('Site')

  const links = (
    <ul className={stackOnMobile ? styles.stacked : styles.inline}>
      {profiles.map((profile) => {
        const Icon = profileIcons[profile]

        return (
          <li key={profile}>
            <a href={siteIdentity.profiles[profile]} className={styles.link}>
              <Icon className={styles.icon} aria-hidden="true" />
              {t(`social.${profile}`)}
              <IconArrowUpRight className={styles.arrow} aria-hidden="true" />
            </a>
          </li>
        )
      })}
    </ul>
  )

  return stackOnMobile ? <div className={styles.container}>{links}</div> : links
}

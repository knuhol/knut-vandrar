import Image from 'next/image'

import styles from './Flag.module.scss'

import type { Locale } from '@/i18n/routing'

export const languageCountries = { en: 'gb', sv: 'se', cs: 'cz' } as const satisfies Record<
  Locale,
  string
>

export function Flag({ country, label = '' }: { country: string; label?: string }) {
  return (
    <Image
      src={`/assets/flags/${country.toLowerCase()}.svg`}
      alt={label}
      width={1}
      height={1}
      className={styles.flag}
      unoptimized
      loading="eager"
    />
  )
}

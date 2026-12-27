import Image from 'next/image'
import { useTranslations } from 'next-intl'
import { Signature } from '@/components/Signature/Signature'
import { authorPortrait } from '@/config/authorPortrait'
import { Link } from '@/i18n/navigation'
import styles from '@/app/[locale]/hikes/[slug]/components/HikeArticle/HikeArticle.module.scss'

export function AuthorSignOff() {
  const t = useTranslations('Site')
  return (
    <Link
      href="/about"
      aria-label={t('aboutAuthor')}
      data-link-kind="author-sign-off"
      className={styles.link}
    >
      <Image className={styles.portrait} src={authorPortrait.src} alt="" width={30} height={30} />
      <span className={styles.signature}>
        <Signature variant="firstName" />
      </span>
    </Link>
  )
}

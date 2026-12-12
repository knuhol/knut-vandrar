import styles from './CollageHero.module.scss'

export function CollageArtwork({
  tone,
  beneathHeader = false,
}: {
  tone: 'green' | 'light'
  beneathHeader?: boolean
}) {
  return (
    <div
      aria-hidden="true"
      className={styles.artwork}
      data-tone={tone}
      data-beneath-header={beneathHeader || undefined}
    />
  )
}

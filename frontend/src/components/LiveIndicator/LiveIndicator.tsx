import styles from './LiveIndicator.module.scss'

export function LiveIndicator({ size = 'badge' }: { size?: 'badge' | 'map' }) {
  return <span aria-hidden="true" className={styles.dot} data-live-indicator={size} />
}

import { Flag } from '../Flag/Flag'
import styles from './PublicFlag.module.scss'

export function PublicFlag({ country }: { country: string }) {
  return (
    <span className={styles.flag}>
      <Flag country={country} />
    </span>
  )
}

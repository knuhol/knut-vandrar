import styles from './HomeContent.module.scss'

export function TrailWave() {
  return (
    <>
      <svg
        className={styles.wave}
        data-wave="wide"
        viewBox="0 0 1440 110"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <path d="M0 0H1440V82C1196 27 1187 99 870 51S535 73 323 48S136 78 0 96Z" fill="#dae2d1" />
        <path d="M0 0H1440V66C1080 1 1099 94 780 33S351 0 0 82Z" fill="#90a991" />
        <path d="M0 0H1440V58C1204 -1 1054 70 819 29S370 8 0 66Z" fill="#2f4f3e" />
        <path d="M0 0H1440V35C1202 -6 1098 48 805 16S406 6 0 43Z" fill="#192921" />
      </svg>
      <svg
        className={styles.wave}
        data-wave="stacked"
        viewBox="0 0 390 110"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <path d="M0 0H390V34Q308 26 266 42T145 33T0 60Z" fill="#dae2d1" />
        <path d="M0 0H390V28Q292 12 211 31T0 50Z" fill="#90a991" />
        <path d="M0 0H390V25Q295 8 185 21T0 41Z" fill="#2f4f3e" />
        <path d="M0 0H390V12Q311 3 186 14T0 28Z" fill="#192921" />
      </svg>
    </>
  )
}

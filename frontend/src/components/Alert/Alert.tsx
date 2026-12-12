import type { ReactNode } from 'react'
import {
  IconAlertCircle,
  IconAlertTriangle,
  IconCircleCheck,
  IconInfoCircle,
} from '@tabler/icons-react'
import styles from './Alert.module.scss'

const icons = {
  success: IconCircleCheck,
  info: IconInfoCircle,
  warning: IconAlertTriangle,
  error: IconAlertCircle,
}

export function Alert({
  tone,
  title,
  children,
  announcement,
}: {
  tone: keyof typeof icons
  title: string
  children?: ReactNode
  announcement?: 'polite' | 'assertive'
}) {
  const Icon = icons[tone]
  const role =
    announcement === 'assertive' ? 'alert' : announcement === 'polite' ? 'status' : undefined

  return (
    <div className={styles.alert} data-tone={tone}>
      <p className={styles.title} role={role}>
        <Icon className={styles.icon} aria-hidden="true" />
        {title}
      </p>
      {children}
    </div>
  )
}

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

  let role: 'alert' | 'status' | undefined
  if (announcement === 'assertive') {
    role = 'alert'
  } else if (announcement === 'polite') {
    role = 'status'
  }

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

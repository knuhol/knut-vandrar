import { Stack, Divider, Typography } from '@mui/material'
import { IconEye, IconPencil, IconLock, IconShieldLock } from '@tabler/icons-react'
import { grantKeys } from './access'
import styles from './ApiAccess.module.scss'
import messages from '@/admin/messages/en.json'

const copy = messages.apiAccess
const categories = [
  { name: copy.editable, items: copy.editableItems, Icon: IconPencil, color: styles.green },
  { name: copy.readOnly, items: copy.readItems, Icon: IconLock, color: styles.blue },
  { name: copy.adminOnly, items: copy.adminItems, Icon: IconShieldLock, color: styles.amber },
]

export function PermissionReference() {
  return (
    <Stack component="section" spacing={2} className={styles.reference}>
      <Divider />
      <Typography variant="h6" component="h2">
        {copy.reference}
      </Typography>
      <div className={styles.columns}>
        {grantKeys.map((key, index) => {
          const Icon = key === 'read_hikes' ? IconEye : IconPencil
          return (
            <div key={key}>
              <Typography variant="subtitle1" component="h3">
                <Icon size={18} className={styles.blue} />
                {copy[key]}
              </Typography>
              <Typography variant="body2">{copy.grantNotes[index]}</Typography>
            </div>
          )
        })}
      </div>
      <Divider />
      <Typography variant="h6" component="h2">
        {copy.scope}
      </Typography>
      <div className={styles.columns}>
        {categories.map(({ name, items, Icon, color }) => (
          <div key={name}>
            <Typography variant="subtitle1" component="h3">
              <Icon size={18} className={color} />
              {name}
            </Typography>
            <Typography component="ul" variant="body2">
              {items.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </Typography>
          </div>
        ))}
      </div>
    </Stack>
  )
}

import { Stack, Divider, Typography } from '@mui/material'
import { IconEye, IconPencil, IconLock, IconShieldLock } from '@tabler/icons-react'
import { grantKeys, type Grant } from './access'
import styles from './ApiAccess.module.scss'
import messages from '@/admin/messages/en.json'

const copy = messages.apiAccess
const categories = [
  { name: copy.editable, items: copy.editableItems, Icon: IconPencil, color: styles.green },
  { name: copy.readOnly, items: copy.readItems, Icon: IconLock, color: styles.blue },
  { name: copy.adminOnly, items: copy.adminItems, Icon: IconShieldLock, color: styles.amber },
]

export function PermissionLabel({ grant, heading = false }: { grant: Grant; heading?: boolean }) {
  const Icon = grant === 'read_hikes' ? IconEye : IconPencil

  return (
    <Typography
      component={heading ? 'h3' : 'li'}
      variant={heading ? 'subtitle1' : 'body1'}
      className={styles.permission}
    >
      <Icon aria-hidden size={18} className={styles.blue} />
      {copy[grant]}
    </Typography>
  )
}

export function PermissionReference() {
  return (
    <Stack component="section" spacing={2} className={styles.reference}>
      <Divider />
      <Typography variant="h6" component="h2">
        {copy.reference}
      </Typography>
      <div className={styles.columns}>
        {grantKeys.map((key, index) => (
          <div key={key}>
            <PermissionLabel grant={key} heading />
            <Typography variant="body2">{copy.grantNotes[index]}</Typography>
          </div>
        ))}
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
            <Typography component="ul">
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

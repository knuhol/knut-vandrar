import { Stack, Divider, Typography } from '@mui/material'
import { IconEye, IconPencil, IconLock, IconShieldLock } from '@tabler/icons-react'
import { grantGroups, type Grant } from './access'
import styles from './ApiAccess.module.scss'
import messages from '@/admin/messages/en.json'

const copy = messages.apiAccess
const categories = [
  { name: copy.editable, items: 'editable' as const, Icon: IconPencil, color: styles.green },
  { name: copy.readOnly, items: 'readOnly' as const, Icon: IconLock, color: styles.blue },
  { name: copy.adminOnly, items: 'adminOnly' as const, Icon: IconShieldLock, color: styles.amber },
]

export function PermissionLabel({ grant, heading = false }: { grant: Grant; heading?: boolean }) {
  const Icon = grant.startsWith('read_') ? IconEye : IconPencil

  return (
    <Typography
      component={heading ? 'h4' : 'li'}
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
      {(['hikes', 'locations'] as const).map((entity) => (
        <Stack key={entity} spacing={1}>
          <Divider />
          <Typography variant="subtitle1" component="h3">
            {copy[entity].title}
          </Typography>
          <div className={styles.groupGrants}>
            {grantGroups[entity].map((key) => (
              <PermissionLabel key={key} grant={key} heading />
            ))}
          </div>
          <div className={styles.columns}>
            {categories.map(({ name, items, Icon, color }) => (
              <div key={name}>
                <Typography variant="subtitle1" component="h4" className={styles.permission}>
                  <Icon aria-hidden size={18} className={color} />
                  {name}
                </Typography>
                <Typography component="ul">
                  {copy[entity][items].map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </Typography>
              </div>
            ))}
          </div>
        </Stack>
      ))}
      <Divider />
      <Stack spacing={0.5}>
        {copy.sharedRules.map((rule) => (
          <Typography key={rule} variant="body2" color="text.secondary">
            {rule}
          </Typography>
        ))}
      </Stack>
    </Stack>
  )
}

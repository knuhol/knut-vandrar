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
    <section className={styles.reference}>
      <h2>{copy.reference}</h2>
      <div className={styles.columns}>
        {grantKeys.map((key, index) => {
          const Icon = key === 'read_hikes' ? IconEye : IconPencil
          return (
            <div key={key}>
              <h3>
                <Icon size={18} className={styles.blue} />
                {copy[key]}
              </h3>
              <p>{copy.grantNotes[index]}</p>
            </div>
          )
        })}
      </div>
      <h2>{copy.scope}</h2>
      <div className={styles.columns}>
        {categories.map(({ name, items, Icon, color }) => (
          <div key={name}>
            <h3>
              <Icon size={18} className={color} />
              {name}
            </h3>
            <ul>
              {items.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  )
}

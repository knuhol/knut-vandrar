import { Alert, Stack, Typography } from '@mui/material'

import { RelationshipPanel } from '../../EntityList/Relations/Relations'
import { usageLink } from '../TagUsage/TagUsage'
import styles from './TagDeletion.module.scss'
import { ApiError } from '@/admin/client'
import { confirmAdmin } from '@/admin/confirm'
import messages from '@/admin/messages/en.json'
import { pluralCount } from '@/admin/plural'
import { scopeLabel, tagApi, type TagDeletionPreview } from '@/admin/tags'

const labels = messages.tags

export async function confirmTagDeletion(path: string, group: boolean) {
  async function ask(preview: TagDeletionPreview, changed: boolean): Promise<boolean> {
    const { name, members = [], assignments, signature } = preview
    const used = assignments.length

    let detail
    if (group) {
      detail = pluralCount(members.length, labels.deleteGroupDetail)
    } else if (used) {
      detail = pluralCount(used, labels.deleteUsed)
    } else {
      detail = labels.deleteUnused
    }

    const owners = new Map(assignments.map((owner) => [owner.entity + owner.id, usageLink(owner)]))
    const related = Map.groupBy(owners.values(), (owner) => owner.entity)
    const confirmed = await confirmAdmin(
      group ? 'deleteTagGroup' : 'deleteTag',
      detail,
      name,
      undefined,
      <Stack className={styles.confirmation}>
        {changed && <Alert severity="warning">{labels.deletionChanged}</Alert>}
        {group && preview.group && members.length > 0 && (
          <Typography variant="body2">{scopeLabel(preview.group.applies_to ?? null)}</Typography>
        )}
        {!group && preview.group && (
          <Typography variant="body2">
            {labels.deletionGroup.replace('{name}', preview.group.name)}
          </Typography>
        )}
        {members.length > 0 && (
          <RelationshipPanel
            padded
            links={members.map((tag) => ({ id: tag.id, entity: 'tag', name: tag.name }))}
          />
        )}
        {Array.from(related, ([entity, links]) => (
          <RelationshipPanel key={entity} padded links={links} />
        ))}
      </Stack>,
    )
    if (!confirmed) {
      return false
    }
    try {
      await tagApi(path, 'DELETE', { signature })
      return true
    } catch (error) {
      const detail = error instanceof ApiError && error.status === 409 ? error.detail : undefined
      if (!detail || typeof detail !== 'object' || Array.isArray(detail) || !detail.preview) {
        throw error
      }

      return ask(detail.preview as TagDeletionPreview, true)
    }
  }
  return ask(await tagApi<TagDeletionPreview>(path + '/deletion'), false)
}

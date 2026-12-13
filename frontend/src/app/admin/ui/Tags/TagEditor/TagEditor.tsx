import { useCallback, useRef, useState } from 'react'
import {
  Alert,
  Button,
  Checkbox,
  FormControlLabel,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from '@mui/material'
import { IconTag } from '@tabler/icons-react'
import { useAdminNavigate } from '../../useAdminNavigate'

import { useAdminDirty } from '../../useAdminDirty'
import { useExplicitFieldErrors, type FieldIssue } from '../../SectionSave'
import { EntityAction } from '../../EditorActions/EditorActions'
import { EntityHeader } from '../../EntityHeader/EntityHeader'
import { EditorFieldRow } from '../../EditorFieldRow/EditorFieldRow'
import {
  ManagedTranslationField,
  ManagedTranslationScope,
} from '../../ManagedTranslationField/ManagedTranslationField'
import { Panel, Panels } from '../../EditorPanels/EditorPanels'
import { PersistenceControls } from '../../PersistenceControls/PersistenceControls'
import { RelationshipPanel } from '../../EntityList/Relations/Relations'
import { RelationLink } from '../../EntityList/RelationshipLink'
import { IconPicker } from '../../IconPicker/IconPicker'
import { Applicability } from '../Applicability/Applicability'
import { TagUsageLinks, usageLink } from '../TagUsage/TagUsage'
import { confirmTagDeletion } from '../TagDeletion/TagDeletion'
import styles from './TagEditor.module.scss'
import { ApiError } from '@/admin/client'
import { saveFormShortcut } from '@/admin/shortcuts'
import { changes, fieldChange } from '@/admin/persistence'
import { captureSectionTranslations, type CaptureTargetEdits } from '@/admin/managedTranslations'
import { adminHref, tagGroupBreadcrumb } from '@/admin/routes'
import {
  scopeLabel,
  tagApi,
  type TagDefinition,
  type TagGroupSummary,
  type TagScope,
  type TagUsage,
} from '@/admin/tags'
import { pluralCount } from '@/admin/plural'
import { entityActionErrors, entityActionLabel } from '@/admin/entityActions'
import messages from '@/admin/messages/en.json'

const labels = messages.tags
const createTag = entityActionLabel('create', 'tag')
const NAME_FIELD = 'tag.name'

export type TagDetails = {
  english: { name: string }
  icon: string
  applies_to: TagScope
  group_id: string | null
  similarity_acknowledgment: string | null
}

export function editableTag(tag?: TagDefinition, group?: string): TagDetails {
  return {
    english: { name: tag?.name ?? '' },
    icon: tag?.icon ?? '',
    applies_to: tag?.applies_to ?? null,
    group_id: group ?? tag?.group_id ?? null,
    similarity_acknowledgment: null,
  }
}

export function useTagTranslations() {
  const editors = useRef(new Map<string, CaptureTargetEdits>())
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState(false)
  const register = useCallback((_field: string, capture: CaptureTargetEdits | null) => {
    if (capture) {
      editors.current.set(NAME_FIELD, capture)
    } else {
      editors.current.delete(NAME_FIELD)
    }
  }, [])
  const onDirty = useCallback((_field: string, value: boolean) => {
    setDirty(value)
  }, [])

  return { editors, dirty, busy, register, onDirty, onWrite: setBusy }
}

export function TagName({
  id,
  name,
  update,
  error,
  translations,
  path = 'name',
}: {
  id: string
  name: string
  update: (name: string) => void
  error?: string
  translations: ReturnType<typeof useTagTranslations>
  path?: string
}) {
  return (
    <Stack data-field={path}>
      <ManagedTranslationScope.Provider
        value={{
          id,
          onDirty: translations.onDirty,
          onWrite: translations.onWrite,
          register: translations.register,
        }}
      >
        <ManagedTranslationField
          id={id}
          field={NAME_FIELD}
          label={labels.name}
          long={false}
          maxLength={200}
          requiredLabel
          editor={{
            value: name,
            error: Boolean(error),
            helperText: error,
            slotProps: { htmlInput: { 'aria-label': labels.englishName, maxLength: 200 } },
            onChange: (event) => {
              update(event.target.value)
            },
          }}
        />
      </ManagedTranslationScope.Provider>
    </Stack>
  )
}

export type TagFailure = {
  message: string
  issues: FieldIssue[]
  affected: (TagUsage & { conflicting_tags?: string[] })[]
  matches: TagDefinition[]
  signature: string | null
  similar: boolean
  memberIndex?: number
}

export function tagFailure(error: unknown): TagFailure {
  const detail = error instanceof ApiError && Array.isArray(error.detail) ? error.detail[0] : null
  const extra = detail as {
    affected?: TagFailure['affected']
    matches?: TagDefinition[]
    code?: string
    signature?: string
    member_index?: number
  } | null

  return {
    message: error instanceof Error ? error.message : messages.saveFailed,
    issues: error instanceof ApiError && error.status === 422 ? error.issues : [],
    affected: extra?.affected ?? [],
    matches: extra?.matches ?? [],
    signature: extra?.signature ?? null,
    similar: extra?.code === 'similar_tags',
    memberIndex: extra?.member_index,
  }
}

export function tagFieldIssues(issue: TagFailure, memberIds: readonly string[] = []) {
  if (issue.similar || issue.affected.length > 0) {
    return []
  }
  return issue.issues.flatMap(({ path, message }) => {
    const field = path.at(-1)
    if (!field || !['name', 'icon', 'applies_to', 'group_id'].includes(field)) {
      return []
    }
    const position = path[0] === 'members' ? Number(path[1]) : issue.memberIndex
    const id = position === undefined ? undefined : memberIds[position]

    return id ? [{ path: ['members', id, field], message }] : [{ path: [field], message }]
  })
}

export function tagInputIssues(name: string, icon: string, prefix: string[] = []) {
  const issues: FieldIssue[] = []
  if (!name.trim()) {
    issues.push({ path: [...prefix, 'name'], message: labels.enterName })
  }
  if (!icon) {
    issues.push({ path: [...prefix, 'icon'], message: labels.chooseIcon })
  }

  return issues
}

export function TagValidation({
  issue,
  acknowledged = null,
  acknowledge,
  onReuse,
  useExistingLink = false,
}: {
  issue: TagFailure
  acknowledged?: string | null
  acknowledge: (signature: string | null) => void
  onReuse?: (tag: TagDefinition) => void
  useExistingLink?: boolean
}) {
  const tags = new Map(issue.matches.map((tag) => [tag.id, tag]))
  const affected = Map.groupBy(issue.affected, (owner) => owner.entity)

  return (
    <Alert severity={issue.similar ? 'warning' : 'error'}>
      <Stack className={styles.validation}>
        <Typography>{issue.message}</Typography>
        <RelationshipPanel
          padded
          links={issue.matches.map((tag) => ({ id: tag.id, entity: 'tag', name: tag.name }))}
          hasActions={useExistingLink || Boolean(onReuse)}
          renderLink={(link) => {
            const tag = tags.get(link.id)
            if (!tag) {
              return <RelationLink link={link} />
            }

            return (
              <Stack className={styles.issue} direction="row">
                <RelationLink
                  link={link}
                  metadata={[
                    tag.group_name,
                    scopeLabel(tag.applies_to),
                    pluralCount(tag.usage_count, labels.usageCount),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                />
                {useExistingLink && (
                  <Button size="small" className={styles.action} href={adminHref('tags', tag.id)}>
                    {labels.useExisting}
                  </Button>
                )}
                {onReuse && (
                  <Button
                    size="small"
                    className={styles.action}
                    onClick={() => {
                      onReuse(tag)
                    }}
                  >
                    {labels.useExisting}
                  </Button>
                )}
              </Stack>
            )
          }}
        />
        {Array.from(affected, ([entity, owners]) => {
          const metadata = new Map(
            owners.map((owner) => [owner.id, owner.conflicting_tags?.join(' · ')]),
          )
          return (
            <RelationshipPanel
              key={entity}
              padded
              links={owners.map((owner) => usageLink(owner))}
              renderLink={(link) => <RelationLink link={link} metadata={metadata.get(link.id)} />}
            />
          )
        })}
        {issue.similar && (
          <FormControlLabel
            label={labels.separateTag}
            control={
              <Checkbox
                checked={acknowledged === issue.signature}
                onChange={(_, checked) => {
                  acknowledge(checked ? issue.signature : null)
                }}
              />
            }
          />
        )}
      </Stack>
    </Alert>
  )
}

export function TagEditor({
  initial,
  groups,
  onDirtyChange,
}: {
  initial?: TagDefinition
  groups: TagGroupSummary[]
  onDirtyChange: (dirty: boolean) => void
}) {
  const navigate = useAdminNavigate()
  const [saved, setSaved] = useState(initial)
  const [draft, setDraft] = useState(() => editableTag(initial))
  const [failure, setFailure] = useState<TagFailure>()
  const [pending, setPending] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [deleteErrors, setDeleteErrors] = useState<string[]>([])
  const form = useRef<HTMLFormElement>(null)
  const validation = useExplicitFieldErrors(undefined, form)
  const translations = useTagTranslations()
  const group = groups.find((candidate) => candidate.id === draft.group_id)
  const savedGroup = saved?.group_id
    ? (groups.find((candidate) => candidate.id === saved.group_id) ??
      (saved.group_name ? { id: saved.group_id, name: saved.group_name } : undefined))
    : undefined
  const edits = changes(editableTag(saved), draft)
  const dirty = edits.length > 0 || translations.dirty
  useAdminDirty(onDirtyChange, dirty || pending || translations.busy)

  async function save() {
    if (pending) {
      return
    }
    const found = tagInputIssues(draft.english.name, draft.icon)
    if (draft.applies_to?.length === 0 && !group) {
      found.push({ path: ['applies_to'], message: labels.selectAtLeastOne })
    }
    validation.assign(found, true)
    setFailure(undefined)
    if (found.length > 0) {
      return
    }
    const plan = captureSectionTranslations(translations.editors.current.values())
    if (saved && edits.length === 0 && !plan.count) {
      return
    }
    setPending(true)
    setFailure(undefined)
    try {
      const translationChanges = await plan.prepare()
      const next = saved
        ? await tagApi<TagDefinition>('/' + saved.id, 'PATCH', {
            changes: edits,
            translation_changes: translationChanges,
          })
        : await tagApi<TagDefinition>('', 'POST', {
            ...draft,
            translation_changes: translationChanges,
          })
      plan.accept(next)
      setSaved(next)
      setDraft(editableTag(next))
      if (!saved) {
        onDirtyChange(false)
        navigate(adminHref('tags', next.id), { persisted: true })
      }
    } catch (error) {
      const issue = tagFailure(error)
      const found = tagFieldIssues(issue)
      validation.assign(found, true)
      if (found.length === 0 || issue.matches.length > 0) {
        setFailure(issue)
      }
    } finally {
      setPending(false)
    }
  }

  async function remove() {
    if (!saved || pending) {
      return
    }
    setPending(true)
    setDeleting(true)
    setDeleteErrors([])
    try {
      if (await confirmTagDeletion('/' + saved.id, false)) {
        onDirtyChange(false)
        navigate(adminHref('tags'), { persisted: true })
      }
    } catch (error) {
      setDeleteErrors(entityActionErrors(error, messages.deleteFailed))
    } finally {
      setPending(false)
      setDeleting(false)
    }
  }

  return (
    <Stack className={styles.editor}>
      <EntityHeader
        entity="tag"
        name={saved?.name ?? labels.newTag}
        breadcrumbName={saved?.name}
        breadcrumbAncestors={savedGroup ? [tagGroupBreadcrumb(savedGroup)] : undefined}
        dirty={dirty}
        actionErrors={deleteErrors}
        actionProgress={deleting ? messages.persistence.deleting : undefined}
        actions={
          saved && (
            <EntityAction
              variant="outlined"
              color="error"
              disabled={pending}
              onClick={() => {
                void remove()
              }}
            >
              {labels.deleteTag}
            </EntityAction>
          )
        }
        relationships={
          saved && (
            <TagUsageLinks path={'/' + saved.id} name={saved.name} count={saved.usage_count} />
          )
        }
      />
      <Panels
        align="start"
        columns={failure?.similar ? 'minmax(0, 2fr) minmax(0, 1fr)' : 'minmax(0, 1fr)'}
      >
        <Panel
          title={labels.tagDetails}
          entity="tag"
          icon={IconTag}
          dirty={dirty}
          formWidth="medium"
        >
          <Stack
            component="form"
            ref={form}
            noValidate
            onKeyDown={saveFormShortcut}
            aria-busy={pending}
            onSubmit={(event) => {
              event.preventDefault()
              void save()
            }}
          >
            <Stack className={styles.editor} inert={pending}>
              <TagName
                id={saved?.id ?? ''}
                translations={translations}
                name={draft.english.name}
                error={validation.issues.name}
                update={(name) => {
                  setDraft({ ...draft, english: { name }, similarity_acknowledgment: null })
                  validation.clear('name')
                  setFailure(undefined)
                }}
              />
              <IconPicker
                value={draft.icon}
                error={validation.issues.icon}
                onChange={(icon) => {
                  validation.clear('icon')
                  setDraft({ ...draft, icon })
                }}
              />
              <EditorFieldRow>
                <TextField
                  select
                  label={labels.group}
                  {...validation.field('group_id')}
                  {...fieldChange(draft.group_id, saved?.group_id ?? null)}
                  value={draft.group_id ?? ''}
                  onChange={(event) => {
                    validation.clear('group_id')
                    validation.clear('applies_to')
                    setDraft({
                      ...draft,
                      group_id: event.target.value || null,
                      applies_to: group?.applies_to ?? draft.applies_to,
                    })
                  }}
                >
                  <MenuItem value="">{labels.standalone}</MenuItem>
                  {groups.map((option) => (
                    <MenuItem key={option.id} value={option.id}>
                      {option.name}
                    </MenuItem>
                  ))}
                </TextField>
              </EditorFieldRow>
              <Applicability
                scope={group ? (group.applies_to ?? null) : draft.applies_to}
                inherited={group}
                onChange={(applies_to) => {
                  validation.clear('applies_to')
                  setDraft({ ...draft, applies_to })
                }}
                error={validation.issues.applies_to}
              />
              {failure && !failure.similar && (
                <TagValidation
                  issue={failure}
                  acknowledged={draft.similarity_acknowledgment}
                  acknowledge={(similarity_acknowledgment) => {
                    setDraft({ ...draft, similarity_acknowledgment })
                  }}
                />
              )}
            </Stack>
            <PersistenceControls
              automatic={false}
              persisted={Boolean(saved)}
              signature={dirty ? JSON.stringify(draft) : ''}
              pending={pending}
              blocked={translations.busy}
              invalid={validation.invalid}
              action={saved ? labels.saveDetails : createTag}
              mobileAction={saved ? undefined : createTag}
              onSave={save}
              submit
            />
          </Stack>
        </Panel>
        {failure?.similar && (
          <TagValidation
            issue={failure}
            acknowledged={draft.similarity_acknowledgment}
            useExistingLink
            acknowledge={(similarity_acknowledgment) => {
              setDraft({ ...draft, similarity_acknowledgment })
            }}
          />
        )}
      </Panels>
    </Stack>
  )
}

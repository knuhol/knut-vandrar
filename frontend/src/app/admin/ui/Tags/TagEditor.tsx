import { useCallback, useEffect, useRef, useState } from 'react'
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
import { Tag as TagIcon } from 'lucide-react'

import { EntityHeader } from '../EntityHeader'
import { EditorFieldRow } from '../EditorFieldRow'
import { ManagedTranslationField, ManagedTranslationScope } from '../ManagedTranslationField'
import { Panel, Panels } from '../EditorPanels'
import { PersistenceControls } from '../PersistenceControls'
import { RelationLink, RelationshipPanel } from '../EntityList/Relations'
import { IconPicker } from '../IconPicker'
import { Applicability } from './Applicability'
import { TagUsageLinks, usageLink } from './TagUsage'
import { ApiError } from '@/admin/client'
import { confirmAdmin } from '@/admin/confirm'
import { changes } from '@/admin/persistence'
import { captureSectionTranslations, type CaptureTargetEdits } from '@/admin/managedTranslations'
import { adminHref } from '@/admin/routes'
import {
  scopeLabel,
  tagApi,
  type TagDefinition,
  type TagGroup,
  type TagScope,
  type TagUsage,
} from '@/admin/tags'
import { pluralCount } from '@/admin/plural'
import messages from '@/admin/messages/en.json'

const labels = messages.tags
const nameField = 'tag.name'

export type TagDetails = {
  english: { name: string }
  icon: string
  applies_to: TagScope
  group_id: string | null
  acknowledged_matches: string[]
}

export function editableTag(tag?: TagDefinition, group?: string): TagDetails {
  return {
    english: { name: tag?.name ?? '' },
    icon: tag?.icon ?? '',
    applies_to: tag?.applies_to ?? null,
    group_id: group ?? tag?.group_id ?? null,
    acknowledged_matches: [],
  }
}

export function useTagTranslations() {
  const editors = useRef(new Map<string, CaptureTargetEdits>())
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState(false)
  const register = useCallback((_field: string, capture: CaptureTargetEdits | null) => {
    if (capture) {
      editors.current.set(nameField, capture)
    } else {
      editors.current.delete(nameField)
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
}: {
  id: string
  name: string
  update: (name: string) => void
  error?: string
  translations: ReturnType<typeof useTagTranslations>
}) {
  return (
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
        field={nameField}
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
  )
}

export type TagFailure = {
  message: string
  field?: string
  affected: (TagUsage & { conflicting_tags?: string[] })[]
  matches: TagDefinition[]
  similar: boolean
  memberIndex?: number
}

export function tagFailure(error: unknown): TagFailure {
  const detail = error instanceof ApiError && Array.isArray(error.detail) ? error.detail[0] : null
  const extra = detail as {
    affected?: TagFailure['affected']
    matches?: TagDefinition[]
    code?: string
    member_index?: number
  } | null
  return {
    message: error instanceof Error ? error.message : messages.saveFailed,
    field: error instanceof ApiError ? error.issues[0]?.path.at(-1) : undefined,
    affected: extra?.affected ?? [],
    matches: extra?.matches ?? [],
    similar: extra?.code === 'similar_tags',
    memberIndex: extra?.member_index,
  }
}

export function TagValidation({
  issue,
  acknowledged = [],
  acknowledge,
  onReuse,
  useExistingLink = false,
}: {
  issue: TagFailure
  acknowledged?: string[]
  acknowledge: (ids: string[]) => void
  onReuse?: (tag: TagDefinition) => void
  useExistingLink?: boolean
}) {
  return (
    <Alert severity={issue.similar ? 'warning' : 'error'}>
      <Stack gap={1}>
        <Typography>{issue.message}</Typography>
        {issue.matches.map((tag) => (
          <RelationshipPanel
            key={tag.id}
            padded
            links={[{ id: tag.id, entity: 'tag', name: tag.name }]}
          >
            <RelationLink
              link={{ id: tag.id, entity: 'tag', name: tag.name }}
              metadata={[
                tag.group_name,
                scopeLabel(tag.applies_to),
                pluralCount(tag.usage_count, labels.usageCount),
              ]
                .filter(Boolean)
                .join(' · ')}
            />
            {useExistingLink && (
              <Button size="small" href={adminHref('tags', tag.id)}>
                {labels.useExisting}
              </Button>
            )}
            {onReuse && (
              <Button
                size="small"
                onClick={() => {
                  onReuse(tag)
                }}
              >
                {labels.useExisting}
              </Button>
            )}
          </RelationshipPanel>
        ))}
        {issue.affected.map((owner) => (
          <RelationshipPanel key={owner.entity + owner.id} padded links={[usageLink(owner)]}>
            <RelationLink link={usageLink(owner)} />
            {owner.conflicting_tags && (
              <Typography variant="body2">{owner.conflicting_tags.join(' · ')}</Typography>
            )}
          </RelationshipPanel>
        ))}
        {issue.similar && (
          <FormControlLabel
            label={labels.separateTag}
            control={
              <Checkbox
                checked={issue.matches.every((tag) => acknowledged.includes(tag.id))}
                onChange={(_, checked) => {
                  acknowledge(checked ? issue.matches.map((tag) => tag.id) : [])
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
  groups: TagGroup[]
  onDirtyChange: (dirty: boolean) => void
}) {
  const [saved, setSaved] = useState(initial)
  const [draft, setDraft] = useState(() => editableTag(initial))
  const [failure, setFailure] = useState<TagFailure>()
  const [pending, setPending] = useState(false)
  const translations = useTagTranslations()
  const group = groups.find((candidate) => candidate.id === draft.group_id)
  const edits = changes(editableTag(saved), draft)
  const dirty = edits.length > 0 || translations.dirty
  useEffect(() => {
    onDirtyChange(dirty || pending || translations.busy)
    return () => {
      onDirtyChange(false)
    }
  }, [dirty, onDirtyChange, pending, translations.busy])

  async function save() {
    if (pending) {
      return
    }
    if (!draft.english.name.trim() || !draft.icon || (draft.applies_to?.length === 0 && !group)) {
      setFailure({
        message: !draft.english.name.trim()
          ? labels.enterName
          : !draft.icon
            ? labels.chooseIcon
            : labels.selectAtLeastOne,
        field: !draft.english.name.trim() ? 'name' : !draft.icon ? 'icon' : 'applies_to',
        affected: [],
        matches: [],
        similar: false,
      })
      return
    }
    const plan = captureSectionTranslations(translations.editors.current.values())
    if (saved && edits.length === 0 && !plan.count) {
      return
    }
    setPending(true)
    setFailure(undefined)
    try {
      const translation_changes = await plan.prepare()
      const next = saved
        ? await tagApi<TagDefinition>('/' + saved.id, 'PATCH', {
            changes: edits,
            translation_changes,
          })
        : await tagApi<TagDefinition>('', 'POST', { ...draft, translation_changes })
      plan.accept(next)
      setSaved(next)
      setDraft(editableTag(next))
      if (!saved) {
        onDirtyChange(false)
        window.location.assign(adminHref('tags', next.id))
      }
    } catch (error) {
      setFailure(tagFailure(error))
    } finally {
      setPending(false)
    }
  }

  async function remove() {
    if (!saved) {
      return
    }
    const detail = saved.usage_count
      ? pluralCount(saved.usage_count, labels.deleteUsed)
      : labels.deleteUnused
    if (
      !(await confirmAdmin(
        'deleteTag',
        detail,
        saved.name,
        undefined,
        <TagUsageLinks path={'/' + saved.id} name={saved.name} count={saved.usage_count} />,
      ))
    ) {
      return
    }
    setPending(true)
    try {
      await tagApi('/' + saved.id, 'DELETE')
      onDirtyChange(false)
      window.location.assign(adminHref('tags'))
    } catch (error) {
      setFailure(tagFailure(error))
      setPending(false)
    }
  }

  return (
    <Stack gap={1.5}>
      <EntityHeader
        entity="tag"
        name={saved?.name ?? labels.newTag}
        breadcrumbName={saved?.name}
        dirty={dirty}
        actions={
          saved && (
            <Button
              variant="outlined"
              color="error"
              disabled={pending}
              onClick={() => {
                void remove()
              }}
            >
              {labels.deleteTag}
            </Button>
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
          icon={TagIcon}
          dirty={dirty}
          formWidth="medium"
        >
          <Stack
            component="form"
            gap={1.5}
            noValidate
            aria-busy={pending}
            onSubmit={(event) => {
              event.preventDefault()
              void save()
            }}
          >
            <Stack gap={1.5} inert={pending}>
              <TagName
                id={saved?.id ?? ''}
                translations={translations}
                name={draft.english.name}
                error={failure?.field === 'name' && !failure.similar ? failure.message : undefined}
                update={(name) => {
                  setDraft({ ...draft, english: { name }, acknowledged_matches: [] })
                  setFailure(undefined)
                }}
              />
              <IconPicker
                value={draft.icon}
                error={failure?.field === 'icon' ? failure.message : undefined}
                onChange={(icon) => {
                  setDraft({ ...draft, icon })
                }}
              />
              <EditorFieldRow>
                <TextField
                  select
                  label={labels.group}
                  value={draft.group_id ?? ''}
                  onChange={(event) => {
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
                  setDraft({ ...draft, applies_to })
                }}
                error={failure?.field === 'applies_to' ? failure.message : undefined}
              />
              {failure && !failure.similar && (
                <TagValidation
                  issue={failure}
                  acknowledged={draft.acknowledged_matches}
                  acknowledge={(acknowledged_matches) => {
                    setDraft({ ...draft, acknowledged_matches })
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
              action={saved ? labels.saveDetails : labels.createTag}
              onSave={save}
              submit
            />
          </Stack>
        </Panel>
        {failure?.similar && (
          <TagValidation
            issue={failure}
            acknowledged={draft.acknowledged_matches}
            useExistingLink
            acknowledge={(acknowledged_matches) => {
              setDraft({ ...draft, acknowledged_matches })
            }}
          />
        )}
      </Panels>
    </Stack>
  )
}

import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { Box, Button, IconButton, Stack, TextField, Tooltip, Typography } from '@mui/material'
import {
  IconChevronRight,
  IconStack2,
  IconPencil,
  IconTag,
  IconUnlink,
  IconX,
} from '@tabler/icons-react'
import { useAdminNavigate } from '../useAdminNavigate'

import { EntityAction } from '../EditorActions'
import { EntityHeader } from '../EntityHeader'
import { useEditorRead } from '../useEditorRead'
import { ReadError } from '../ReadError'
import { useAdminDirty } from '../useAdminDirty'
import { useExplicitFieldErrors, type FieldIssue } from '../SectionSave'
import { EditorFieldRow } from '../EditorFieldRow'
import { Panel, PanelStack, Panels } from '../EditorPanels'
import { PersistenceControls } from '../PersistenceControls'
import { IconPicker } from '../IconPicker'
import { OrderedTable } from '../OrderedTable'
import { changedOrderIds } from '../orderChanges'
import { Applicability } from './Applicability'
import {
  TagName,
  TagValidation,
  editableTag,
  tagFailure,
  tagFieldIssues,
  tagInputIssues,
  useTagTranslations,
  type TagFailure,
} from './TagEditor'
import {
  groupMemberChanges,
  type Member,
  type MemberChange,
  type MemberEdits,
} from './tagGroupChanges'
import { TagUsageLinks } from './TagUsage'
import { TagSelector, useTagOptions, type TagChoice } from './TagSelector'
import { confirmTagDeletion } from './TagDeletion'
import { AdminSupportedIcon } from '@/icons/AdminSupportedIcon'
import { saveFormShortcut } from '@/admin/shortcuts'
import { captureSectionTranslations } from '@/admin/managedTranslations'
import { adminColor } from '@/admin/palette'
import { valuesEqual } from '@/admin/resources'
import { adminHref } from '@/admin/routes'
import {
  tagApi,
  type TagScope,
  type TagDefinition,
  type TagOption,
  type TagGroup,
  type MembershipAvailability,
} from '@/admin/tags'
import { pluralCount } from '@/admin/plural'
import { fieldChange } from '@/admin/persistence'
import { entityActionErrors, entityActionLabel } from '@/admin/entityActions'
import messages from '@/admin/messages/en.json'

const labels = messages.tags
const createGroup = entityActionLabel('create', 'group')
type TranslationPlan = ReturnType<typeof captureSectionTranslations>

function MemberFields({
  member,
  edit,
  issue,
  validation,
  reportTargets,
  change,
  onReuse,
}: {
  member: Member
  edit: MemberEdits
  issue?: TagFailure
  validation: ReturnType<typeof useExplicitFieldErrors>
  reportTargets: (id: string, plan: () => TranslationPlan, dirty: boolean, busy: boolean) => void
  change: (edit: MemberEdits) => void
  onReuse?: (tag: TagDefinition) => void
}) {
  const translations = useTagTranslations()
  useLayoutEffect(() => {
    reportTargets(
      member.id,
      () => captureSectionTranslations(translations.editors.current.values()),
      translations.dirty,
      translations.busy,
    )
  }, [member.id, reportTargets, translations.dirty, translations.busy, translations.editors])
  const prefix = 'members.' + member.id
  return (
    <Stack gap={1}>
      <TagName
        id={member.tag?.id ?? ''}
        name={edit.english.name}
        translations={translations}
        path={prefix + '.name'}
        error={validation.issues[prefix + '.name']}
        update={(name) => {
          validation.clear(prefix + '.name')
          change({ ...edit, english: { name }, similarity_acknowledgment: null })
        }}
      />
      <IconPicker
        value={edit.icon}
        fieldPath={prefix + '.icon'}
        error={validation.issues[prefix + '.icon']}
        onChange={(icon) => {
          validation.clear(prefix + '.icon')
          change({ ...edit, icon })
        }}
      />
      {issue?.matches.length ? (
        <TagValidation
          issue={issue}
          onReuse={onReuse}
          acknowledge={(similarity_acknowledgment) => {
            change({ ...edit, similarity_acknowledgment })
          }}
          acknowledged={edit.similarity_acknowledgment}
        />
      ) : null}
    </Stack>
  )
}

export function TagGroupEditor({
  initial,
  onDirtyChange,
}: {
  initial?: TagGroup
  onDirtyChange: (dirty: boolean) => void
}) {
  const navigate = useAdminNavigate()
  const [saved, setSaved] = useState(initial)
  const [name, setName] = useState(initial?.name ?? '')
  const [scope, setScope] = useState<TagScope>(initial?.applies_to ?? null)
  const [members, setMembers] = useState<Member[]>(
    () => initial?.members.map((tag) => ({ id: tag.id, tag })) ?? [],
  )
  const [editing, setEditing] = useState<string>()
  const [choosing, setChoosing] = useState(false)
  const [query, setQuery] = useState('')
  const [newMember, setNewMember] = useState<Member>()
  const existingAction = useRef<HTMLButtonElement>(null)
  const newAction = useRef<HTMLButtonElement>(null)
  const memberActions = useRef(new Map<string, HTMLButtonElement>())
  const [drafts, setDrafts] = useState<Partial<Record<string, MemberEdits>>>({})
  const [targetDirty, setTargetDirty] = useState<Partial<Record<string, boolean>>>({})
  const [targetBusy, setTargetBusy] = useState<Partial<Record<string, boolean>>>({})
  const [editorRevisions, setEditorRevisions] = useState<Partial<Record<string, number>>>({})
  const form = useRef<HTMLFormElement>(null)
  const validation = useExplicitFieldErrors(undefined, form)
  const captures = useRef(new Map<string, () => TranslationPlan>())
  const reportTargets = useCallback(
    (id: string, plan: () => TranslationPlan, dirty: boolean, busy: boolean) => {
      captures.current.set(id, plan)
      setTargetDirty((current) => (current[id] === dirty ? current : { ...current, [id]: dirty }))
      setTargetBusy((current) => (current[id] === busy ? current : { ...current, [id]: busy }))
    },
    [],
  )
  const [failed, setFailed] = useState<TagFailure>()
  const [pending, setPending] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [deleteErrors, setDeleteErrors] = useState<string[]>([])
  const [removed, setRemoved] = useState<Member[]>([])
  const ids = members.map(({ id }) => id)
  const memberIds = members.flatMap((member) => (member.tag ? [member.id] : [])).join(',')
  const options = useTagOptions(query, choosing)
  const candidateIds = options.items.map(({ id }) => id).join(',')
  const eligibilityContext = JSON.stringify({
    members: memberIds,
    applies_to: scope,
    candidates: candidateIds,
  })
  const readOptions = useCallback(
    async (signal: AbortSignal) => {
      const candidates = candidateIds.split(',')
      const requests = []
      for (let offset = 0; offset < candidates.length; offset += 100) {
        requests.push(
          tagApi<MembershipAvailability[]>(
            '/membership-options',
            'POST',
            {
              members: memberIds ? memberIds.split(',') : [],
              applies_to: scope,
              candidates: candidates.slice(offset, offset + 100),
            },
            signal,
          ),
        )
      }
      return { items: (await Promise.all(requests)).flat(), context: eligibilityContext }
    },
    [candidateIds, eligibilityContext, memberIds, scope],
  )
  const eligibility = useEditorRead(
    choosing && candidateIds && scope?.length !== 0 ? readOptions : undefined,
  )
  const newDraft = newMember && drafts[newMember.id]
  const hasNewDraft = Boolean(
    newMember && (newDraft?.english.name || newDraft?.icon || targetDirty[newMember.id]),
  )
  const pendingMembers = newMember && hasNewDraft ? [...members, newMember] : members
  const savedMembers = saved?.members ?? []
  const savedIds = savedMembers.map(({ id }) => id)
  const originalIndex = new Map(savedIds.map((id, index) => [id, index]))
  const detailsDirty = !valuesEqual(
    { name, scope },
    { name: saved?.name ?? '', scope: saved?.applies_to ?? null },
  )
  const memberChanges = groupMemberChanges(
    savedMembers,
    pendingMembers,
    drafts,
    targetDirty,
    labels.newTag,
  )
  const changedIds = new Set(memberChanges.map(({ id }) => id))
  const orderChangedIds = new Set([
    ...changedIds,
    ...changedOrderIds(saved?.members ?? [], members),
  ])
  const memberDirty = memberChanges.length > 0
  const translating = Object.values(targetBusy).some(Boolean)
  const dirty = detailsDirty || memberDirty

  useAdminDirty(onDirtyChange, dirty || pending || translating)

  function patch(id: string, edit: MemberEdits) {
    setDrafts((value) => ({ ...value, [id]: edit }))
    if (failed?.matches.length && drafts[id]?.english.name !== edit.english.name) {
      setFailed(undefined)
    }
  }

  function edit(member: Member) {
    setDrafts((current) =>
      current[member.id] ? current : { ...current, [member.id]: editableTag(member.tag) },
    )
    setEditing(member.id)
    setChoosing(false)
    setQuery('')
  }

  function restoreMember(member: Member) {
    setMembers((current) => {
      const index = originalIndex.get(member.id) ?? -1
      const next = current.findIndex((entry) => (originalIndex.get(entry.id) ?? -1) > index)
      if (next >= 0) {
        return current.toSpliced(next, 0, member)
      }
      const previous = current.findLastIndex((entry) => originalIndex.has(entry.id))
      return current.toSpliced(previous + 1, 0, member)
    })
    setRemoved((current) => current.filter(({ id }) => id !== member.id))
  }

  function append(tag: TagOption | TagDefinition) {
    const old = removed.find(({ id }) => id === tag.id)
    if (old) {
      restoreMember(old)
    } else {
      setMembers((current) => [
        ...current,
        { id: tag.id, tag: { ...tag, usage_count: tag.usage_count ?? 0 } },
      ])
    }
  }

  function removeMember(member: Member) {
    if (originalIndex.has(member.id)) {
      setRemoved((current) => [...current, member])
    } else {
      setDrafts((current) => ({ ...current, [member.id]: undefined }))
      setTargetDirty((current) => ({ ...current, [member.id]: false }))
      captures.current.delete(member.id)
    }
    setMembers((current) => current.filter(({ id }) => id !== member.id))
    if (newMember?.id === member.id) {
      setNewMember(undefined)
    }
    if (editing === member.id) {
      setEditing(undefined)
    }
    validation.clear('members.' + member.id)
  }

  function undoOrder() {
    const byId = new Map(members.map((member) => [member.id, member]))
    const original = savedIds.flatMap((id) => byId.get(id) ?? [])
    setMembers((current) => {
      let index = 0
      return current.map((member) => (originalIndex.has(member.id) ? original[index++] : member))
    })
  }

  function undoChange(change: MemberChange) {
    const member = pendingMembers.find(({ id }) => id === change.id)
    if (change.kind === 'removed') {
      const savedMember = removed.find(({ id }) => id === change.id)
      if (savedMember) {
        restoreMember(savedMember)
      }
    } else if (member && change.kind === 'edited') {
      setDrafts((current) => ({ ...current, [member.id]: editableTag(member.tag) }))
      setTargetDirty((current) => ({ ...current, [member.id]: false }))
      setEditorRevisions((current) => ({ ...current, [member.id]: (current[member.id] ?? 0) + 1 }))
      validation.clear('members.' + member.id)
    } else if (member) {
      removeMember(member)
    }
  }

  function beginNewMember() {
    const member = newMember ?? { id: crypto.randomUUID() }
    setNewMember(member)
    edit(member)
  }

  function closeMember() {
    setEditing(undefined)
    if (newMember && editing === newMember.id) {
      if (newDraft?.english.name.trim()) {
        setMembers((current) => [...current, newMember])
        setNewMember(undefined)
      } else if (!hasNewDraft) {
        setNewMember(undefined)
      }
      newAction.current?.focus()
    } else {
      memberActions.current.get(editing ?? '')?.focus()
    }
  }

  function closeSelection() {
    options.reset()
    setChoosing(false)
    setQuery('')
    existingAction.current?.focus()
  }

  const available = !eligibility.error && eligibility.data?.context === eligibilityContext
  const restricted = new Map(eligibility.data?.items.map((item) => [item.tag_id, item]))
  const choices = options.items.map<TagChoice>((tag) => {
    const blocked = restricted.get(tag.id)
    if (ids.includes(tag.id)) {
      return { tag, action: 'assigned' }
    }
    if (!available) {
      return {
        tag,
        action: 'unavailable',
        reason: scope?.length === 0 ? labels.selectAtLeastOne : undefined,
        pending: scope?.length !== 0 && eligibility.refreshing,
      }
    }
    if (blocked) {
      return {
        tag,
        action: 'unavailable',
        affected: blocked.affected,
        reason:
          blocked.reason === 'scope'
            ? labels.membershipScope
            : labels.membershipConflict.replace('{name}', blocked.conflicting_tag ?? ''),
      }
    }
    return { tag, action: tag.group_id ? 'move' : 'add' }
  })

  function showFieldIssues(issues: FieldIssue[]) {
    const first = issues.find(({ path }) => path[0] === 'members')
    const invalidMember = first && pendingMembers.find(({ id }) => id === first.path[1])
    if (invalidMember) {
      edit(invalidMember)
    }
    validation.assign(issues, true)
  }

  async function save() {
    if (pending || translating) {
      return
    }
    const issues: FieldIssue[] = []
    if (!name.trim()) {
      issues.push({ path: ['name'], message: labels.enterGroupName })
    }
    if (scope?.length === 0) {
      issues.push({ path: ['applies_to'], message: labels.selectAtLeastOne })
    }
    for (const member of pendingMembers) {
      const draft = drafts[member.id]
      if (!member.tag || draft) {
        issues.push(
          ...tagInputIssues(draft?.english.name ?? '', draft?.icon ?? '', ['members', member.id]),
        )
      }
    }
    showFieldIssues(issues)
    setFailed(undefined)
    if (issues.length > 0 || (saved && !dirty)) {
      return
    }
    setPending(true)
    setFailed(undefined)
    try {
      const plans = new Map<string, TranslationPlan>()
      const payload = await Promise.all(
        pendingMembers.map(async (member) => {
          const draft = drafts[member.id]
          const plan = captures.current.get(member.id)?.()
          if (plan) {
            plans.set(member.id, plan)
          }
          const translation_changes = plan ? await plan.prepare() : []
          return {
            id: member.tag?.id ?? null,
            ...(member.tag && { before_group: { group_id: member.tag.group_id } }),
            ...(draft && {
              ...(draft.english.name !== member.tag?.name && {
                english: draft.english,
                before_name: member.tag?.name,
              }),
              ...(draft.icon !== member.tag?.icon && {
                icon: draft.icon,
                before_icon: member.tag?.icon,
              }),
              similarity_acknowledgment: draft.similarity_acknowledgment,
            }),
            translation_changes,
          }
        }),
      )
      const next = await tagApi<TagGroup>(
        '/groups' + (saved ? '/' + saved.id : ''),
        saved ? 'PUT' : 'POST',
        {
          name,
          applies_to: scope,
          members: payload,
          expected_members: savedIds,
          ...(saved && { before: { name: saved.name, applies_to: saved.applies_to ?? null } }),
        },
      )
      next.members.forEach((tag, index) => {
        plans.get(pendingMembers[index].id)?.accept(tag)
      })
      setSaved(next)
      setName(next.name)
      setScope(next.applies_to ?? null)
      setMembers(next.members.map((tag) => ({ id: tag.id, tag })))
      setDrafts({})
      setNewMember(undefined)
      setEditing(undefined)
      setRemoved([])
      setChoosing(false)
      setQuery('')
      setTargetDirty({})
      setTargetBusy({})
      captures.current.clear()
      if (!saved) {
        onDirtyChange(false)
        navigate(adminHref('tags', 'groups', next.id), { persisted: true })
      }
    } catch (error) {
      const issue = tagFailure(error)
      const failedMember =
        issue.memberIndex === undefined ? undefined : pendingMembers.at(issue.memberIndex)
      if (failedMember) {
        edit(failedMember)
      }
      const issues = tagFieldIssues(
        issue,
        pendingMembers.map(({ id }) => id),
      )
      showFieldIssues(issues)
      if (issues.length === 0 || issue.matches.length > 0) {
        setFailed(issue)
      }
    } finally {
      setPending(false)
    }
  }

  async function removeGroup() {
    if (!saved || pending || translating) {
      return
    }
    setPending(true)
    setDeleting(true)
    setDeleteErrors([])
    try {
      if (await confirmTagDeletion('/groups/' + saved.id, true)) {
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

  function memberRow(member: Member) {
    const tagName = drafts[member.id]?.english.name || member.tag?.name || labels.newTag
    const narrow = '@container memberRow (max-width: 23rem)'
    return (
      <Box sx={{ container: 'memberRow / inline-size', minWidth: 0 }}>
        <Box
          sx={{
            display: 'grid',
            alignItems: 'center',
            columnGap: 1,
            minWidth: 0,
            gridTemplateColumns: '20px minmax(0, 1fr) 90px 104px',
            [narrow]: { gridTemplateColumns: '20px minmax(0, 1fr) 104px' },
          }}
        >
          <Box
            sx={{
              color: adminColor('entity', 'tag'),
              display: 'flex',
              [narrow]: { gridRow: '1 / 3' },
            }}
          >
            <AdminSupportedIcon
              icon={drafts[member.id]?.icon || member.tag?.icon || 'tag'}
              size={20}
            />
          </Box>
          <Typography variant="listingName" noWrap title={tagName} sx={{ pl: 0.25 }}>
            {tagName}
          </Typography>
          <Typography
            variant="listingMetadata"
            color="text.secondary"
            noWrap
            sx={{ [narrow]: { gridColumn: 2, gridRow: 2, pl: 0.25 } }}
          >
            {pluralCount(member.tag?.usage_count ?? 0, labels.usageCount)}
          </Typography>
          <Stack
            direction="row"
            gap={0.5}
            alignItems="center"
            sx={{ [narrow]: { gridColumn: 3, gridRow: '1 / 3' } }}
          >
            <Tooltip title={labels.inlineEdit}>
              <IconButton
                size="small"
                sx={{ width: 32, height: 36, borderRadius: 1, color: 'text.secondary' }}
                aria-label={labels.inlineEdit + ' ' + tagName}
                ref={(element) => {
                  if (element) {
                    memberActions.current.set(member.id, element)
                  } else {
                    memberActions.current.delete(member.id)
                  }
                }}
                onClick={() => {
                  edit(member)
                }}
              >
                <IconPencil size={18} />
              </IconButton>
            </Tooltip>
            <Tooltip title={labels.removeMember}>
              <IconButton
                size="small"
                sx={{ width: 32, height: 36, borderRadius: 1, color: 'text.secondary' }}
                aria-label={labels.removeMember + ' ' + tagName}
                onClick={() => {
                  removeMember(member)
                }}
              >
                <IconUnlink size={18} />
              </IconButton>
            </Tooltip>
            {member.tag && (
              <Tooltip title={labels.openTag}>
                <IconButton
                  component="a"
                  size="small"
                  sx={{ width: 32, height: 36, borderRadius: 1, color: 'text.secondary' }}
                  aria-label={labels.openTag + ' ' + tagName}
                  href={adminHref('tags', member.id)}
                >
                  <IconChevronRight size={18} />
                </IconButton>
              </Tooltip>
            )}
          </Stack>
        </Box>
      </Box>
    )
  }

  return (
    <Stack gap={1.5}>
      <EntityHeader
        entity="tag"
        name={saved?.name ?? labels.newGroup}
        breadcrumbName={saved?.name}
        dirty={dirty}
        actionErrors={deleteErrors}
        actionProgress={deleting ? messages.persistence.deleting : undefined}
        actions={
          saved && (
            <EntityAction
              variant="outlined"
              color="error"
              disabled={pending || translating}
              onClick={() => {
                void removeGroup()
              }}
            >
              {labels.deleteGroup}
            </EntityAction>
          )
        }
        relationships={
          saved && (
            <TagUsageLinks
              key={saved.members.map((tag) => tag.id).join(',')}
              path={'/groups/' + saved.id}
              name={saved.name}
              count={saved.members.reduce((total, tag) => total + tag.usage_count, 0)}
            />
          )
        }
      />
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
        <Box inert={pending || translating}>
          <PanelStack>
            <Panel
              title={labels.groupDetails}
              icon={IconStack2}
              entity="tag"
              formWidth="wide"
              dirty={detailsDirty}
            >
              <EditorFieldRow>
                <TextField
                  label={labels.name}
                  {...validation.field('name')}
                  {...fieldChange(name, saved?.name ?? '')}
                  value={name}
                  required
                  onChange={(event) => {
                    validation.clear('name')
                    setName(event.target.value)
                  }}
                  slotProps={{ htmlInput: { maxLength: 200 } }}
                />
              </EditorFieldRow>
              <Applicability
                scope={scope}
                error={validation.issues.applies_to}
                onChange={(next) => {
                  validation.clear('applies_to')
                  setScope(next)
                }}
              />
              <Typography variant="body2" color="text.secondary">
                {labels.groupHint}
              </Typography>
            </Panel>
            <Panel
              title={labels.membersTitle}
              dirty={memberDirty}
              icon={IconTag}
              entity="tag"
              headingActions={
                <Stack direction="row" flexWrap="wrap" gap={1}>
                  <Button
                    ref={existingAction}
                    variant="outlined"
                    aria-expanded={choosing}
                    onClick={() => {
                      if (choosing) {
                        closeSelection()
                      } else {
                        setChoosing(true)
                        setEditing(undefined)
                      }
                    }}
                  >
                    {labels.addExisting}
                  </Button>
                  <Button ref={newAction} variant="outlined" onClick={beginNewMember}>
                    {labels.newTag}
                  </Button>
                </Stack>
              }
            >
              <Panels align="start">
                <Stack gap={1}>
                  <OrderedTable
                    positions={false}
                    items={members}
                    onChange={setMembers}
                    changedIds={orderChangedIds}
                    render={memberRow}
                    itemName={(member) =>
                      drafts[member.id]?.english.name || member.tag?.name || labels.newTag
                    }
                  />
                  {memberDirty && (
                    <Stack gap={0.5} role="group" aria-label={labels.pendingChanges}>
                      <Stack direction="row" gap={1} alignItems="center" flexWrap="wrap">
                        <Typography variant="subtitle2">{labels.pendingChanges}</Typography>
                        {memberChanges.some(({ kind }) => kind === 'reordered') && (
                          <Button size="small" variant="text" onClick={undoOrder}>
                            {labels.undoOrder}
                          </Button>
                        )}
                      </Stack>
                      <Stack
                        component="ul"
                        gap={0.25}
                        sx={{
                          m: 0,
                          p: 0,
                          listStyle: 'none',
                          maxHeight: '15rem',
                          overflowY: 'auto',
                        }}
                      >
                        {memberChanges.map((change) => (
                          <Stack
                            component="li"
                            key={change.id + change.kind}
                            direction="row"
                            gap={1}
                            alignItems="center"
                            justifyContent="space-between"
                          >
                            <Typography variant="body2">
                              {labels.pendingMember[change.kind].replace('{name}', change.name)}
                            </Typography>
                            {change.kind !== 'reordered' && (
                              <Button
                                size="small"
                                variant="text"
                                aria-label={labels.undoChange.replace(
                                  '{change}',
                                  labels.pendingMember[change.kind].replace('{name}', change.name),
                                )}
                                onClick={() => {
                                  undoChange(change)
                                }}
                              >
                                {labels.undo}
                              </Button>
                            )}
                          </Stack>
                        ))}
                      </Stack>
                    </Stack>
                  )}
                </Stack>
                <Stack gap={1}>
                  {choosing && (
                    <Panel
                      inset
                      title={labels.addExistingTitle}
                      headingActions={
                        <IconButton
                          size="small"
                          aria-label={labels.closeSearch}
                          onClick={closeSelection}
                        >
                          <IconX size={17} />
                        </IconButton>
                      }
                    >
                      <TagSelector
                        choices={choices}
                        select={append}
                        onClose={closeSelection}
                        membership
                        query={query}
                        onQueryChange={setQuery}
                        options={options}
                      />
                      {eligibility.error && (
                        <ReadError message={eligibility.error} retry={eligibility.refresh} />
                      )}
                    </Panel>
                  )}
                  {[...members, ...removed, ...(newMember ? [newMember] : [])].flatMap((member) => {
                    const draft = drafts[member.id]
                    if (!draft) {
                      return []
                    }
                    return [
                      <Box key={member.id} hidden={editing !== member.id || choosing}>
                        <Panel
                          inset
                          dirty={changedIds.has(member.id)}
                          formWidth="medium"
                          title={member.tag ? labels.editMemberTitle : labels.newTag}
                          headingActions={
                            <IconButton
                              size="small"
                              aria-label={labels.closeMemberPanel}
                              onClick={closeMember}
                            >
                              <IconX size={17} />
                            </IconButton>
                          }
                        >
                          <MemberFields
                            member={member}
                            edit={draft}
                            key={editorRevisions[member.id] ?? 0}
                            issue={editing === member.id ? failed : undefined}
                            validation={validation}
                            reportTargets={reportTargets}
                            onReuse={
                              member.tag
                                ? undefined
                                : (tag) => {
                                    if (!members.some((item) => item.id === tag.id)) {
                                      append(tag)
                                    }
                                    setNewMember(undefined)
                                    setFailed(undefined)
                                    setEditing(undefined)
                                  }
                            }
                            change={(next) => {
                              patch(member.id, next)
                            }}
                          />
                        </Panel>
                      </Box>,
                    ]
                  })}
                </Stack>
              </Panels>
            </Panel>
          </PanelStack>
          {failed && failed.matches.length === 0 && (
            <TagValidation issue={failed} acknowledge={() => undefined} />
          )}
        </Box>
        <PersistenceControls
          automatic={false}
          persisted={Boolean(saved)}
          signature={
            dirty ? JSON.stringify([name, scope, ids, drafts, targetDirty, newMember?.id]) : ''
          }
          pending={pending}
          invalid={validation.invalid}
          blocked={translating}
          action={saved ? labels.saveGroup : createGroup}
          mobileAction={saved ? undefined : createGroup}
          onSave={save}
          submit
        />
      </Stack>
    </Stack>
  )
}

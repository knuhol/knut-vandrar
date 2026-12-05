import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  Alert,
  Box,
  Button,
  IconButton,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material'
import { ChevronRight, Layers, Pencil, Tag as TagIcon, Unlink, X } from 'lucide-react'

import { EntityHeader } from '../EntityHeader'
import { useEditorRead } from '../useEditorRead'
import { ReadError } from '../ReadError'
import { RelationshipPanel } from '../EntityList/Relations'
import { EditorFieldRow } from '../EditorFieldRow'
import { Panel, PanelStack, Panels } from '../EditorPanels'
import { PersistenceControls } from '../PersistenceControls'
import { IconPicker } from '../IconPicker'
import { Applicability } from './Applicability'
import {
  TagName,
  TagValidation,
  editableTag,
  tagFailure,
  useTagTranslations,
  type TagDetails,
  type TagFailure,
} from './TagEditor'
import { TagOrderList } from './TagOrderList'
import { TagUsageLinks } from './TagUsage'
import { matchTags, TagSelector, type TagChoice } from './TagSelector'
import { SupportedIcon } from '@/icons/SupportedIcon'
import { confirmAdmin } from '@/admin/confirm'
import { captureSectionTranslations } from '@/admin/managedTranslations'
import { adminColor } from '@/admin/palette'
import { adminHref } from '@/admin/routes'
import {
  tagApi,
  type TagScope,
  type TagDefinition,
  type TagGroup,
  type MembershipAvailability,
} from '@/admin/tags'
import { pluralCount } from '@/admin/plural'
import messages from '@/admin/messages/en.json'

const labels = messages.tags
type Member = { id: string; tag?: TagDefinition }
type NameEdits = Pick<TagDetails, 'english' | 'icon' | 'acknowledged_matches'>
type TranslationPlan = ReturnType<typeof captureSectionTranslations>

function MemberFields({
  member,
  edit,
  issue,
  reportTargets,
  change,
  onReuse,
}: {
  member: Member
  edit: NameEdits
  issue?: TagFailure
  reportTargets: (id: string, plan: () => TranslationPlan, dirty: boolean) => void
  change: (edit: NameEdits) => void
  onReuse?: (tag: TagDefinition) => void
}) {
  const translations = useTagTranslations()
  useLayoutEffect(() => {
    reportTargets(
      member.id,
      () => captureSectionTranslations(translations.editors.current.values()),
      translations.dirty,
    )
  }, [member.id, reportTargets, translations.dirty, translations.editors])
  return (
    <Stack gap={1}>
      <TagName
        id={member.tag?.id ?? ''}
        name={edit.english.name}
        translations={translations}
        error={issue?.field === 'name' && !issue.similar ? issue.message : undefined}
        update={(name) => {
          change({ ...edit, english: { name }, acknowledged_matches: [] })
        }}
      />
      <IconPicker
        value={edit.icon}
        onChange={(icon) => {
          change({ ...edit, icon })
        }}
      />
      {issue?.matches.length ? (
        <TagValidation
          issue={issue}
          onReuse={onReuse}
          acknowledge={(acknowledged_matches) => {
            change({ ...edit, acknowledged_matches })
          }}
          acknowledged={edit.acknowledged_matches}
        />
      ) : null}
    </Stack>
  )
}

export function TagGroupEditor({
  initial,
  tags,
  onDirtyChange,
}: {
  initial?: TagGroup
  tags: TagDefinition[]
  onDirtyChange: (dirty: boolean) => void
}) {
  const [saved, setSaved] = useState(initial)
  const [name, setName] = useState(initial?.name ?? '')
  const [scope, setScope] = useState<TagScope>(initial?.applies_to ?? null)
  const [members, setMembers] = useState<Member[]>(
    () => initial?.members.map((tag) => ({ id: tag.id, tag })) ?? [],
  )
  const [editing, setEditing] = useState<string>()
  const [choosing, setChoosing] = useState(false)
  const [query, setQuery] = useState('')
  const [searchLimit, setSearchLimit] = useState(20)
  const [newMember, setNewMember] = useState<Member>()
  const existingAction = useRef<HTMLButtonElement>(null)
  const newAction = useRef<HTMLButtonElement>(null)
  const memberActions = useRef(new Map<string, HTMLButtonElement>())
  const [drafts, setDrafts] = useState<Partial<Record<string, NameEdits>>>({})
  const [targetDirty, setTargetDirty] = useState<Partial<Record<string, boolean>>>({})
  const captures = useRef(new Map<string, () => TranslationPlan>())
  const reportTargets = useCallback((id: string, plan: () => TranslationPlan, dirty: boolean) => {
    captures.current.set(id, plan)
    setTargetDirty((current) => (current[id] === dirty ? current : { ...current, [id]: dirty }))
  }, [])
  const [failed, setFailed] = useState<TagFailure>()
  const [pending, setPending] = useState(false)
  const [removed, setRemoved] = useState<{ member: Member; index: number }[]>([])
  const ids = members.map(({ id }) => id)
  const memberIds = members.flatMap((member) => (member.tag ? [member.id] : [])).join(',')
  const candidateIds = matchTags(tags, query)
    .slice(0, searchLimit)
    .map(({ id }) => id)
    .join(',')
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
    newMember && (newDraft?.english.name.trim() || newDraft?.icon || targetDirty[newMember.id]),
  )
  const pendingMembers = newMember && hasNewDraft ? [...members, newMember] : members
  const savedIds = saved?.members.map((tag) => tag.id) ?? []
  const dirty =
    (saved?.name ?? '') !== name ||
    JSON.stringify(saved?.applies_to ?? null) !== JSON.stringify(scope) ||
    JSON.stringify(savedIds) !== JSON.stringify(ids) ||
    pendingMembers.some((member) => {
      const draft = drafts[member.id]
      return (
        targetDirty[member.id] ||
        Boolean(
          draft &&
          (!member.tag || draft.english.name !== member.tag.name || draft.icon !== member.tag.icon),
        )
      )
    })
  useEffect(() => {
    onDirtyChange(dirty || pending)
    return () => {
      onDirtyChange(false)
    }
  }, [dirty, onDirtyChange, pending])

  function patch(id: string, edit: NameEdits) {
    setDrafts((value) => ({ ...value, [id]: edit }))
    if (failed?.matches.length && edit.acknowledged_matches.length === 0) {
      setFailed(undefined)
    }
  }

  function edit(member: Member) {
    setDrafts((current) =>
      current[member.id] ? current : { ...current, [member.id]: editableTag(member.tag) },
    )
    setEditing(member.id)
    setChoosing(false)
  }

  function append(tag: TagDefinition) {
    const member = { id: tag.id, tag }
    setMembers([...members, member])
    setRemoved((current) => current.filter((entry) => entry.member.id !== member.id))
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
    setChoosing(false)
    setQuery('')
    existingAction.current?.focus()
  }

  const available = eligibility.data?.context === eligibilityContext
  const restricted = new Map(eligibility.data?.items.map((item) => [item.tag_id, item]))
  const choices = tags.map<TagChoice>((tag) => {
    const blocked = restricted.get(tag.id)
    if (ids.includes(tag.id)) {
      return { tag, action: 'assigned' }
    }
    if (!available) {
      return {
        tag,
        action: 'unavailable',
        reason: scope?.length === 0 ? labels.selectAtLeastOne : undefined,
        pending: scope?.length !== 0,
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

  async function save() {
    if (pending) {
      return
    }
    if (!name.trim() || scope?.length === 0) {
      setFailed(tagFailure(new Error(!name.trim() ? labels.enterName : labels.selectAtLeastOne)))
      return
    }
    if (saved && !dirty) {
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
              acknowledged_matches: draft.acknowledged_matches,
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
      setTargetDirty({})
      if (!saved) {
        onDirtyChange(false)
        window.location.assign(adminHref('tags', 'groups', next.id))
      }
    } catch (error) {
      const issue = tagFailure(error)
      const failedMember =
        issue.memberIndex === undefined ? undefined : pendingMembers.at(issue.memberIndex)
      if (failedMember) {
        edit(failedMember)
      }
      setFailed(issue)
    } finally {
      setPending(false)
    }
  }

  async function removeGroup() {
    if (
      !saved ||
      !(await confirmAdmin(
        'deleteTagGroup',
        pluralCount(saved.members.length, labels.deleteGroupDetail),
        saved.name,
        undefined,
        saved.members.length > 0 && (
          <RelationshipPanel
            padded
            links={saved.members
              .slice(0, 5)
              .map((tag) => ({ id: tag.id, entity: 'tag', name: tag.name }))}
          />
        ),
      ))
    ) {
      return
    }
    setPending(true)
    try {
      await tagApi('/groups/' + saved.id, 'DELETE')
      onDirtyChange(false)
      window.location.assign(adminHref('tags'))
    } catch (error) {
      setFailed(tagFailure(error))
      setPending(false)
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
            <SupportedIcon icon={drafts[member.id]?.icon || member.tag?.icon || 'tag'} size={20} />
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
                <Pencil size={18} />
              </IconButton>
            </Tooltip>
            <Tooltip title={labels.removeMember}>
              <IconButton
                size="small"
                sx={{ width: 32, height: 36, borderRadius: 1, color: 'text.secondary' }}
                aria-label={labels.removeMember + ' ' + tagName}
                onClick={() => {
                  setMembers(members.filter(({ id }) => id !== member.id))
                  if (editing === member.id) {
                    setEditing(undefined)
                  }
                  if (saved && member.tag?.group_id === saved.id) {
                    setRemoved((current) => [
                      ...current,
                      { member, index: members.indexOf(member) },
                    ])
                  }
                }}
              >
                <Unlink size={18} />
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
                  <ChevronRight size={18} />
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
        actions={
          saved && (
            <Button
              variant="outlined"
              color="error"
              disabled={pending}
              onClick={() => {
                void removeGroup()
              }}
            >
              {labels.deleteGroup}
            </Button>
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
        gap={1.5}
        noValidate
        aria-busy={pending}
        onSubmit={(event) => {
          event.preventDefault()
          void save()
        }}
      >
        <Box inert={pending}>
          <PanelStack>
            <Panel title={labels.groupDetails} icon={Layers} entity="tag" formWidth="wide">
              <EditorFieldRow>
                <TextField
                  label={labels.name}
                  value={name}
                  required
                  onChange={(event) => {
                    setName(event.target.value)
                  }}
                  slotProps={{ htmlInput: { maxLength: 200 } }}
                />
              </EditorFieldRow>
              <Applicability scope={scope} onChange={setScope} />
              <Typography variant="body2" color="text.secondary">
                {labels.groupHint}
              </Typography>
            </Panel>
            {Boolean(saved || members.length > 0) && (
              <Panel
                title={labels.membersTitle}
                icon={TagIcon}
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
                <Panels
                  align="start"
                  minWidth="52rem"
                  columns="minmax(0, min(43%, 29rem)) minmax(0, 38.25rem)"
                >
                  <Stack gap={1}>
                    <TagOrderList
                      positions={false}
                      items={members}
                      onChange={setMembers}
                      render={memberRow}
                      itemName={(member) =>
                        drafts[member.id]?.english.name || member.tag?.name || labels.newTag
                      }
                    />
                    {removed.map(({ member, index }) => (
                      <Alert
                        key={member.id}
                        severity="info"
                        action={
                          <Button
                            onClick={() => {
                              const next = [...members]
                              next.splice(index, 0, member)
                              setMembers(next)
                              setRemoved((current) =>
                                current.filter((entry) => entry.member.id !== member.id),
                              )
                            }}
                          >
                            {labels.undo}
                          </Button>
                        }
                      >
                        {labels.removedMember.replace('{name}', member.tag?.name ?? '')}
                      </Alert>
                    ))}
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
                            <X size={17} />
                          </IconButton>
                        }
                      >
                        <TagSelector
                          choices={choices}
                          select={append}
                          membership
                          query={query}
                          onQueryChange={(next, limit) => {
                            setQuery(next)
                            setSearchLimit(limit)
                          }}
                        />
                        {eligibility.error && (
                          <ReadError message={eligibility.error} retry={eligibility.refresh} />
                        )}
                      </Panel>
                    )}
                    {[
                      ...members,
                      ...removed.map(({ member }) => member),
                      ...(newMember ? [newMember] : []),
                    ].flatMap((member) => {
                      const draft = drafts[member.id]
                      if (!draft) {
                        return []
                      }
                      return [
                        <Box key={member.id} hidden={editing !== member.id || choosing}>
                          <Panel
                            inset
                            formWidth="medium"
                            title={member.tag ? labels.editMemberTitle : labels.newTag}
                            headingActions={
                              <IconButton
                                size="small"
                                aria-label={labels.closeMemberPanel}
                                onClick={closeMember}
                              >
                                <X size={17} />
                              </IconButton>
                            }
                          >
                            <MemberFields
                              member={member}
                              edit={draft}
                              issue={editing === member.id ? failed : undefined}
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
            )}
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
          action={saved ? labels.saveGroup : labels.createGroup}
          onSave={save}
          submit
        />
      </Stack>
    </Stack>
  )
}

import { Fragment } from 'react'
import { Typography } from '@mui/material'
import {
  Award,
  BookOpen,
  Camera,
  CalendarDays,
  Compass,
  Droplets,
  FileText,
  Fingerprint,
  ImageIcon,
  MapPin,
  Search,
  Signpost,
  Star,
  Tent,
  type LucideIcon,
} from 'lucide-react'

import { EditorFieldStack, EditorFormGroup } from './EditorFieldRow'
import type { FormWidth } from './adminFormLayout'
import { monthRowWidth } from './MonthField'
import { Panel, Panels, PanelStack } from './EditorPanels'
import type { FieldLayout } from './Fields'
import type { Identity } from '@/admin/entities'
import messages from '@/admin/messages/en.json'
import { fieldAt } from '@/admin/persistence'
import { valuesEqual, type Json } from '@/admin/resources'

const labels = messages.entityEditor

type PanelDefinition = {
  title: string
  icon: LucideIcon
  fields: string[]
  caption?: string
  width: FormWidth
  minContentWidth?: number
  splitAfter?: number
}
type PanelContent = PanelDefinition | { control: string }
type PanelRow = PanelContent[] | { panels: PanelContent[]; minWidth: string; columns: string }

function panelFields(panel: PanelContent) {
  return 'control' in panel ? [panel.control] : panel.fields
}

const layouts: Partial<Record<string, Partial<Record<string, PanelRow[]>>>> = {
  photos: {
    englishContent: [
      [{ title: labels.photoContent, width: 'full', icon: Camera, fields: ['alt', 'caption'] }],
    ],
  },
  achievements: {
    englishContent: [
      [
        {
          title: labels.achievementContent,
          width: 'wide',
          icon: BookOpen,
          fields: ['title', 'description'],
        },
      ],
    ],
    details: [
      [
        {
          title: labels.achievementDetails,
          width: 'medium',
          icon: Award,
          fields: ['hike_id', 'icon', 'sort_order'],
        },
      ],
    ],
  },
  'page-locales': {
    publication: [
      [
        {
          title: labels.pageIdentity,
          width: 'standard',
          icon: Fingerprint,
          fields: ['page_key', 'locale'],
        },
        {
          title: labels.searchVisibility,
          width: 'standard',
          icon: Search,
          fields: ['indexable'],
          caption: labels.indexableHint,
        },
      ],
    ],
    content: [
      {
        minWidth: '63rem',
        columns: 'minmax(0,.84fr) minmax(0,1.36fr)',
        panels: [
          {
            title: labels.introduction,
            icon: BookOpen,
            fields: ['eyebrow', 'title', 'introduction'],
            width: 'wide',
          },
          { title: labels.pageBody, icon: FileText, fields: ['body_markdown'], width: 'full' },
        ],
      },
      [
        {
          title: labels.portrait,
          width: 'wide',
          icon: ImageIcon,
          fields: ['portrait_alt', 'caption'],
        },
        {
          title: labels.aside,
          width: 'wide',
          icon: BookOpen,
          fields: ['aside_title', 'aside_text'],
        },
      ],
      [
        {
          title: labels.callToAction,
          width: 'wide',
          icon: Signpost,
          fields: ['cta_title', 'cta_text', 'cta'],
        },
      ],
    ],
  },
  locations: {
    englishContent: [
      [
        {
          title: labels.locationName,
          width: 'wide',
          icon: Fingerprint,
          fields: ['name'],
        },
        { control: 'tag_ids' },
      ],
      [
        {
          title: labels.visitorNotes,
          width: 'full',
          icon: BookOpen,
          fields: ['season_note', 'overnight_restrictions_note'],
        },
      ],
    ],
    geography: [
      [
        {
          title: labels.placeIdentity,
          width: 'standard',
          icon: MapPin,
          fields: ['kind', 'country_codes'],
        },
        {
          title: labels.mapCoverage,
          width: 'standard',
          icon: Compass,
          fields: ['discovery_bounds'],
        },
      ],
    ],
    trail: [
      [
        {
          title: labels.access,
          width: 'wide',
          icon: Signpost,
          fields: ['official_url'],
        },
      ],
    ],
    season: [
      [
        {
          title: labels.season,
          width: 'standard',
          minContentWidth: monthRowWidth,
          icon: CalendarDays,
          fields: ['hiking_months'],
        },
        {
          title: labels.sourceReview,
          width: 'medium',
          icon: Search,
          fields: ['information_checked_at'],
        },
      ],
    ],
    water: [
      [
        {
          title: labels.water,
          width: 'standard',
          icon: Droplets,
          fields: ['water_sources_status', 'water_sources'],
        },
      ],
    ],
    overnights: [
      [
        {
          title: labels.overnightOptions,
          width: 'standard',
          icon: Tent,
          fields: ['overnight_options_status', 'overnight_options'],
        },
        {
          title: labels.overnightRules,
          width: 'standard',
          icon: Signpost,
          fields: ['overnight_restrictions_status', 'overnight_restrictions'],
        },
      ],
    ],
    ratings: [
      [
        {
          title: labels.trailAssessment,
          width: 'standard',
          icon: Star,
          fields: [
            'facilities',
            'maintenance',
            'resupplies',
            'public_transport',
            'difficulty',
            'assessed_at',
          ],
          splitAfter: 5,
        },
      ],
    ],
  },
}

const nestedFields: Record<string, string> = {
  englishContent: 'english',
  content: 'content',
  ratings: 'ratings',
}

export function editorPanelLayout({
  resource,
  sectionId,
  entity,
  value,
  baseline,
  additionalFields,
}: {
  resource: string
  sectionId: string
  entity?: Identity
  value: Json
  baseline?: Json
  additionalFields?: Parameters<FieldLayout>[0]
}): FieldLayout | undefined {
  const panelRows = layouts[resource]?.[sectionId]
  if (!panelRows) {
    return
  }
  const knownFields = new Set(
    panelRows.flatMap((row) =>
      (Array.isArray(row) ? row : row.panels).flatMap((panel) => panelFields(panel)),
    ),
  )
  const parent = nestedFields[sectionId]
  return function renderPanels(controls) {
    const fields = { ...controls, ...additionalFields }
    const renderFields = (names: string[]) =>
      names.map((name) => <Fragment key={name}>{fields[name]}</Fragment>)
    const remainingFields = Object.keys(fields).filter((name) => !knownFields.has(name))
    return (
      <PanelStack>
        {panelRows.map((row) => {
          const layout = Array.isArray(row) ? undefined : row
          const definitions = Array.isArray(row) ? row : row.panels
          const panels = definitions.filter((panel) =>
            panelFields(panel).some((name) => Object.hasOwn(fields, name)),
          )
          const panelContent = panels.map((panel) => {
            if ('control' in panel) {
              return <Fragment key={panel.control}>{fields[panel.control]}</Fragment>
            }
            const { title, icon, fields: names, caption, width, splitAfter } = panel
            return (
              <Panel
                key={title}
                title={title}
                icon={icon}
                entity={entity}
                formWidth={splitAfter ? undefined : width}
                dirty={
                  baseline === undefined
                    ? undefined
                    : names.some((name) => {
                        const path = parent && !additionalFields?.[name] ? [parent, name] : [name]
                        return !valuesEqual(fieldAt(value, path), fieldAt(baseline, path))
                      })
                }
              >
                {caption && <Typography color="text.secondary">{caption}</Typography>}
                {splitAfter ? (
                  <Panels formWidths={[width, width]}>
                    <EditorFormGroup width={width}>
                      {renderFields(names.slice(0, splitAfter))}
                    </EditorFormGroup>
                    <EditorFormGroup width={width}>
                      {renderFields(names.slice(splitAfter))}
                    </EditorFormGroup>
                  </Panels>
                ) : (
                  renderFields(names)
                )}
              </Panel>
            )
          })
          const [left, right] = panels
          const definitionPair =
            panels.length === 2 && !('control' in left) && !('control' in right)
          return panels.length > 1 ? (
            <Panels
              key={panelFields(definitions[0])[0]}
              minWidth={layout?.minWidth}
              columns={layout?.columns}
              minContentWidths={
                definitionPair ? [left.minContentWidth, right.minContentWidth] : undefined
              }
              formWidths={!layout && definitionPair ? [left.width, right.width] : undefined}
            >
              {panelContent}
            </Panels>
          ) : (
            panelContent
          )
        })}
        {remainingFields.length > 0 && (
          <EditorFieldStack>{renderFields(remainingFields)}</EditorFieldStack>
        )}
      </PanelStack>
    )
  }
}

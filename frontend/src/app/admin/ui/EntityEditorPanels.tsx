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
  Globe,
  ImageIcon,
  MapPin,
  Mountain,
  Search,
  Signpost,
  Star,
  Tent,
  type LucideIcon,
} from 'lucide-react'

import { EditorFieldStack, type FormWidth } from './EditorFieldRow'
import { Panel, Panels } from './EditorPanels'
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
  width?: FormWidth
}
type PanelRow = PanelDefinition[]

const layouts: Partial<Record<string, Partial<Record<string, PanelRow[]>>>> = {
  photos: {
    englishContent: [[{ title: labels.photoContent, icon: Camera, fields: ['alt', 'caption'] }]],
  },
  achievements: {
    englishContent: [
      [{ title: labels.achievementContent, icon: BookOpen, fields: ['title', 'description'] }],
    ],
    details: [
      [
        {
          title: labels.achievementDetails,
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
          icon: Fingerprint,
          fields: ['page_key', 'locale'],
        },
        {
          title: labels.searchVisibility,
          icon: Search,
          fields: ['indexable'],
          caption: labels.indexableHint,
        },
      ],
    ],
    content: [
      [
        {
          title: labels.introduction,
          icon: BookOpen,
          fields: ['eyebrow', 'title', 'introduction'],
          width: 'wide',
        },
        { title: labels.pageBody, icon: FileText, fields: ['body_markdown'], width: 'full' },
      ],
      [
        { title: labels.portrait, icon: ImageIcon, fields: ['portrait_alt', 'caption'] },
        { title: labels.aside, icon: BookOpen, fields: ['aside_title', 'aside_text'] },
      ],
      [{ title: labels.callToAction, icon: Signpost, fields: ['cta_title', 'cta_text', 'cta'] }],
    ],
  },
  locations: {
    englishContent: [
      [
        { title: labels.locationName, icon: Fingerprint, fields: ['name'] },
        {
          title: labels.visitorNotes,
          icon: BookOpen,
          fields: ['season_note', 'overnight_restrictions_note'],
        },
      ],
    ],
    geography: [
      [
        {
          title: labels.placeIdentity,
          icon: MapPin,
          fields: ['kind', 'country_codes', 'region_ids'],
        },
        {
          title: labels.mapCoverage,
          icon: Compass,
          fields: ['arctic_circle_position', 'discovery_bounds'],
        },
      ],
    ],
    trail: [
      [
        {
          title: labels.routeCharacter,
          icon: Mountain,
          fields: ['waymarking', 'is_loop', 'terrains'],
        },
        {
          title: labels.access,
          icon: Signpost,
          fields: ['official_url', 'is_national_park', 'boat_connection_required'],
        },
      ],
    ],
    season: [
      [
        { title: labels.season, icon: CalendarDays, fields: ['hiking_months'] },
        { title: labels.sourceReview, icon: Search, fields: ['information_checked_at'] },
      ],
    ],
    water: [
      [{ title: labels.water, icon: Droplets, fields: ['water_sources_status', 'water_sources'] }],
    ],
    overnights: [
      [
        {
          title: labels.overnightOptions,
          icon: Tent,
          fields: ['overnight_options_status', 'overnight_options'],
        },
        {
          title: labels.overnightRules,
          icon: Signpost,
          fields: ['overnight_restrictions_status', 'overnight_restrictions'],
        },
      ],
    ],
    ratings: [
      [
        {
          title: labels.services,
          icon: Star,
          fields: ['facilities', 'maintenance', 'resupplies', 'public_transport'],
        },
        { title: labels.difficulty, icon: Mountain, fields: ['difficulty', 'assessed_at'] },
      ],
    ],
  },
  regions: {
    englishContent: [
      [
        {
          title: labels.regionIdentity,
          icon: Globe,
          fields: ['name'],
          caption: labels.membershipHint,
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
}: {
  resource: string
  sectionId: string
  entity?: Identity
  value: Json
  baseline?: Json
}): FieldLayout | undefined {
  const panelRows = layouts[resource]?.[sectionId]
  if (!panelRows) {
    return
  }
  const knownFields = new Set(panelRows.flatMap((row) => row.flatMap((panel) => panel.fields)))
  const parent = nestedFields[sectionId]
  return function renderPanels(fields) {
    return (
      <EditorFieldStack>
        {panelRows.map((row, rowIndex) => {
          const panels = row.filter(({ fields: names }) =>
            names.some((name) => Object.hasOwn(fields, name)),
          )
          const panelContent = panels.map(({ title, icon, fields: names, caption, width }) => (
            <Panel
              key={title}
              title={title}
              icon={icon}
              entity={entity}
              accentHeading
              formWidth={width}
              dirty={
                baseline === undefined
                  ? undefined
                  : names.some((name) => {
                      const path = parent ? [parent, name] : [name]
                      return !valuesEqual(fieldAt(value, path), fieldAt(baseline, path))
                    })
              }
            >
              {caption && <Typography color="text.secondary">{caption}</Typography>}
              {names.map((name) => (
                <Fragment key={name}>{fields[name]}</Fragment>
              ))}
            </Panel>
          ))
          const primaryWriting = sectionId === 'content' && rowIndex === 0
          return panels.length > 1 ? (
            <Panels
              key={row[0].title}
              minWidth={primaryWriting ? '63rem' : undefined}
              columns={primaryWriting ? 'minmax(0,.84fr) minmax(0,1.36fr)' : undefined}
            >
              {panelContent}
            </Panels>
          ) : (
            panelContent
          )
        })}
        {Object.entries(fields)
          .filter(([name]) => !knownFields.has(name))
          .map(([name, control]) => (
            <Fragment key={name}>{control}</Fragment>
          ))}
      </EditorFieldStack>
    )
  }
}

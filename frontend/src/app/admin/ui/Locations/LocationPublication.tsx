import { Stack, Typography } from '@mui/material'
import { EditorCheckbox } from '../EditorCheckbox/EditorCheckbox'
import { api, ApiError } from '@/admin/client'
import { confirmAdmin } from '@/admin/confirm'
import messages from '@/admin/messages/en.json'

type Options = {
  name: string
  published: boolean
  revision: string
  hikes: { id: string; name: string }[]
}

const copy = messages.entityEditor

export async function confirmLocationPublication(id: string, published: boolean) {
  const options = (await api(`locations/${id}/publication`)) as Options
  if (options.published !== published) {
    throw new ApiError(copy.locationChanged, 412)
  }
  const { hikes, name, revision } = options
  const selected = new Set<string>()
  let detail
  let content
  if (published) {
    detail = (hikes.length > 0 ? copy.locationDraftDetail : copy.locationDraftOnly).replace(
      '{name}',
      name,
    )
    if (hikes.length > 0) {
      content = (
        <Typography component="ul" variant="body2" color="text.secondary">
          {hikes.map((hike) => (
            <li key={hike.id}>{hike.name}</li>
          ))}
        </Typography>
      )
    }
  } else if (hikes.length > 0) {
    detail = copy.locationPublishLinked
    content = (
      <Stack>
        {hikes.map((hike) => (
          <EditorCheckbox
            key={hike.id}
            label={hike.name}
            onChange={(_, checked) => {
              if (checked) {
                selected.add(hike.id)
              } else {
                selected.delete(hike.id)
              }
            }}
          />
        ))}
      </Stack>
    )
  } else {
    detail = copy.locationPublishOnly.replace('{name}', name)
  }
  const confirmed = await confirmAdmin(
    published ? 'draftLocation' : 'publishLocation',
    detail,
    undefined,
    undefined,
    content,
  )
  if (!confirmed) {
    return null
  }

  return {
    published: !published,
    revision,
    hike_ids: published ? hikes.map((hike) => hike.id) : [...selected],
  }
}

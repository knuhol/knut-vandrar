import { act, render, screen } from '@testing-library/react'

import { api } from '@/admin/client'
import { EditorRelationships } from '@/app/admin/ui/EditorRelationships/EditorRelationships'

jest.mock('@/admin/client')

function header(template: string | null) {
  return (
    <EditorRelationships
      resource="hikes"
      saved={{ id: 'hike-id', track_collection_id: template }}
    />
  )
}

test('a replaced template disappears from the hike header even when its other relationships remain', async () => {
  const request = jest.mocked(api)
  const trail = { id: 'trail-id', name: 'Bergslagsleden', entity: 'trail', role: 'location' }
  const oldTemplate = {
    id: 'old-template',
    name: 'Bergslagsleden planning review',
    entity: 'trackCollection',
  }
  const newTemplate = {
    id: 'new-template',
    name: 'Bergslagsleden SOBO',
    entity: 'trackCollection',
  }
  const owned = { ...oldTemplate, role: 'owned' }
  const stages = { ...oldTemplate, role: 'stages' }

  request
    .mockResolvedValueOnce({
      items: [
        { id: 'hike-id', relations: [trail, owned, stages, { ...oldTemplate, role: 'selected' }] },
      ],
    })
    .mockResolvedValue({
      items: [
        { id: 'hike-id', relations: [trail, owned, stages, { ...newTemplate, role: 'selected' }] },
      ],
    })

  const { rerender } = render(header(oldTemplate.id))
  expect(await screen.findByRole('link', { name: oldTemplate.name })).toBeVisible()

  rerender(header(newTemplate.id))
  expect(screen.queryByRole('link', { name: oldTemplate.name })).not.toBeInTheDocument()
  expect(await screen.findByRole('link', { name: newTemplate.name })).toBeVisible()
  expect(screen.getAllByRole('link')).toHaveLength(2)
  expect(screen.getByRole('link', { name: trail.name })).toBeVisible()

  await act(() => {
    rerender(header(null))
    return Promise.resolve()
  })
  expect(screen.queryByRole('link', { name: newTemplate.name })).not.toBeInTheDocument()
})

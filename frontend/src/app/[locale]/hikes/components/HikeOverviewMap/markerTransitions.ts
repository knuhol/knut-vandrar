import type { Start } from './camera'
import type { LabelSide } from './clusters'

export type MarkerGroup<Item> = { key: string; center: Start; items: Item[]; side?: LabelSide }
export type MarkerMotion = { phase: 'entering' | 'leaving'; center: Start; anchor: Start }
export type VisibleMarker<Item> = MarkerGroup<Item> & { motion?: MarkerMotion }

function byMember<Item extends { id: string }>(groups: MarkerGroup<Item>[]) {
  return new Map(groups.flatMap((group) => group.items.map((item) => [item.id, group] as const)))
}

function otherGroups<Item extends { id: string }>(
  group: MarkerGroup<Item>,
  index: Map<string, MarkerGroup<Item>>,
) {
  return new Set(group.items.flatMap((item) => index.get(item.id) ?? []))
}

export function transitionMarkers<Item extends { id: string }>(
  previous: VisibleMarker<Item>[],
  next: MarkerGroup<Item>[],
): VisibleMarker<Item>[] {
  const active = previous.filter((group) => group.motion?.phase !== 'leaving')
  const priorByKey = new Map(active.map((group) => [group.key, group]))
  const nextKeys = new Set(next.map((group) => group.key))
  const from = byMember(active)
  const to = byMember(next)

  const leaving = previous.flatMap((group): VisibleMarker<Item>[] => {
    if (nextKeys.has(group.key)) {
      return []
    }
    if (group.motion?.phase === 'leaving') {
      return [group]
    }
    const destinations = otherGroups(group, to)
    if (destinations.size === 0) {
      return []
    }
    // On a split, the old cluster fades in place while its members fan out.
    const anchor = destinations.size === 1 ? [...destinations][0].center : group.center

    return [{ ...group, motion: { phase: 'leaving', center: group.center, anchor } }]
  })

  const entering = next.map((group): VisibleMarker<Item> => {
    const prior = priorByKey.get(group.key)
    if (prior) {
      return { ...group, motion: prior.motion }
    }
    const sources = otherGroups(group, from)
    if (sources.size === 0) {
      return group
    }
    // On a merge, the old members travel to the new cluster as it fades in.
    const anchor = sources.size === 1 ? [...sources][0].center : group.center

    return { ...group, motion: { phase: 'entering', center: group.center, anchor } }
  })

  return [...leaving, ...entering]
}

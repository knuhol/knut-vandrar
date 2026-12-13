import { useEffect, useRef, useState } from 'react'
import { api } from '@/admin/client'
import type { OvernightPoi } from '@/api/tracking'

// Keep the selected results available for retry until a snapped stay is acknowledged.
export function useNearbyPois(path: string, unavailable: boolean) {
  const [poiRequest, setPoiRequest] = useState<{ id: string }>()
  const [pois, setPois] = useState<OvernightPoi[]>()
  const [candidateIndex, setCandidateIndex] = useState<number>()

  const selectedPoi = pois?.length === 1 ? 0 : candidateIndex
  const candidate = selectedPoi === undefined ? undefined : pois?.[selectedPoi]

  const hasResults = Boolean(pois && pois.length > 0)
  const snappedSearch = useRef<{ results: OvernightPoi[]; selectedIndex?: number }>(null)
  const [poiError, setPoiError] = useState(false)

  useEffect(() => {
    if (unavailable || !poiRequest) {
      return
    }
    const { id } = poiRequest
    let active = true
    async function load() {
      try {
        const result = await api(`${path}/${id}/nearby-pois`)
        if (active) {
          setPois(result as OvernightPoi[])
        }
      } catch {
        if (active) {
          setPoiError(true)
        }
      }
    }
    void load()

    return () => {
      active = false
    }
  }, [path, poiRequest, unavailable])

  function clearResults() {
    setPoiRequest(undefined)
    setPois(undefined)
    setCandidateIndex(undefined)
    setPoiError(false)
  }

  function restoreResults() {
    const search = snappedSearch.current
    if (search) {
      setPois(search.results)
      setCandidateIndex(search.selectedIndex)
      snappedSearch.current = null
    }
  }

  function forgetSnap() {
    snappedSearch.current = null
  }

  function search(id: string) {
    forgetSnap()
    clearResults()
    setPoiRequest({ id })
  }

  function rememberSnap() {
    if (pois) {
      snappedSearch.current = { results: pois, selectedIndex: candidateIndex }
    }
  }

  return {
    pois,
    candidate,
    candidateIndex,
    hasResults,
    select: setCandidateIndex,
    pending: Boolean(poiRequest) && !pois && !poiError,
    error: poiError,
    search,
    forgetSnap,
    clearResults,
    rememberSnap,
    restoreResults,
  }
}

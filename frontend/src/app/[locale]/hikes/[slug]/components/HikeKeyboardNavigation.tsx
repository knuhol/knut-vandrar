'use client'

import { useEffect } from 'react'

import { useRouter } from '@/i18n/navigation'
import { allowsPageShortcut } from '@/navigation/keyboardShortcuts'

export function HikeKeyboardNavigation({
  locations = false,
  previousSlug,
  nextSlug,
}: {
  locations?: boolean
  previousSlug?: string
  nextSlug?: string
}) {
  const router = useRouter()

  useEffect(() => {
    function navigate(event: KeyboardEvent) {
      if (locations && event.target instanceof Element && event.target.closest('.maplibregl-map')) {
        return
      }
      let slug
      if (event.key === 'ArrowLeft') {
        slug = previousSlug
      } else if (event.key === 'ArrowRight') {
        slug = nextSlug
      }

      if (!slug || !allowsPageShortcut(event)) {
        return
      }

      event.preventDefault()
      router.push({ pathname: locations ? '/locations/[slug]' : '/hikes/[slug]', params: { slug } })
    }

    window.addEventListener('keydown', navigate)

    return () => {
      window.removeEventListener('keydown', navigate)
    }
  }, [nextSlug, previousSlug, router, locations])

  return null
}

'use client'

import { useState } from 'react'
import { RevealImage } from '@/components/RevealImage/RevealImage'

export function HighlightCover({ src, fallback }: { src: string; fallback: string }) {
  const [failed, setFailed] = useState(false)
  const source = failed ? fallback : src

  return (
    <RevealImage
      key={source}
      src={source}
      alt=""
      loading="eager"
      fit="cover"
      fill
      unoptimized
      onError={(event) => {
        if (failed || src === fallback) {
          event.currentTarget.hidden = true
        } else {
          setFailed(true)
        }
      }}
    />
  )
}

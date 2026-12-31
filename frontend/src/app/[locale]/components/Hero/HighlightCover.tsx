'use client'

import Image from 'next/image'
import { useState } from 'react'

export function HighlightCover({ src, fallback }: { src: string; fallback: string }) {
  const [failed, setFailed] = useState(false)
  return (
    <Image
      src={failed ? fallback : src}
      alt=""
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

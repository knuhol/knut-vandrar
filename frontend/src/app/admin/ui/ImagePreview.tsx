import { Box } from '@mui/material'
import Image from 'next/image'

export function ImagePreview({
  src,
  alt,
  width,
  height,
  onError,
}: {
  src: string
  alt: string
  width: number
  height: number
  onError?: () => void
}) {
  return (
    <Box
      sx={{
        width: '100%',
        maxWidth: 320,
        '& img': {
          display: 'block',
          width: 'auto',
          height: 'auto',
          maxWidth: '100%',
          maxHeight: 192,
          objectFit: 'contain',
        },
      }}
    >
      <Image src={src} alt={alt} width={width} height={height} unoptimized onError={onError} />
    </Box>
  )
}

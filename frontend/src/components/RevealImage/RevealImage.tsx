'use client'

import Image, { type ImageProps } from 'next/image'

import type { UIComponentProps } from '../uiComponentProps'

import styles from './RevealImage.module.scss'

export function RevealImage({
  fit,
  onLoad,
  onError,
  ...props
}: UIComponentProps<ImageProps> & { fit: 'cover' | 'contain' }) {
  return (
    <Image
      {...props}
      style={undefined}
      className={`${styles.image} ${styles[fit]}`}
      onLoad={(event) => {
        event.currentTarget.dataset.imageReady = ''
        onLoad?.(event)
      }}
      onError={(event) => {
        event.currentTarget.dataset.imageReady = ''
        onError?.(event)
      }}
    />
  )
}

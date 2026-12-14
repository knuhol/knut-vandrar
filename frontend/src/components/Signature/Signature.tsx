import styles from './Signature.module.scss'

import { firstNameArtwork, fullNameArtwork, surnameArtwork } from './artwork'

const viewBoxes = {
  firstName: firstNameArtwork.viewBox,
  surname: surnameArtwork.viewBox,
  fullName: fullNameArtwork.viewBox,
}

type SignatureProps = {
  variant: keyof typeof viewBoxes
  label?: string
  firstNameColor?: string
  surnameColor?: string
}

export function Signature({
  variant,
  label,
  firstNameColor = 'currentColor',
  surnameColor = 'currentColor',
}: SignatureProps) {
  const surname = variant !== 'firstName' && (
    <g fill={surnameColor}>
      {surnameArtwork.paths.map((path) => (
        <path key={path.d} {...path} />
      ))}
    </g>
  )

  return (
    <svg
      className={styles.signature}
      viewBox={viewBoxes[variant]}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      focusable="false"
    >
      {variant !== 'surname' && <path {...firstNameArtwork.path} fill={firstNameColor} />}
      {variant === 'fullName' ? (
        <svg width="100%" height="100%" viewBox={fullNameArtwork.surnameViewBox}>
          {surname}
        </svg>
      ) : (
        surname
      )}
    </svg>
  )
}

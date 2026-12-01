import { Flag } from './Flag/Flag'

export function PublicFlag({ country }: { country: string }) {
  return (
    <span className="relative inline-block size-4 shrink-0 after:pointer-events-none after:absolute after:inset-0 after:rounded-full after:border after:border-forest/20">
      <Flag country={country} />
    </span>
  )
}

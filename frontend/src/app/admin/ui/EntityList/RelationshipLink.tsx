import { DirectoryLink } from './DirectoryParts/DirectoryParts'
import messages from '@/admin/messages/en.json'
import { entityHref } from '@/admin/routes'

export type NamedRelation = {
  id: string
  entity: keyof typeof messages.directories.linked
  name: string | null
  hike_id?: string | null
  href?: string
}

export function RelationLink({ link, metadata }: { link: NamedRelation; metadata?: string }) {
  return (
    <DirectoryLink href={link.href ?? entityHref(link)} metadata={metadata}>
      {link.name || messages.entityList.untitled}
    </DirectoryLink>
  )
}

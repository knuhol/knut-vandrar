import type { Json } from '@/admin/resources'

export function translationFixtures(
  owner: string,
  field: string,
  source: string | null,
  sv: string | null = null,
) {
  return (['en', 'sv'] as const).map((locale) => {
    const target = locale === 'sv' ? sv : null

    let availability: 'available' | 'missing' | 'not_applicable'
    if (target) {
      availability = 'available'
    } else if (source) {
      availability = 'missing'
    } else {
      availability = 'not_applicable'
    }

    return {
      owner_id: owner,
      field_type: field,
      locale,
      locale_enabled: true,
      source,
      target,
      source_fingerprint: source ? `hash:${source}` : null,
      source_revision: null,
      target_revision: target ? 'target-revision' : null,
      availability,
      freshness: target ? 'current' : null,
      protected: Boolean(target),
      approved: Boolean(target),
      configuration_id: 'test-configuration',
      source_review_required: false,
    } satisfies Json
  })
}

import type { Json } from '@/admin/resources'

export function translationFixtures(
  owner: string,
  field: string,
  source: string | null,
  sv: string | null = null,
) {
  return (['sv', 'cs'] as const).map((locale) => {
    const target = locale === 'sv' ? sv : null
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
      availability: target ? 'available' : source ? 'missing' : 'not_applicable',
      freshness: target ? 'current' : null,
      protected: Boolean(target),
      approved: Boolean(target),
      configuration_id: 'test-configuration',
      missing_policy: 'fallback',
    } satisfies Json
  })
}

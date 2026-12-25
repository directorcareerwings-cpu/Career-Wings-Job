export const BRAND_LOGO_MATCHERS: Array<[RegExp, string]> = [
  [/axis/, '/images/brands/axis-bank.png'],
  [/mahindra|mhindra/, '/images/brands/tech-mahindra.png'],
  [/future|generali|generli/, '/images/brands/future-generali.png'],
  [/iifl|infoline/, '/images/brands/iifl.png'],
  [/wipro/, '/images/brands/wipro.png'],
  [/tcs|tata\s*consultancy/, '/images/brands/tcs.png'],
  [/hcl/, '/images/brands/hcl.png'],
  [/hdfc/, '/images/brands/hdfc.png'],
  [/infosys/, '/images/brands/infosys.png'],
  [/capgemini/, '/images/brands/capgemini.png'],
  [/kotak/, '/images/brands/kotak.png'],
  [/ntt/, '/images/brands/ntt-data.png'],
  [/lti|mindtree/, '/images/brands/ltimindtree.png'],
  [/oil\s*india/, '/images/brands/oil-india.png'],
]

export function resolveBrandLogoFallback(name?: string | null): string | null {
  const norm = (name || '').toLowerCase().trim()
  if (!norm) return null
  const hit = BRAND_LOGO_MATCHERS.find(([regex]) => regex.test(norm))
  return hit ? hit[1] : null
}

export function normalizeAssetUrl(url?: string | null): string {
  const trimmed = (url || '').trim()
  if (!trimmed) return ''
  if (trimmed.startsWith('uploads/')) return `/${trimmed}`
  return trimmed
}

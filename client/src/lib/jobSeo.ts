const TITLE_ACRONYMS = new Set([
  'HR', 'IT', 'CSE', 'BPO', 'KPO', 'MIS', 'SEO', 'SEM', 'SMM', 'UI', 'UX', 'QA',
  'GST', 'TDS', 'CRM', 'ERP', 'GM', 'AGM', 'DGM', 'CEO', 'CTO', 'CFO', 'COO',
  'VP', 'AVP', 'AI', 'ML', 'CA', 'CS', 'ICWA', 'CMA', 'LLB', 'LLM', 'MBA', 'BBA',
  'MCA', 'BCA', 'BTECH', 'MTECH', 'RN', 'ICU', 'OPD', 'OT', 'NICU', 'EPC', 'FMCG',
  'BFSI', 'NBFC', 'CNC', 'CAD', 'CAM', 'PHP', 'SQL', 'AWS', 'API', 'AC', 'HV',
  'LV', 'MEP', 'BD', 'BDE', 'BDM', 'TL', 'PRO', 'PA', 'EA', 'ASM', 'RSM', 'TSM',
  'ZSM', 'DTP', 'TALLY', 'KYC', 'AML', 'R&D', 'PR', 'CSR', 'EHS',
])

/**
 * Collapses extra spaces and converts ALL-CAPS job titles to Title Case
 * while preserving common industry acronyms.
 */
export function normalizeJobTitle(rawTitle?: string | null): string {
  const collapsed = String(rawTitle || '').replace(/\s+/g, ' ').trim()
  if (!collapsed) return 'Job Opening'
  const lettersOnly = collapsed.replace(/[^A-Za-z]/g, '')
  const isAllCaps = lettersOnly.length >= 3 && lettersOnly === lettersOnly.toUpperCase()
  if (!isAllCaps) return collapsed

  return collapsed
    .split(' ')
    .map((word) => {
      const stripped = word.replace(/[^A-Za-z0-9&]/g, '').toUpperCase()
      if (TITLE_ACRONYMS.has(stripped)) {
        return word.toUpperCase()
      }
      return word.replace(/[A-Za-z]+/g, (part) => {
        const up = part.toUpperCase()
        if (TITLE_ACRONYMS.has(up)) return up
        return part.charAt(0).toUpperCase() + part.slice(1).toLowerCase()
      })
    })
    .join(' ')
}

/**
 * Normalizes a company website URL to an absolute HTTP(S) URL.
 */
export function normalizeWebsiteUrl(rawUrl: string | null | undefined, fallback: string): string {
  const trimmed = String(rawUrl || '').trim()
  if (!trimmed) return fallback
  if (/^https?:\/\//i.test(trimmed)) return trimmed
  if (/^[a-z0-9.-]+\.[a-z]{2,}(\/.*)?$/i.test(trimmed)) return `https://${trimmed}`
  return fallback
}

/**
 * Strips unsafe tags/attributes and converts plain-text paragraphs into valid HTML.
 */
export function formatJobHtmlBlock(htmlOrText?: string | null): string {
  if (!htmlOrText) return ''
  let cleaned = htmlOrText
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
    .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, '')
    .replace(/<iframe\b[^<]*(?:(?!<\/iframe>)<[^<]*)*<\/iframe>/gi, '')
    .replace(/<noscript\b[^<]*(?:(?!<\/noscript>)<[^<]*)*<\/noscript>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|src)\s*=\s*(["'])\s*javascript:[^"']*\2/gi, '$1="#"')
    .trim()

  if (!cleaned) return ''
  if (!/<(p|div|ul|ol|li|br|h[1-6])\b/i.test(cleaned)) {
    cleaned = cleaned
      .split(/\n\n+/)
      .map((p) => `<p>${p.replace(/\n/g, '<br/>')}</p>`)
      .join('')
  }
  return cleaned
}

/**
 * Normalizes salary min/max bounds so inverted entries display and emit consistently.
 */
export function normalizeSalaryBounds(minVal?: number | null, maxVal?: number | null): { min: number; max: number } {
  const rawMin = Number(minVal ?? 0)
  const rawMax = Number(maxVal ?? 0)
  const minPos = rawMin > 0 ? rawMin : 0
  const maxPos = rawMax > 0 ? rawMax : 0
  if (minPos > 0 && maxPos > 0) {
    return { min: Math.min(minPos, maxPos), max: Math.max(minPos, maxPos) }
  }
  const single = minPos || maxPos
  return { min: single, max: single }
}

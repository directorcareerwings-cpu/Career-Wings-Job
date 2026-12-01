import {
  createZipArchiveBlob,
  cleanCandidateSkills,
  getEnrichedCandidateSkills,
  type ResumeCandidateInput,
} from '@/lib/resumePdfBuilder'

export interface CandidateExcelExportInput extends ResumeCandidateInput {
  city?: string | null
  state?: string | null
  country?: string | null
  expectedSalaryMax?: number | null
  availabilityStatus?: string | null
  resumeFile?: string | null
  resumeFileName?: string | null
  updatedAt?: string | Date | null
  createdAt?: string | Date | null
  activeUntil?: string | null
  latestDegree?: string | null
  latestFieldOfStudy?: string | null
  latestInstitution?: string | null
  latestPassingYear?: number | string | null
  latestJobTitle?: string | null
  latestCompany?: string | null
}

export interface ExportExcelMeta {
  creditsConsumed?: number
  alreadyUnlockedCount?: number
  totalCount?: number
}

const EXCEL_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

const PLACEHOLDER_SET = new Set([
  'n/a',
  'na',
  'none',
  'nil',
  'null',
  'undefined',
  'not available',
  'not specified',
  'not provided',
  '-',
  '--',
  '---',
])

function stripInvalidXmlChars(raw: unknown): string {
  if (raw === null || raw === undefined) return ''
  let s = String(raw).replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  // Strip XML 1.0 illegal control characters (preserve \t = 0x09 and \n = 0x0A)
  s = s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
  // Strip unpaired UTF-16 surrogates safely
  let clean = ''
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i)
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < s.length ? s.charCodeAt(i + 1) : 0
      if (next >= 0xdc00 && next <= 0xdfff) {
        clean += s[i] + s[i + 1]
        i++
      }
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      // Skip unpaired low surrogate
    } else {
      clean += s[i]
    }
  }
  return clean.length > 32000 ? `${clean.slice(0, 31997)}...` : clean
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function cleanText(raw: unknown, allowPlaceholder = false): string {
  const s = stripInvalidXmlChars(raw).replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim()
  if (!s) return ''
  if (!allowPlaceholder && PLACEHOLDER_SET.has(s.toLowerCase())) return ''
  return s
}

function cleanSingleLineText(raw: unknown, allowPlaceholder = false): string {
  const s = cleanText(raw, allowPlaceholder)
  if (!s) return ''
  return s.replace(/\s*\n+\s*/g, ' ').replace(/\s{2,}/g, ' ').trim()
}

function formatEnumLabel(raw: unknown): string {
  const s = cleanSingleLineText(raw)
  if (!s) return ''
  const upper = s.toUpperCase()
  const map: Record<string, string> = {
    MALE: 'Male',
    FEMALE: 'Female',
    OTHER: 'Other',
    PREFER_NOT_TO_SAY: 'Not Specified',
    IMMEDIATE: 'Immediate',
    '15_DAYS': '15 Days',
    '30_DAYS': '30 Days',
    '60_DAYS': '60 Days',
    '90_DAYS': '90 Days',
    ACTIVELY_LOOKING: 'Actively Looking',
    OPEN: 'Open to Offers',
    NOT_LOOKING: 'Not Looking',
    BASIC: 'Basic',
    CONVERSATIONAL: 'Conversational',
    PROFESSIONAL: 'Professional',
    NATIVE: 'Native',
  }
  if (map[upper]) return map[upper]
  return s
    .replace(/_/g, ' ')
    .replace(/\b([a-z])/gi, (m) => m.toUpperCase())
}

function formatDateYmd(raw: unknown): string {
  if (!raw) return ''
  if (typeof raw === 'string') {
    const trimmed = raw.trim()
    if (!trimmed) return ''
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed
  }
  const d = new Date(raw as string | Date)
  if (isNaN(d.getTime())) return cleanSingleLineText(raw)
  return d.toISOString().slice(0, 10)
}

function parsePreferredLocations(raw: unknown): string {
  if (!raw) return ''
  if (Array.isArray(raw)) {
    return raw.map((x) => cleanSingleLineText(x)).filter(Boolean).join(', ')
  }
  const str = String(raw).trim()
  if (!str) return ''
  try {
    const parsed = JSON.parse(str)
    if (Array.isArray(parsed)) {
      return parsed.map((x) => cleanSingleLineText(x)).filter(Boolean).join(', ')
    }
  } catch {
    // Plain comma/pipe-separated string
  }
  return cleanSingleLineText(str)
}

function formatEducationHistory(
  educationList: CandidateExcelExportInput['education']
): string {
  if (!Array.isArray(educationList) || educationList.length === 0) return ''
  return educationList
    .map((edu, idx) => {
      const degree = cleanSingleLineText(edu?.degree)
      const field = cleanSingleLineText(edu?.fieldOfStudy)
      const inst = cleanSingleLineText(edu?.institution)
      const start = edu?.startYear ? String(edu.startYear) : ''
      const end = edu?.endYear ? String(edu.endYear) : ''
      const years = start || end ? ` [${start}${start && end ? ' - ' : ''}${end}]` : ''
      const grade = cleanSingleLineText(edu?.grade)
      const main = [degree, field ? `(${field})` : ''].filter(Boolean).join(' ')
      const line = [main, inst ? `- ${inst}` : ''].filter(Boolean).join(' ')
      const full = `${line}${years}${grade ? ` | Grade: ${grade}` : ''}`.trim()
      return full ? (educationList.length > 1 ? `${idx + 1}. ${full}` : full) : ''
    })
    .filter(Boolean)
    .join('\n')
}

function formatExperienceHistory(
  expList: CandidateExcelExportInput['experience']
): string {
  if (!Array.isArray(expList) || expList.length === 0) return ''
  return expList
    .map((exp, idx) => {
      const title = cleanSingleLineText(exp?.title)
      const company = cleanSingleLineText(exp?.company)
      const location = cleanSingleLineText(exp?.location)
      const start = cleanSingleLineText(exp?.startDate)
      const end = exp?.isCurrent ? 'Present' : cleanSingleLineText(exp?.endDate)
      const period = start || end ? ` [${start}${start && end ? ' - ' : ''}${end}]` : ''
      const main = [title, company ? `at ${company}` : ''].filter(Boolean).join(' ')
      const locStr = location ? ` (${location})` : ''
      const full = `${main}${locStr}${period}`.trim()
      return full ? (expList.length > 1 ? `${idx + 1}. ${full}` : full) : ''
    })
    .filter(Boolean)
    .join('\n')
}

function formatCertifications(
  certs: CandidateExcelExportInput['certifications']
): string {
  if (!Array.isArray(certs) || certs.length === 0) return ''
  return certs
    .map((c) => {
      const name = cleanSingleLineText(c?.name)
      const issuer = cleanSingleLineText(c?.issuer)
      const date = cleanSingleLineText(c?.issueDate)
      return [name, issuer ? `(${issuer})` : '', date ? `[${date}]` : ''].filter(Boolean).join(' ')
    })
    .filter(Boolean)
    .join('\n')
}

function formatLanguages(
  langs: CandidateExcelExportInput['languages']
): string {
  if (!Array.isArray(langs) || langs.length === 0) return ''
  return langs
    .map((l) => {
      const langName = cleanSingleLineText(l?.language || l?.name)
      const prof = formatEnumLabel(l?.proficiency)
      return langName ? (prof ? `${langName} (${prof})` : langName) : ''
    })
    .filter(Boolean)
    .join(', ')
}

function formatAppliedJobs(
  appliedJobs: CandidateExcelExportInput['appliedJobs']
): string {
  if (!Array.isArray(appliedJobs) || appliedJobs.length === 0) return ''
  return appliedJobs
    .map((app, idx) => {
      const title = cleanSingleLineText(app?.jobTitle)
      const comp = cleanSingleLineText(app?.companyName)
      const status = formatEnumLabel(app?.status)
      const appliedAt = formatDateYmd(app?.appliedAt)
      const meta = [status, appliedAt].filter(Boolean).join(', ')
      const full = [title || 'Job Application', comp ? `@ ${comp}` : '', meta ? `[${meta}]` : '']
        .filter(Boolean)
        .join(' ')
      return appliedJobs.length > 1 ? `${idx + 1}. ${full}` : full
    })
    .filter(Boolean)
    .join('\n')
}

function toOptionalNumber(val: unknown, allowZero = false): number | null {
  if (val === null || val === undefined || val === '') return null
  const num = Number(val)
  if (!Number.isFinite(num)) return null
  if (!allowZero && num <= 0) return null
  return num
}

function colIndexToLetter(index: number): string {
  let n = index + 1
  let col = ''
  while (n > 0) {
    const rem = (n - 1) % 26
    col = String.fromCharCode(65 + rem) + col
    n = Math.floor((n - 1) / 26)
  }
  return col
}

interface ColumnDef {
  header: string
  minWidth: number
  maxWidth: number
  kind: 'text' | 'centerText' | 'numberCenter' | 'salaryInt'
}

const CANDIDATE_COLUMNS: ColumnDef[] = [
  { header: 'S.No.', minWidth: 7, maxWidth: 8, kind: 'numberCenter' },
  { header: 'Full Name', minWidth: 20, maxWidth: 30, kind: 'text' },
  { header: 'Email ID', minWidth: 26, maxWidth: 36, kind: 'text' },
  { header: 'Phone Number', minWidth: 16, maxWidth: 20, kind: 'centerText' },
  { header: 'Gender', minWidth: 11, maxWidth: 15, kind: 'centerText' },
  { header: 'Date of Birth', minWidth: 13, maxWidth: 16, kind: 'centerText' },
  { header: 'Applied Position', minWidth: 24, maxWidth: 36, kind: 'text' },
  { header: 'Headline / Job Title', minWidth: 30, maxWidth: 48, kind: 'text' },
  { header: 'Current Role', minWidth: 20, maxWidth: 32, kind: 'text' },
  { header: 'Current Company', minWidth: 20, maxWidth: 32, kind: 'text' },
  { header: 'Total Experience (Yrs)', minWidth: 14, maxWidth: 20, kind: 'numberCenter' },
  { header: 'Education Level', minWidth: 18, maxWidth: 28, kind: 'text' },
  { header: 'Highest Degree', minWidth: 16, maxWidth: 24, kind: 'text' },
  { header: 'College / Institution', minWidth: 22, maxWidth: 36, kind: 'text' },
  { header: 'Education History', minWidth: 28, maxWidth: 46, kind: 'text' },
  { header: 'Work Experience History', minWidth: 30, maxWidth: 48, kind: 'text' },
  { header: 'Key Skills', minWidth: 28, maxWidth: 44, kind: 'text' },
  { header: 'Current Location', minWidth: 20, maxWidth: 32, kind: 'text' },
  { header: 'City', minWidth: 15, maxWidth: 22, kind: 'text' },
  { header: 'State', minWidth: 15, maxWidth: 22, kind: 'text' },
  { header: 'Preferred Locations', minWidth: 20, maxWidth: 34, kind: 'text' },
  { header: 'Notice Period', minWidth: 14, maxWidth: 18, kind: 'centerText' },
  { header: 'Availability Status', minWidth: 16, maxWidth: 22, kind: 'centerText' },
  { header: 'Current Salary (INR)', minWidth: 16, maxWidth: 20, kind: 'salaryInt' },
  { header: 'Expected Salary Min (INR)', minWidth: 18, maxWidth: 22, kind: 'salaryInt' },
  { header: 'Expected Salary Max (INR)', minWidth: 18, maxWidth: 22, kind: 'salaryInt' },
  { header: 'Certifications', minWidth: 22, maxWidth: 36, kind: 'text' },
  { header: 'Languages Known', minWidth: 20, maxWidth: 30, kind: 'text' },
  { header: 'Profile Summary', minWidth: 30, maxWidth: 52, kind: 'text' },
  { header: 'Applied Jobs (Portal)', minWidth: 26, maxWidth: 42, kind: 'text' },
  { header: 'Resume Available', minWidth: 14, maxWidth: 18, kind: 'centerText' },
  { header: 'Resume File Name', minWidth: 22, maxWidth: 34, kind: 'text' },
  { header: 'Last Active Date', minWidth: 15, maxWidth: 18, kind: 'centerText' },
  { header: 'Registered Date', minWidth: 15, maxWidth: 18, kind: 'centerText' },
  { header: 'Candidate ID', minWidth: 18, maxWidth: 28, kind: 'text' },
]

function buildCellXml(
  ref: string,
  value: string | number | null,
  styleIdx: number,
  isNumeric: boolean
): string {
  if (value === null || value === undefined || value === '') {
    return `<c r="${ref}" s="${styleIdx}"/>`
  }
  if (isNumeric && typeof value === 'number' && Number.isFinite(value)) {
    return `<c r="${ref}" t="n" s="${styleIdx}"><v>${value}</v></c>`
  }
  const str = stripInvalidXmlChars(value)
  if (!str) {
    return `<c r="${ref}" s="${styleIdx}"/>`
  }
  return `<c r="${ref}" t="inlineStr" s="${styleIdx}"><is><t xml:space="preserve">${escapeXml(str)}</t></is></c>`
}

function estimateRowHeight(values: Array<string | number | null>, colWidths: number[]): number {
  let maxLines = 1
  for (let i = 0; i < values.length; i++) {
    const val = values[i]
    if (val === null || val === undefined || val === '') continue
    const str = String(val)
    const usableWidth = Math.max(8, colWidths[i] - 3)
    const paragraphs = str.split('\n')
    let lines = 0
    for (const p of paragraphs) {
      lines += Math.max(1, Math.ceil(p.length / usableWidth))
    }
    if (lines > maxLines) maxLines = lines
  }
  return Math.min(130, Math.max(22, maxLines * 14.5 + 7))
}

function extractAllAppliedPositions(
  s: any,
  cand: CandidateExcelExportInput,
  appliedJobsArr: CandidateExcelExportInput['appliedJobs']
): string[] {
  const candidatesList: string[] = []

  const addTitle = (raw: unknown) => {
    const cleaned = cleanSingleLineText(raw)
    if (!cleaned) return
    candidatesList.push(cleaned)
  }

  for (const app of appliedJobsArr || []) {
    addTitle(app?.jobTitle)
  }

  const rawJobApplied = cleanSingleLineText(s?.jobAppliedFor || cand.jobAppliedFor)
  if (rawJobApplied) {
    rawJobApplied
      .split(',')
      .map((p) => p.trim())
      .filter(Boolean)
      .forEach((p) => addTitle(p))
  }

  const summaryText = cleanText(s?.summary || cand.summary)
  if (summaryText) {
    const m = summaryText.match(/(?:Job Applied For|Applied Position|Applied For)\s*[:\-]\s*([^|\n]+)/i)
    if (m && m[1]) addTitle(m[1])
  }

  const headlineText = cleanSingleLineText(s?.headline || cand.headline)
  if (headlineText) {
    const m = headlineText.match(/^Applied(?:\s+Position|\s+for)?\s*[:\-]\s*(.+)$/i)
    if (m && m[1]) addTitle(m[1])
  }

  const seen = new Set<string>()
  const unique: string[] = []
  for (const title of candidatesList) {
    const key = title.toLowerCase()
    if (!seen.has(key)) {
      seen.add(key)
      unique.push(title)
    }
  }
  return unique
}

const GENERIC_HEADLINES = new Set([
  'active job seeker',
  'job seeker',
  'fresher',
  'candidate',
  'seeking opportunity',
  'open to work',
])

function buildHeadlineWithAppliedPosition(
  rawHeadline: string,
  appliedPositions: string[],
  fallbackRole: string
): string {
  const cleanHead = rawHeadline.trim()
  const appliedText = appliedPositions.join(', ')

  if (appliedText) {
    // Strip redundant leading "Applied for: ..." prefix before deciding whether headline adds extra info
    const strippedHead = cleanHead
      .replace(/^Applied(?:\s+Position|\s+for)?\s*[:\-]\s*/i, '')
      .replace(/[•|]\s*Active Job Seeker$/i, '')
      .trim()

    const isGenericOrDuplicate =
      !strippedHead ||
      GENERIC_HEADLINES.has(strippedHead.toLowerCase()) ||
      appliedPositions.some((p) => strippedHead.toLowerCase() === p.toLowerCase())

    if (isGenericOrDuplicate) {
      return `Applied Position: ${appliedText}`
    }
    return `Applied Position: ${appliedText} | ${strippedHead}`
  }

  if (cleanHead && !GENERIC_HEADLINES.has(cleanHead.toLowerCase())) {
    return cleanHead
  }
  return fallbackRole || cleanHead
}

function buildStylesXml(): string {
  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
    '<fonts count="4">',
    '<font><sz val="10"/><color rgb="FF0F172A"/><name val="Calibri"/><family val="2"/></font>',
    '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/><family val="2"/></font>',
    '<font><b/><sz val="10"/><color rgb="FF0F172A"/><name val="Calibri"/><family val="2"/></font>',
    '<font><b/><sz val="13"/><color rgb="FF9E1414"/><name val="Calibri"/><family val="2"/></font>',
    '</fonts>',
    '<fills count="5">',
    '<fill><patternFill patternType="none"/></fill>',
    '<fill><patternFill patternType="gray125"/></fill>',
    '<fill><patternFill patternType="solid"><fgColor rgb="FF9E1414"/></patternFill></fill>',
    '<fill><patternFill patternType="solid"><fgColor rgb="FFF8FAFC"/></patternFill></fill>',
    '<fill><patternFill patternType="solid"><fgColor rgb="FFFEF2F2"/></patternFill></fill>',
    '</fills>',
    '<borders count="2">',
    '<border><left/><right/><top/><bottom/><diagonal/></border>',
    '<border>',
    '<left style="thin"><color rgb="FFCBD5E1"/></left>',
    '<right style="thin"><color rgb="FFCBD5E1"/></right>',
    '<top style="thin"><color rgb="FFCBD5E1"/></top>',
    '<bottom style="thin"><color rgb="FFCBD5E1"/></bottom>',
    '<diagonal/>',
    '</border>',
    '</borders>',
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>',
    '<cellXfs count="10">',
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>',
    '<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>',
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="top" wrapText="1"/></xf>',
    '<xf numFmtId="0" fontId="0" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="top" wrapText="1"/></xf>',
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="top" wrapText="1"/></xf>',
    '<xf numFmtId="0" fontId="0" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="top" wrapText="1"/></xf>',
    '<xf numFmtId="3" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="top"/></xf>',
    '<xf numFmtId="3" fontId="0" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="top"/></xf>',
    '<xf numFmtId="0" fontId="2" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>',
    '<xf numFmtId="0" fontId="3" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>',
    '</cellXfs>',
    '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>',
    '</styleSheet>',
  ].join('')
}

export function buildCandidateExcelExport(
  targetList: CandidateExcelExportInput[],
  serverMap: Map<string, any>,
  meta: ExportExcelMeta = {}
): { blob: Blob; fileName: string; totalRows: number } {
  const rowValuesList: Array<Array<string | number | null>> = []
  const colMaxLineLen = CANDIDATE_COLUMNS.map((c) => c.header.length + 3)

  let withResumeCount = 0
  const genderCounts: Record<string, number> = {}
  const locationCounts: Record<string, number> = {}

  targetList.forEach((cand, idx) => {
    const s = serverMap.get(cand.id)

    const rawFirst = cleanSingleLineText(s?.firstName || cand.firstName)
    const rawLast = cleanSingleLineText(s?.lastName || cand.lastName)
    const fallbackName = [rawFirst, rawLast && rawLast !== '.' ? rawLast : ''].filter(Boolean).join(' ')
    const fullName = cleanSingleLineText(s?.name) || fallbackName || 'Candidate'

    const email = cleanSingleLineText(s?.email || cand.realEmail || cand.email)
    const phone = cleanSingleLineText(s?.phone || cand.realPhone || cand.phone)
    const genderLabel = formatEnumLabel(s?.gender || cand.gender) || 'Not Specified'
    const dob = cleanSingleLineText(s?.dateOfBirth || cand.dateOfBirth)

    const appliedJobsArr =
      Array.isArray(s?.appliedJobs) && s.appliedJobs.length > 0
        ? s.appliedJobs
        : cand.appliedJobs || []
    const educationArr =
      Array.isArray(s?.education) && s.education.length > 0
        ? s.education
        : cand.education || []
    const experienceArr =
      Array.isArray(s?.experience) && s.experience.length > 0
        ? s.experience
        : cand.experience || []
    const certificationsArr =
      Array.isArray(s?.certifications) && s.certifications.length > 0
        ? s.certifications
        : cand.certifications || []
    const languagesArr =
      Array.isArray(s?.languages) && s.languages.length > 0
        ? s.languages
        : cand.languages || []

    const appliedPositions = extractAllAppliedPositions(s, cand, appliedJobsArr)
    const jobAppliedFor = appliedPositions.join(', ')

    const currentRole =
      cleanSingleLineText(s?.currentRole || cand.currentRole) ||
      cleanSingleLineText(s?.latestJobTitle || experienceArr[0]?.title)
    const currentCompany =
      cleanSingleLineText(s?.currentCompany || cand.currentCompany) ||
      cleanSingleLineText(s?.latestCompany || experienceArr[0]?.company)

    const rawHeadline = cleanSingleLineText(s?.headline || cand.headline)
    const headline = buildHeadlineWithAppliedPosition(
      rawHeadline,
      appliedPositions,
      currentRole
    )

    const totalExp = toOptionalNumber(
      s?.totalExperience !== null && s?.totalExperience !== undefined
        ? s.totalExperience
        : cand.totalExperience,
      true
    )

    const eduLevel = cleanSingleLineText(s?.educationLevel || cand.educationLevel)
    const highestDeg = cleanSingleLineText(s?.highestDegree || cand.highestDegree || s?.latestDegree)
    const college = cleanSingleLineText(
      s?.latestInstitution || s?.college || cand.college || educationArr[0]?.institution
    )

    const eduHistory = formatEducationHistory(educationArr)
    const expHistory = formatExperienceHistory(experienceArr)

    const rawSkillList = s?.skills
      ? String(s.skills)
          .split(',')
          .map((x: string) => x.trim())
          .filter(Boolean)
      : cand.skills || []
    const cleanedSkills = cleanCandidateSkills({
      ...cand,
      skills: rawSkillList,
    })
    const finalSkills = (
      cleanedSkills.length > 0
        ? cleanedSkills
        : getEnrichedCandidateSkills({
            ...cand,
            headline: headline || cand.headline,
            jobAppliedFor: jobAppliedFor || cand.jobAppliedFor,
            currentRole: currentRole || cand.currentRole,
            currentCompany: currentCompany || cand.currentCompany,
            highestDegree: highestDeg || cand.highestDegree,
            educationLevel: eduLevel || cand.educationLevel,
            appliedJobs: appliedJobsArr,
            experience: experienceArr,
          })
    ).join(', ')

    const currentLocation = cleanSingleLineText(s?.currentLocation || cand.currentLocation)
    const city = cleanSingleLineText(s?.city || cand.city)
    const state = cleanSingleLineText(s?.state || cand.state)
    const preferredLocations = parsePreferredLocations(
      s?.preferredLocations || cand.preferredLocations
    )

    const noticePeriod = formatEnumLabel(s?.noticePeriod || cand.noticePeriod)
    const availabilityStatus = formatEnumLabel(
      s?.availabilityStatus || cand.availabilityStatus
    )

    const currentSalary = toOptionalNumber(s?.currentSalary ?? cand.currentSalary, false)
    const expectedSalaryMin = toOptionalNumber(
      s?.expectedSalaryMin ?? cand.expectedSalaryMin,
      false
    )
    const expectedSalaryMax = toOptionalNumber(
      s?.expectedSalaryMax ?? cand.expectedSalaryMax,
      false
    )

    const certifications = formatCertifications(certificationsArr)
    const languages = formatLanguages(languagesArr)
    const summary = cleanText(s?.summary || cand.summary)
    const appliedJobsText = formatAppliedJobs(appliedJobsArr)

    const hasResume = Boolean(
      s?.resumeFile || s?.resumeFileName || cand.resumeFile || cand.resumeFileName
    )
    const resumeAvailable = hasResume ? 'Yes' : 'No'
    const resumeFileName = hasResume
      ? cleanSingleLineText(
          s?.resumeFileName || cand.resumeFileName || 'Verified_Resume.pdf'
        )
      : ''

    const lastActive = formatDateYmd(s?.updatedAt || cand.updatedAt)
    const registeredDate = formatDateYmd(s?.createdAt || cand.createdAt)

    if (hasResume) withResumeCount++
    genderCounts[genderLabel] = (genderCounts[genderLabel] || 0) + 1
    const locKey = city || currentLocation || 'Not Specified'
    locationCounts[locKey] = (locationCounts[locKey] || 0) + 1

    const rowValues: Array<string | number | null> = [
      idx + 1,
      fullName,
      email,
      phone,
      genderLabel,
      dob,
      jobAppliedFor,
      headline,
      currentRole,
      currentCompany,
      totalExp,
      eduLevel,
      highestDeg,
      college,
      eduHistory,
      expHistory,
      finalSkills,
      currentLocation,
      city,
      state,
      preferredLocations,
      noticePeriod,
      availabilityStatus,
      currentSalary,
      expectedSalaryMin,
      expectedSalaryMax,
      certifications,
      languages,
      summary,
      appliedJobsText,
      resumeAvailable,
      resumeFileName,
      lastActive,
      registeredDate,
      cand.id,
    ]

    for (let c = 0; c < rowValues.length; c++) {
      const val = rowValues[c]
      if (val !== null && val !== undefined && val !== '') {
        const lines = String(val).split('\n')
        const longestLine = lines.reduce((m, l) => Math.max(m, l.length), 0)
        if (longestLine + 3 > colMaxLineLen[c]) {
          colMaxLineLen[c] = longestLine + 3
        }
      }
    }

    rowValuesList.push(rowValues)
  })

  const colWidths = CANDIDATE_COLUMNS.map((col, idx) =>
    Math.max(col.minWidth, Math.min(col.maxWidth, colMaxLineLen[idx]))
  )

  const totalRows = rowValuesList.length + 1
  const lastColLetter = colIndexToLetter(CANDIDATE_COLUMNS.length - 1)

  const sheet1Chunks: string[] = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
    `<dimension ref="A1:${lastColLetter}${totalRows}"/>`,
    '<sheetViews>',
    '<sheetView tabSelected="1" workbookViewId="0">',
    '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>',
    '</sheetView>',
    '</sheetViews>',
    '<sheetFormatPr defaultRowHeight="22"/>',
    '<cols>',
    ...colWidths.map(
      (w, idx) => `<col min="${idx + 1}" max="${idx + 1}" width="${w}" customWidth="1"/>`
    ),
    '</cols>',
    '<sheetData>',
    `<row r="1" ht="30" customHeight="1">${CANDIDATE_COLUMNS.map((col, cIdx) =>
      buildCellXml(`${colIndexToLetter(cIdx)}1`, col.header, 1, false)
    ).join('')}</row>`,
  ]

  for (let rIdx = 0; rIdx < rowValuesList.length; rIdx++) {
    const excelRow = rIdx + 2
    const isOddZebra = rIdx % 2 === 1
    const rowVals = rowValuesList[rIdx]
    const rowHeight = estimateRowHeight(rowVals, colWidths)

    const cellsXml = rowVals
      .map((val, cIdx) => {
        const col = CANDIDATE_COLUMNS[cIdx]
        let styleIdx: number
        let isNum = false
        if (col.kind === 'salaryInt') {
          styleIdx = isOddZebra ? 7 : 6
          isNum = true
        } else if (col.kind === 'numberCenter') {
          styleIdx = isOddZebra ? 5 : 4
          isNum = true
        } else if (col.kind === 'centerText') {
          styleIdx = isOddZebra ? 5 : 4
        } else {
          styleIdx = isOddZebra ? 3 : 2
        }
        return buildCellXml(`${colIndexToLetter(cIdx)}${excelRow}`, val, styleIdx, isNum)
      })
      .join('')

    sheet1Chunks.push(`<row r="${excelRow}" ht="${rowHeight}" customHeight="1">${cellsXml}</row>`)
  }

  sheet1Chunks.push(
    '</sheetData>',
    `<autoFilter ref="A1:${lastColLetter}${totalRows}"/>`,
    '</worksheet>'
  )

  // Sheet 2: Export Summary
  const topLocations = Object.entries(locationCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)

  const summaryRows: Array<{ a: string; b: string | number; styleA?: number; styleB?: number; numB?: boolean }> = [
    { a: 'Career Wings — Candidate Database Export Summary', b: '', styleA: 9, styleB: 9 },
    { a: 'Exported On', b: new Date().toLocaleString('en-IN'), styleA: 8, styleB: 2 },
    { a: 'Total Candidates Exported', b: rowValuesList.length, styleA: 8, styleB: 6, numB: true },
    { a: 'Candidates with Resume', b: withResumeCount, styleA: 8, styleB: 6, numB: true },
    { a: 'Candidates without Resume', b: rowValuesList.length - withResumeCount, styleA: 8, styleB: 6, numB: true },
  ]

  if (typeof meta.alreadyUnlockedCount === 'number') {
    summaryRows.push({
      a: 'Previously Unlocked (Free)',
      b: meta.alreadyUnlockedCount,
      styleA: 8,
      styleB: 6,
      numB: true,
    })
  }
  if (typeof meta.creditsConsumed === 'number') {
    summaryRows.push({
      a: 'Resume Access Credits Consumed',
      b: meta.creditsConsumed,
      styleA: 8,
      styleB: 6,
      numB: true,
    })
  }

  summaryRows.push({ a: '', b: '', styleA: 0, styleB: 0 })
  summaryRows.push({ a: 'Gender Breakdown', b: 'Count', styleA: 1, styleB: 1 })
  Object.entries(genderCounts)
    .sort((a, b) => b[1] - a[1])
    .forEach(([label, count], i) => {
      summaryRows.push({
        a: label,
        b: count,
        styleA: i % 2 === 1 ? 3 : 2,
        styleB: i % 2 === 1 ? 7 : 6,
        numB: true,
      })
    })

  if (topLocations.length > 0) {
    summaryRows.push({ a: '', b: '', styleA: 0, styleB: 0 })
    summaryRows.push({ a: 'Top Candidate Locations', b: 'Count', styleA: 1, styleB: 1 })
    topLocations.forEach(([loc, count], i) => {
      summaryRows.push({
        a: loc,
        b: count,
        styleA: i % 2 === 1 ? 3 : 2,
        styleB: i % 2 === 1 ? 7 : 6,
        numB: true,
      })
    })
  }

  const sheet2Xml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
    `<dimension ref="A1:B${summaryRows.length}"/>`,
    '<sheetViews><sheetView workbookViewId="0"/></sheetViews>',
    '<sheetFormatPr defaultRowHeight="22"/>',
    '<cols><col min="1" max="1" width="44" customWidth="1"/><col min="2" max="2" width="26" customWidth="1"/></cols>',
    '<sheetData>',
    ...summaryRows.map((r, i) => {
      const rowNum = i + 1
      const ht = i === 0 ? 28 : 22
      return `<row r="${rowNum}" ht="${ht}" customHeight="1">${buildCellXml(
        `A${rowNum}`,
        r.a,
        r.styleA ?? 2,
        false
      )}${buildCellXml(`B${rowNum}`, r.b, r.styleB ?? 2, Boolean(r.numB))}</row>`
    }),
    '</sheetData>',
    '<mergeCells count="1"><mergeCell ref="A1:B1"/></mergeCells>',
    '</worksheet>',
  ].join('')

  const contentTypesXml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">',
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>',
    '<Default Extension="xml" ContentType="application/xml"/>',
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>',
    '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>',
    '<Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>',
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>',
    '</Types>',
  ].join('')

  const rootRelsXml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>',
    '</Relationships>',
  ].join('')

  const workbookXml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">',
    '<sheets>',
    '<sheet name="Candidates Data" sheetId="1" r:id="rId1"/>',
    '<sheet name="Export Summary" sheetId="2" r:id="rId2"/>',
    '</sheets>',
    '</workbook>',
  ].join('')

  const workbookRelsXml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>',
    '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>',
    '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>',
    '</Relationships>',
  ].join('')

  const encoder = new TextEncoder()
  const blob = createZipArchiveBlob(
    [
      { name: '[Content_Types].xml', data: encoder.encode(contentTypesXml) },
      { name: '_rels/.rels', data: encoder.encode(rootRelsXml) },
      { name: 'xl/workbook.xml', data: encoder.encode(workbookXml) },
      { name: 'xl/_rels/workbook.xml.rels', data: encoder.encode(workbookRelsXml) },
      { name: 'xl/styles.xml', data: encoder.encode(buildStylesXml()) },
      { name: 'xl/worksheets/sheet1.xml', data: encoder.encode(sheet1Chunks.join('')) },
      { name: 'xl/worksheets/sheet2.xml', data: encoder.encode(sheet2Xml) },
    ],
    EXCEL_MIME
  )

  const fileName = `Career_Wings_Candidates_${new Date().toISOString().slice(0, 10)}.xlsx`
  return { blob, fileName, totalRows: rowValuesList.length }
}

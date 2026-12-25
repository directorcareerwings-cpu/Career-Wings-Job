import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  X,
  Phone,
  Mail,
  MapPin,
  Briefcase,
  GraduationCap,
  IndianRupee,
  Calendar,
  Award,
  Languages,
  FileText,
  Download,
  ExternalLink,
  Check,
  Sparkles,
  User,
  Clock,
  MessageCircle,
  Building2,
  CheckCircle2,
  Loader2,
  Eye,
} from 'lucide-react'
import toast from 'react-hot-toast'
import { employerAPI } from '@/lib/api'
import { downloadProfessionalCandidatePDF, getEnrichedCandidateSkills } from '@/lib/resumePdfBuilder'

export interface ModalApplicationContext {
  id?: string
  status?: string
  appliedAt?: string
  coverLetter?: string | null
  resumeSnapshot?: string | null
  jobTitle?: string | null
  matchPercentage?: number
  isHighMatch?: boolean
  matchingCriteria?: {
    skills?: boolean
    education?: boolean
    location?: boolean
    experience?: boolean
    salary?: boolean
  }
}

interface CandidateFullProfileModalProps {
  candidate: any
  application?: ModalApplicationContext | null
  isNumberRevealed?: boolean
  onRevealNumber?: () => void
  onUpdateStatus?: (status: 'SHORTLISTED' | 'REJECTED') => void
  onClose: () => void
}

function formatDisplayPhone(raw?: string | null): string {
  if (!raw) return 'Not provided'
  const digits = raw.replace(/\D/g, '')
  if (digits.length === 10) return `+91 ${digits.slice(0, 5)} ${digits.slice(5)}`
  if (digits.length === 12 && digits.startsWith('91')) {
    return `+91 ${digits.slice(2, 7)} ${digits.slice(7)}`
  }
  return raw
}

function formatExperience(exp?: number | null): string {
  if (typeof exp !== 'number' || Number.isNaN(exp)) return 'Not specified'
  if (exp === 0) return 'Fresher'
  return `${exp} ${exp === 1 ? 'yr' : 'yrs'}`
}

function formatEnumLabel(val?: string | null): string {
  if (!val) return 'Not specified'
  return val
    .toLowerCase()
    .split('_')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ')
}

function formatDateValue(val?: string | Date | null): string {
  if (!val) return ''
  try {
    const d = new Date(val)
    if (Number.isNaN(d.getTime())) return String(val)
    return d.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })
  } catch {
    return String(val)
  }
}

function parsePreferredLocations(raw?: string | null): string[] {
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw)
    if (Array.isArray(parsed)) return parsed.map(String).filter(Boolean)
  } catch {
    // Plain comma-separated fallback
  }
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
}

function isMaskedContact(val?: string | null): boolean {
  if (!val) return true
  return val.includes('***') || val.includes('📱') || val.trim() === '-'
}

export default function CandidateFullProfileModal({
  candidate,
  application,
  isNumberRevealed = false,
  onRevealNumber,
  onUpdateStatus,
  onClose,
}: CandidateFullProfileModalProps) {
  const [activeTab, setActiveTab] = useState<'profile' | 'resume'>('profile')
  const [detail, setDetail] = useState<any>(candidate)
  const [loadingDetail, setLoadingDetail] = useState(true)
  const [downloadingPdf, setDownloadingPdf] = useState(false)

  const [resumeState, setResumeState] = useState<{
    checked: boolean
    available: boolean
    isPdf: boolean
    blobUrl: string | null
    url: string | null
    fileName: string | null
  }>({
    checked: false,
    available: false,
    isPdf: false,
    blobUrl: null,
    url: null,
    fileName: null,
  })

  // Close on Escape
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  // Load full candidate profile from API while preserving applicant contact visibility
  useEffect(() => {
    let cancelled = false
    setDetail(candidate)
    setLoadingDetail(true)

    const fetchDetail = async () => {
      if (!candidate?.id) {
        setLoadingDetail(false)
        return
      }
      try {
        const res = await employerAPI.getCandidateDetail(candidate.id)
        const remote = res.data?.data
        if (!cancelled && remote) {
          const initialPhone = !isMaskedContact(candidate.phone) ? candidate.phone : null
          const initialEmail = !isMaskedContact(candidate.email || candidate.user?.email)
            ? candidate.email || candidate.user?.email
            : null

          const mergedPhone = !isMaskedContact(remote.phone) ? remote.phone : initialPhone || remote.phone
          const mergedEmail = !isMaskedContact(remote.email || remote.user?.email)
            ? remote.email || remote.user?.email
            : initialEmail || remote.email || remote.user?.email

          setDetail({
            ...candidate,
            ...remote,
            phone: mergedPhone,
            email: mergedEmail,
            user: {
              ...(candidate.user || {}),
              ...(remote.user || {}),
              email: mergedEmail,
            },
            isUnlocked: Boolean(remote.isUnlocked || isNumberRevealed),
          })
        }
      } catch {
        // Keep passed candidate data on non-fatal error
      } finally {
        if (!cancelled) setLoadingDetail(false)
      }
    }

    fetchDetail()
    return () => {
      cancelled = true
    }
  }, [candidate, isNumberRevealed])

  // Inspect & preload uploaded resume for inline preview / download
  useEffect(() => {
    let cancelled = false
    let createdBlobUrl: string | null = null

    const rawResumePath = detail?.resumeFile || application?.resumeSnapshot || null
    const fileName = detail?.resumeFileName || (rawResumePath ? rawResumePath.split('/').pop() : null)

    if (!rawResumePath) {
      setResumeState({
        checked: true,
        available: false,
        isPdf: false,
        blobUrl: null,
        url: null,
        fileName: null,
      })
      return
    }

    const normalizedUrl = rawResumePath.startsWith('/') ? rawResumePath : `/${rawResumePath}`

    const checkFile = async () => {
      try {
        const resp = await fetch(normalizedUrl, { credentials: 'include' })
        if (!resp.ok) throw new Error('File unavailable')
        const contentType = (resp.headers.get('content-type') || '').toLowerCase()
        const isPdf =
          contentType.includes('pdf') ||
          normalizedUrl.toLowerCase().endsWith('.pdf') ||
          (fileName || '').toLowerCase().endsWith('.pdf')

        let blobUrl: string | null = null
        if (isPdf) {
          const blob = await resp.blob()
          blobUrl = URL.createObjectURL(blob)
          createdBlobUrl = blobUrl
        }

        if (!cancelled) {
          setResumeState({
            checked: true,
            available: true,
            isPdf,
            blobUrl,
            url: normalizedUrl,
            fileName: fileName || 'Resume.pdf',
          })
        }
      } catch {
        if (!cancelled) {
          setResumeState({
            checked: true,
            available: false,
            isPdf: false,
            blobUrl: null,
            url: normalizedUrl,
            fileName: fileName || 'Resume.pdf',
          })
        }
      }
    }

    checkFile()

    return () => {
      cancelled = true
      if (createdBlobUrl) {
        URL.revokeObjectURL(createdBlobUrl)
      }
    }
  }, [detail?.resumeFile, detail?.resumeFileName, application?.resumeSnapshot])

  if (!detail) return null

  const canShowContact = Boolean(isNumberRevealed || detail.isUnlocked)
  const rawPhone = !isMaskedContact(detail.phone) ? detail.phone : null
  const rawEmail = !isMaskedContact(detail.email || detail.user?.email)
    ? detail.email || detail.user?.email
    : null

  const enrichedSkills = getEnrichedCandidateSkills(detail)
  const preferredLocs = parsePreferredLocations(detail.preferredLocations)
  const experienceList: any[] = Array.isArray(detail.experience) ? detail.experience : []
  const educationList: any[] = Array.isArray(detail.education) ? detail.education : []
  const certList: any[] = Array.isArray(detail.certifications) ? detail.certifications : []
  const langList: any[] = Array.isArray(detail.languages) ? detail.languages : []

  const syntheticSummaryMatch = detail.summary?.match(/^(?:Job Applied For|Applied Position|Applied For)\s*[:\-]\s*(.+)$/i)
  const cleanSummary = syntheticSummaryMatch ? null : detail.summary?.trim() || null
  const appliedRoleLabel = application?.jobTitle || detail.jobAppliedFor || syntheticSummaryMatch?.[1]?.trim() || null

  const locationDisplay =
    detail.currentLocation ||
    [detail.city, detail.state].filter(Boolean).join(', ') ||
    'Location not specified'

  const salaryDisplay =
    detail.expectedSalaryMin || detail.expectedSalaryMax
      ? `${detail.expectedSalaryMin ? `₹${Number(detail.expectedSalaryMin).toLocaleString('en-IN')}` : 'Open'} - ${
          detail.expectedSalaryMax ? `₹${Number(detail.expectedSalaryMax).toLocaleString('en-IN')}` : 'Open'
        }/mo`
      : 'Not Disclosed'

  const handleDownloadFormattedPDF = async () => {
    setDownloadingPdf(true)
    try {
      toast.loading(`Preparing ${detail.firstName}'s formatted PDF resume...`, { id: 'modal-pdf' })
      await downloadProfessionalCandidatePDF(detail, canShowContact)
      toast.success(`Downloaded ${detail.firstName}'s PDF resume!`, { id: 'modal-pdf' })
    } catch {
      toast.error('Failed to generate formatted PDF resume', { id: 'modal-pdf' })
    } finally {
      setDownloadingPdf(false)
    }
  }

  const handleDownloadOriginalFile = () => {
    if (!resumeState.url) return
    const a = document.createElement('a')
    a.href = resumeState.blobUrl || resumeState.url
    a.download = resumeState.fileName || `${detail.firstName}_${detail.lastName}_Resume.pdf`
    document.body.appendChild(a)
    a.click()
    a.remove()
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/65 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 overflow-y-auto"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="bg-white rounded-3xl max-w-4xl w-full max-h-[92vh] flex flex-col shadow-2xl border border-slate-200 overflow-hidden my-auto">
        {/* ─── Top Sticky Header ─────────────────────────────────────────────── */}
        <div className="px-5 sm:px-7 py-5 border-b border-slate-100 bg-gradient-to-r from-slate-50 via-white to-orange-50/40 relative shrink-0">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="absolute right-4 top-4 p-2 rounded-full hover:bg-slate-100 text-slate-400 hover:text-slate-700 transition"
          >
            <X className="w-5 h-5" />
          </button>

          <div className="flex flex-col sm:flex-row sm:items-center gap-4 pr-10">
            <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-600 text-white flex items-center justify-center text-xl font-bold shadow-sm shrink-0 overflow-hidden">
              {detail.profilePhoto ? (
                <img
                  src={detail.profilePhoto}
                  alt={`${detail.firstName} ${detail.lastName}`}
                  className="w-full h-full object-cover"
                />
              ) : (
                `${detail.firstName?.[0] || 'C'}${detail.lastName?.[0] || ''}`
              )}
            </div>

            <div className="flex-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg sm:text-xl font-bold text-slate-900">
                  {detail.firstName} {detail.lastName}
                </h2>
                {application && (
                  application.isHighMatch || (application.matchPercentage && application.matchPercentage >= 80) ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-purple-50 text-purple-700 border border-purple-200">
                      <Sparkles className="w-3 h-3 text-purple-600 fill-purple-300" />
                      HIGH MATCH ({application.matchPercentage}%)
                    </span>
                  ) : application.matchPercentage ? (
                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-600 border border-slate-200">
                      {application.matchPercentage}% match
                    </span>
                  ) : null
                )}
                {application?.status && (
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
                    {formatEnumLabel(application.status)}
                  </span>
                )}
              </div>

              <p className="text-xs sm:text-sm font-medium text-slate-600 mt-0.5">
                {detail.headline || detail.currentRole || 'Job Seeker'}
                {detail.currentCompany ? ` at ${detail.currentCompany}` : ''}
              </p>

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 mt-1.5">
                <span className="inline-flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5 text-slate-400" />
                  {locationDisplay}
                </span>
                <span>•</span>
                <span className="inline-flex items-center gap-1">
                  <Briefcase className="w-3.5 h-3.5 text-slate-400" />
                  {formatExperience(detail.totalExperience)}
                </span>
                {detail.gender && (
                  <>
                    <span>•</span>
                    <span className="inline-flex items-center gap-1">
                      <User className="w-3.5 h-3.5 text-slate-400" />
                      {formatEnumLabel(detail.gender)}
                    </span>
                  </>
                )}
                {loadingDetail && (
                  <span className="inline-flex items-center gap-1 text-blue-600 font-medium">
                    <Loader2 className="w-3 h-3 animate-spin" /> Syncing details...
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Modal Navigation Tabs */}
          <div className="flex items-center gap-2 mt-4 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setActiveTab('profile')}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition flex items-center gap-1.5 ${
                activeTab === 'profile'
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              <User className="w-3.5 h-3.5" /> Full Profile Details
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('resume')}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition flex items-center gap-1.5 ${
                activeTab === 'resume'
                  ? 'bg-orange-500 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              Resume &amp; CV Preview
              {resumeState.available && (
                <span
                  className={`px-1.5 py-0.2 rounded-full text-[10px] ${
                    activeTab === 'resume' ? 'bg-white/20 text-white' : 'bg-emerald-100 text-emerald-700'
                  }`}
                >
                  File Attached
                </span>
              )}
            </button>
          </div>
        </div>

        {/* ─── Scrollable Body ──────────────────────────────────────────────── */}
        <div className="flex-1 overflow-y-auto px-5 sm:px-7 py-5 space-y-5 text-xs text-slate-700">
          {activeTab === 'profile' ? (
            <>
              {/* Key Candidate Metrics Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3 rounded-2xl bg-slate-50 border border-slate-100">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Highest Education</p>
                  <p className="font-bold text-slate-900 mt-0.5 text-xs">
                    {detail.highestDegree || detail.educationLevel || educationList[0]?.degree || 'Not specified'}
                  </p>
                  {(detail.college || educationList[0]?.institution) && (
                    <p className="text-[11px] text-slate-500 truncate mt-0.5">
                      {detail.college || educationList[0]?.institution}
                    </p>
                  )}
                </div>

                <div className="p-3 rounded-2xl bg-slate-50 border border-slate-100">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Expected Salary</p>
                  <p className="font-bold text-slate-900 mt-0.5 text-xs">{salaryDisplay}</p>
                  {detail.currentSalary ? (
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Current: ₹{Number(detail.currentSalary).toLocaleString('en-IN')}/mo
                    </p>
                  ) : null}
                </div>

                <div className="p-3 rounded-2xl bg-slate-50 border border-slate-100">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Notice &amp; Availability</p>
                  <p className="font-bold text-slate-900 mt-0.5 text-xs">
                    {formatEnumLabel(detail.noticePeriod || detail.availabilityStatus || 'Immediate')}
                  </p>
                  {detail.availabilityStatus && detail.noticePeriod && (
                    <p className="text-[11px] text-slate-500 mt-0.5">{formatEnumLabel(detail.availabilityStatus)}</p>
                  )}
                </div>

                <div className="p-3 rounded-2xl bg-slate-50 border border-slate-100">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    {application?.appliedAt ? 'Applied Date' : 'Age / DOB'}
                  </p>
                  <p className="font-bold text-slate-900 mt-0.5 text-xs">
                    {application?.appliedAt
                      ? new Date(application.appliedAt).toLocaleDateString('en-IN', {
                          day: '2-digit',
                          month: 'short',
                          year: 'numeric',
                        })
                      : detail.dateOfBirth || 'Not specified'}
                  </p>
                  {detail.dateOfBirth && application?.appliedAt && (
                    <p className="text-[11px] text-slate-500 mt-0.5">DOB: {detail.dateOfBirth}</p>
                  )}
                </div>
              </div>

              {/* Contact Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="p-3.5 rounded-2xl bg-emerald-50/50 border border-emerald-100 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                      <Phone className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Phone Number</p>
                      {canShowContact && rawPhone ? (
                        <a href={`tel:${rawPhone}`} className="font-bold text-slate-900 hover:text-emerald-700 block truncate">
                          {formatDisplayPhone(rawPhone)}
                        </a>
                      ) : rawPhone && !onRevealNumber ? (
                        <a href={`tel:${rawPhone}`} className="font-bold text-slate-900 hover:text-emerald-700 block truncate">
                          {formatDisplayPhone(rawPhone)}
                        </a>
                      ) : (
                        <p className="text-slate-500 italic">Click &ldquo;View Number&rdquo; to unlock</p>
                      )}
                    </div>
                  </div>
                  {!canShowContact && onRevealNumber && (
                    <button
                      type="button"
                      onClick={onRevealNumber}
                      className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px] shrink-0 transition"
                    >
                      View Number
                    </button>
                  )}
                </div>

                <div className="p-3.5 rounded-2xl bg-blue-50/40 border border-blue-100 flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-blue-100 text-blue-700 flex items-center justify-center shrink-0">
                    <Mail className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Email Address</p>
                    {rawEmail ? (
                      <a href={`mailto:${rawEmail}`} className="font-bold text-slate-900 hover:text-blue-700 block truncate">
                        {rawEmail}
                      </a>
                    ) : (
                      <p className="text-slate-500 truncate">
                        {detail.email || detail.user?.email || 'Hidden until contact unlocked'}
                      </p>
                    )}
                  </div>
                </div>
              </div>

              {/* Job Applied For & Match Criteria */}
              {(appliedRoleLabel || application?.matchingCriteria) && (
                <div className="p-4 rounded-2xl border border-slate-100 bg-slate-50/60 space-y-2.5">
                  {appliedRoleLabel && (
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-slate-900">Applied Position:</span>
                      <span className="px-2.5 py-0.5 rounded-lg bg-white border border-slate-200 font-semibold text-slate-800">
                        {appliedRoleLabel}
                      </span>
                    </div>
                  )}

                  {application?.matchingCriteria && (
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-slate-600 flex items-center gap-1">
                        <Sparkles className="w-3.5 h-3.5 text-amber-500" /> Match Breakdown:
                      </span>
                      {(
                        [
                          ['skills', 'Skills'],
                          ['education', 'Education'],
                          ['location', 'Location'],
                          ['experience', 'Work Experience'],
                        ] as const
                      ).map(([k, label]) => {
                        const matched = Boolean(application.matchingCriteria?.[k])
                        return (
                          <span
                            key={k}
                            className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[11px] font-medium border ${
                              matched
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : 'bg-white text-slate-400 border-slate-200'
                            }`}
                          >
                            {matched && <Check className="w-3 h-3 text-emerald-600" />}
                            {label}
                          </span>
                        )
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* Cover Letter / Profile Summary */}
              {application?.coverLetter && (
                <div>
                  <h3 className="font-bold text-slate-900 mb-1.5 flex items-center gap-1.5">
                    <FileText className="w-3.5 h-3.5 text-orange-500" /> Candidate Cover Note
                  </h3>
                  <p className="bg-orange-50/50 border border-orange-100 p-3.5 rounded-2xl text-slate-700 leading-relaxed whitespace-pre-line">
                    {application.coverLetter}
                  </p>
                </div>
              )}

              <div>
                <h3 className="font-bold text-slate-900 mb-1.5">About / Profile Summary</h3>
                <p className="bg-slate-50 border border-slate-100 p-3.5 rounded-2xl text-slate-600 leading-relaxed whitespace-pre-line">
                  {cleanSummary ||
                    (detail.headline
                      ? `${detail.firstName} is ${detail.totalExperience === 0 ? 'a fresher' : `a professional with ${formatExperience(detail.totalExperience)} of experience`} specializing in ${detail.headline}, based in ${locationDisplay}.`
                      : 'Registered job seeker on Career Wings looking for suitable opportunities.')}
                </p>
              </div>

              {/* Work Experience */}
              <div>
                <h3 className="font-bold text-slate-900 mb-2 flex items-center gap-1.5">
                  <Briefcase className="w-3.5 h-3.5 text-blue-600" /> Work Experience
                </h3>
                {experienceList.length > 0 ? (
                  <div className="space-y-2.5">
                    {experienceList.map((exp, idx) => (
                      <div key={exp.id || idx} className="p-3.5 rounded-2xl border border-slate-100 bg-white">
                        <div className="flex items-start justify-between gap-2 flex-wrap">
                          <div>
                            <p className="font-bold text-slate-900 text-xs">{exp.jobTitle || exp.title || 'Role'}</p>
                            <p className="text-slate-600 font-medium inline-flex items-center gap-1 mt-0.5">
                              <Building2 className="w-3 h-3 text-slate-400" />
                              {exp.companyName || exp.company}
                              {exp.location ? ` • ${exp.location}` : ''}
                            </p>
                          </div>
                          {(exp.startDate || exp.isCurrently) && (
                            <span className="px-2 py-0.5 rounded-lg bg-slate-100 text-slate-600 text-[11px] font-medium inline-flex items-center gap-1">
                              <Calendar className="w-3 h-3" />
                              {formatDateValue(exp.startDate)} – {exp.isCurrently || exp.isCurrent ? 'Present' : formatDateValue(exp.endDate) || '—'}
                            </span>
                          )}
                        </div>
                        {exp.description && (
                          <p className="text-slate-600 mt-2 leading-relaxed whitespace-pre-line">{exp.description}</p>
                        )}
                      </div>
                    ))}
                  </div>
                ) : detail.currentRole || detail.currentCompany ? (
                  <div className="p-3.5 rounded-2xl border border-slate-100 bg-slate-50/70">
                    <p className="font-bold text-slate-900">{detail.currentRole || 'Working Professional'}</p>
                    {detail.currentCompany && <p className="text-slate-600 mt-0.5">{detail.currentCompany}</p>}
                    <p className="text-slate-500 mt-0.5">Total Experience: {formatExperience(detail.totalExperience)}</p>
                  </div>
                ) : (
                  <div className="p-3.5 rounded-2xl border border-slate-100 bg-slate-50/70 text-slate-500">
                    {detail.totalExperience === 0
                      ? 'Fresher — ready for entry-level roles and immediate onboarding.'
                      : `Total Experience: ${formatExperience(detail.totalExperience)} (No itemized employer history added yet).`}
                  </div>
                )}
              </div>

              {/* Education */}
              <div>
                <h3 className="font-bold text-slate-900 mb-2 flex items-center gap-1.5">
                  <GraduationCap className="w-3.5 h-3.5 text-orange-500" /> Education &amp; Qualifications
                </h3>
                {educationList.length > 0 ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {educationList.map((edu, idx) => (
                      <div key={edu.id || idx} className="p-3.5 rounded-2xl border border-slate-100 bg-white">
                        <p className="font-bold text-slate-900">
                          {edu.degree}
                          {edu.fieldOfStudy ? ` — ${edu.fieldOfStudy}` : ''}
                        </p>
                        <p className="text-slate-600 mt-0.5">{edu.institution}</p>
                        <p className="text-[11px] text-slate-400 mt-1">
                          {edu.startYear || '—'} – {edu.isCurrently ? 'Present' : edu.endYear || '—'}
                          {edu.grade ? ` • Grade: ${edu.grade}` : ''}
                        </p>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="p-3.5 rounded-2xl border border-slate-100 bg-slate-50/70 text-slate-700">
                    <span className="font-semibold">
                      {detail.highestDegree || detail.educationLevel || 'Qualification not specified'}
                    </span>
                    {detail.college ? <span className="text-slate-500"> — {detail.college}</span> : null}
                  </div>
                )}
              </div>

              {/* Key Skills */}
              <div>
                <h3 className="font-bold text-slate-900 mb-2 flex items-center gap-1.5">
                  <Award className="w-3.5 h-3.5 text-emerald-600" /> Key Skills
                </h3>
                {enrichedSkills.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {enrichedSkills.map((sk, idx) => (
                      <span
                        key={`${sk}-${idx}`}
                        className="px-3 py-1 rounded-xl bg-slate-100 font-semibold text-slate-700 border border-slate-200/70"
                      >
                        {sk}
                      </span>
                    ))}
                  </div>
                ) : (
                  <span className="text-slate-400 italic">No skills listed on profile</span>
                )}
              </div>

              {/* Certifications, Languages & Preferred Locations */}
              {(certList.length > 0 || langList.length > 0 || preferredLocs.length > 0) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {langList.length > 0 && (
                    <div className="p-3.5 rounded-2xl border border-slate-100 bg-slate-50/60">
                      <h4 className="font-bold text-slate-900 mb-2 flex items-center gap-1.5">
                        <Languages className="w-3.5 h-3.5 text-indigo-500" /> Languages Known
                      </h4>
                      <div className="flex flex-wrap gap-1.5">
                        {langList.map((l, idx) => (
                          <span key={l.id || idx} className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-slate-700 font-medium">
                            {l.language || l.name}
                            {l.proficiency ? ` (${formatEnumLabel(l.proficiency)})` : ''}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {certList.length > 0 && (
                    <div className="p-3.5 rounded-2xl border border-slate-100 bg-slate-50/60">
                      <h4 className="font-bold text-slate-900 mb-2 flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> Certifications
                      </h4>
                      <ul className="space-y-1 text-slate-700">
                        {certList.map((c, idx) => (
                          <li key={c.id || idx} className="font-medium">
                            {c.name} {c.issuingOrg || c.issuer ? `• ${c.issuingOrg || c.issuer}` : ''}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {preferredLocs.length > 0 && (
                    <div className="p-3.5 rounded-2xl border border-slate-100 bg-slate-50/60 sm:col-span-2">
                      <h4 className="font-bold text-slate-900 mb-1.5 flex items-center gap-1.5">
                        <MapPin className="w-3.5 h-3.5 text-orange-500" /> Preferred Work Locations
                      </h4>
                      <div className="flex flex-wrap gap-1.5">
                        {preferredLocs.map((loc, idx) => (
                          <span key={idx} className="px-2.5 py-0.5 rounded-lg bg-white border border-slate-200 text-slate-700">
                            {loc}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </>
          ) : (
            /* ─── TAB 2: RESUME & CV PREVIEW ───────────────────────────────── */
            <div className="space-y-5">
              {/* Action Bar for Uploaded Resume + Formatted PDF Download */}
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-orange-100 text-orange-600 flex items-center justify-center shrink-0">
                    <FileText className="w-5 h-5" />
                  </div>
                  <div>
                    <p className="font-bold text-slate-900 text-sm">
                      {resumeState.available
                        ? resumeState.fileName
                        : 'Career Wings Formatted Resume Ready'}
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {!resumeState.checked
                        ? 'Checking candidate uploaded resume file...'
                        : resumeState.available
                          ? `Candidate uploaded resume${detail.resumeUpdatedAt ? ` (updated ${new Date(detail.resumeUpdatedAt).toLocaleDateString('en-IN')})` : ''}.`
                          : 'Candidate has not uploaded a separate PDF/DOCX file — complete structured CV built from profile is ready below.'}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {resumeState.available && (
                    <button
                      type="button"
                      onClick={handleDownloadOriginalFile}
                      className="px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 font-semibold text-xs flex items-center gap-1.5 transition"
                    >
                      <Download className="w-3.5 h-3.5 text-blue-600" />
                      Download Original File
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleDownloadFormattedPDF}
                    disabled={downloadingPdf}
                    className="px-4 py-2 rounded-xl bg-orange-500 hover:bg-orange-600 text-white font-semibold text-xs flex items-center gap-1.5 shadow-xs transition disabled:opacity-50"
                  >
                    {downloadingPdf ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Download className="w-3.5 h-3.5" />
                    )}
                    Download Resume PDF
                  </button>
                </div>
              </div>

              {/* Embedded PDF Viewer if Candidate Uploaded a Real PDF */}
              {resumeState.available && resumeState.isPdf && resumeState.blobUrl && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                      <Eye className="w-3.5 h-3.5 text-blue-600" /> Uploaded PDF Document Preview
                    </span>
                    <a
                      href={resumeState.blobUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-800"
                    >
                      Open in New Tab <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>
                  <iframe
                    src={resumeState.blobUrl}
                    title={`${detail.firstName} ${detail.lastName} Resume`}
                    className="w-full h-[460px] rounded-2xl border border-slate-200 bg-slate-100"
                  />
                </div>
              )}

              {/* Structured CV Sheet Preview (Always Available) */}
              <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-7 shadow-xs space-y-5">
                <div className="border-b-2 border-slate-800 pb-4 flex flex-col sm:flex-row sm:items-end justify-between gap-2">
                  <div>
                    <h3 className="text-xl font-extrabold text-slate-900 tracking-tight uppercase">
                      {detail.firstName} {detail.lastName}
                    </h3>
                    <p className="text-sm font-semibold text-orange-600 mt-0.5">
                      {detail.headline || detail.currentRole || appliedRoleLabel || 'Registered Candidate'}
                    </p>
                  </div>
                  <div className="text-xs text-slate-600 space-y-0.5 sm:text-right">
                    <p>{locationDisplay}</p>
                    <p>{canShowContact && rawPhone ? formatDisplayPhone(rawPhone) : 'Phone hidden until unlocked'}</p>
                    {rawEmail && <p>{rawEmail}</p>}
                  </div>
                </div>

                <div className="space-y-4">
                  <div>
                    <h4 className="text-[11px] font-extrabold uppercase tracking-wider text-slate-900 border-b border-slate-100 pb-1 mb-1.5">
                      Professional Summary
                    </h4>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      {cleanSummary ||
                        `Motivated ${detail.totalExperience === 0 ? 'fresher' : `${formatExperience(detail.totalExperience)} experienced professional`} based in ${locationDisplay} with background in ${detail.highestDegree || detail.educationLevel || 'relevant domain'} and skills in ${enrichedSkills.slice(0, 6).join(', ') || 'office operations & teamwork'}.`}
                    </p>
                  </div>

                  <div>
                    <h4 className="text-[11px] font-extrabold uppercase tracking-wider text-slate-900 border-b border-slate-100 pb-1 mb-2">
                      Experience ({formatExperience(detail.totalExperience)})
                    </h4>
                    {experienceList.length > 0 ? (
                      <div className="space-y-2.5">
                        {experienceList.map((exp, idx) => (
                          <div key={exp.id || idx}>
                            <div className="flex justify-between gap-2">
                              <span className="font-bold text-slate-900">
                                {exp.jobTitle || exp.title} — {exp.companyName || exp.company}
                              </span>
                              <span className="text-slate-500">
                                {formatDateValue(exp.startDate)} – {exp.isCurrently || exp.isCurrent ? 'Present' : formatDateValue(exp.endDate) || ''}
                              </span>
                            </div>
                            {exp.description && <p className="text-slate-600 mt-0.5">{exp.description}</p>}
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-slate-600">
                        {detail.currentRole
                          ? `${detail.currentRole}${detail.currentCompany ? ` at ${detail.currentCompany}` : ''} (${formatExperience(detail.totalExperience)})`
                          : detail.totalExperience === 0
                            ? 'Fresher — seeking full-time opportunities.'
                            : `${formatExperience(detail.totalExperience)} total work experience.`}
                      </p>
                    )}
                  </div>

                  <div>
                    <h4 className="text-[11px] font-extrabold uppercase tracking-wider text-slate-900 border-b border-slate-100 pb-1 mb-2">
                      Education
                    </h4>
                    {educationList.length > 0 ? (
                      <div className="space-y-1.5">
                        {educationList.map((edu, idx) => (
                          <div key={edu.id || idx} className="flex justify-between gap-2">
                            <span className="text-slate-800">
                              <strong>{edu.degree}</strong>
                              {edu.fieldOfStudy ? ` (${edu.fieldOfStudy})` : ''} — {edu.institution}
                            </span>
                            <span className="text-slate-500 shrink-0">
                              {edu.startYear || ''} – {edu.isCurrently ? 'Present' : edu.endYear || ''}
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-slate-700">
                        <strong>{detail.highestDegree || detail.educationLevel || 'Not Specified'}</strong>
                        {detail.college ? ` — ${detail.college}` : ''}
                      </p>
                    )}
                  </div>

                  <div>
                    <h4 className="text-[11px] font-extrabold uppercase tracking-wider text-slate-900 border-b border-slate-100 pb-1 mb-2">
                      Skills &amp; Additional Details
                    </h4>
                    <p className="text-slate-700">
                      <strong>Core Skills:</strong> {enrichedSkills.join(' • ') || 'Not specified'}
                    </p>
                    <p className="text-slate-700 mt-1">
                      <strong>Expected Salary:</strong> {salaryDisplay} &nbsp;|&nbsp;{' '}
                      <strong>Notice Period:</strong> {formatEnumLabel(detail.noticePeriod || 'Immediate')}
                    </p>
                    {langList.length > 0 && (
                      <p className="text-slate-700 mt-1">
                        <strong>Languages:</strong>{' '}
                        {langList.map((l) => `${l.language || l.name}${l.proficiency ? ` (${formatEnumLabel(l.proficiency)})` : ''}`).join(', ')}
                      </p>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* ─── Sticky Footer Action Bar ──────────────────────────────────────── */}
        <div className="px-5 sm:px-7 py-4 border-t border-slate-100 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            {rawPhone && (canShowContact || !onRevealNumber) ? (
              <>
                <a
                  href={`tel:${rawPhone}`}
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl flex items-center gap-1.5 transition"
                >
                  <Phone className="w-3.5 h-3.5" /> Call {formatDisplayPhone(rawPhone)}
                </a>
                <a
                  href={`https://wa.me/91${rawPhone.replace(/\D/g, '').slice(-10)}?text=${encodeURIComponent(
                    `Hello ${detail.firstName}, we reviewed your profile${appliedRoleLabel ? ` for ${appliedRoleLabel}` : ''} on Career Wings.`
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3.5 py-2 bg-[#25D366] hover:bg-[#1EBE5D] text-white font-bold text-xs rounded-xl flex items-center gap-1.5 transition"
                >
                  <MessageCircle className="w-3.5 h-3.5" /> WhatsApp
                </a>
              </>
            ) : onRevealNumber ? (
              <button
                type="button"
                onClick={onRevealNumber}
                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl flex items-center gap-1.5 transition"
              >
                <Phone className="w-3.5 h-3.5" /> View Number
              </button>
            ) : null}

            <button
              type="button"
              onClick={handleDownloadFormattedPDF}
              disabled={downloadingPdf}
              className="px-3.5 py-2 bg-orange-50 hover:bg-orange-100 text-orange-700 border border-orange-200 font-bold text-xs rounded-xl flex items-center gap-1.5 transition disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" /> Resume PDF
            </button>

            <Link
              to={`/employer/candidates/${detail.id}`}
              className="px-3.5 py-2 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 font-semibold text-xs rounded-xl flex items-center gap-1.5 transition"
            >
              <ExternalLink className="w-3.5 h-3.5" /> Full Page View
            </Link>
          </div>

          <div className="flex items-center gap-2">
            {onUpdateStatus && application?.status !== 'REJECTED' && (
              <button
                type="button"
                onClick={() => {
                  onUpdateStatus('REJECTED')
                  onClose()
                }}
                className="px-3.5 py-2 border border-red-200 bg-white hover:bg-red-50 text-red-600 font-bold text-xs rounded-xl flex items-center gap-1 transition"
              >
                <X className="w-3.5 h-3.5" /> Reject
              </button>
            )}
            {onUpdateStatus && application?.status !== 'SHORTLISTED' && (
              <button
                type="button"
                onClick={() => {
                  onUpdateStatus('SHORTLISTED')
                  onClose()
                }}
                className="px-3.5 py-2 border border-emerald-600 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-bold text-xs rounded-xl flex items-center gap-1 transition"
              >
                <Check className="w-3.5 h-3.5" /> Shortlist
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 bg-slate-200/80 hover:bg-slate-300/80 text-slate-800 font-semibold text-xs rounded-xl transition"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

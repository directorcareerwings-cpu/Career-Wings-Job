import React from 'react'
import { Helmet } from 'react-helmet-async'
import type { Job } from '@/types'
import {
  formatJobHtmlBlock,
  normalizeJobTitle,
  normalizeSalaryBounds,
  normalizeWebsiteUrl,
} from '@/lib/jobSeo'

interface JobSchemaProps {
  job: Job
}

const SITE_URL = 'https://careerwings.in'

/**
 * Maps database employment types to standard Schema.org values
 */
function mapEmploymentType(type?: string): string {
  if (!type) return 'FULL_TIME'
  const normalized = type.toUpperCase().replace(/[-\s]/g, '_')
  switch (normalized) {
    case 'FULL_TIME':
    case 'FULLTIME':
      return 'FULL_TIME'
    case 'PART_TIME':
    case 'PARTTIME':
      return 'PART_TIME'
    case 'CONTRACT':
    case 'CONTRACTOR':
      return 'CONTRACTOR'
    case 'FREELANCE':
      return 'CONTRACTOR'
    case 'INTERNSHIP':
    case 'INTERN':
      return 'INTERN'
    case 'TEMPORARY':
    case 'TEMP':
      return 'TEMPORARY'
    case 'VOLUNTEER':
      return 'VOLUNTEER'
    case 'PER_DIEM':
      return 'PER_DIEM'
    default:
      return 'OTHER'
  }
}

function mapSalaryUnitText(period?: string): string {
  const p = (period || 'MONTHLY').toUpperCase()
  if (p === 'YEARLY' || p === 'ANNUAL' || p === 'ANNUALLY') return 'YEAR'
  if (p === 'HOURLY') return 'HOUR'
  if (p === 'WEEKLY') return 'WEEK'
  if (p === 'DAILY') return 'DAY'
  return 'MONTH'
}

function buildFullJobHtmlDescription(job: Job): string {
  const parts: string[] = []
  const mainDesc = formatJobHtmlBlock(job.description)
  if (mainDesc) parts.push(mainDesc)

  const responsibilities = formatJobHtmlBlock(job.responsibilities)
  if (responsibilities) parts.push(`<p><strong>Responsibilities:</strong></p>${responsibilities}`)

  const requirements = formatJobHtmlBlock(job.requirements)
  if (requirements) parts.push(`<p><strong>Requirements:</strong></p>${requirements}`)

  const benefits = formatJobHtmlBlock(job.benefits)
  if (benefits) parts.push(`<p><strong>Benefits:</strong></p>${benefits}`)

  return parts.join('') || '<p>Full job details and online application available on Career Wings.</p>'
}

export default function JobSchema({ job }: JobSchemaProps) {
  const anyJob = job as any
  const cleanTitle = normalizeJobTitle(job.title)
  const isExpired =
    job.status === 'EXPIRED' ||
    job.status === 'CLOSED' ||
    Boolean(job.applicationDeadline && new Date(job.applicationDeadline).getTime() < Date.now()) ||
    Boolean(anyJob.expiresAt && new Date(anyJob.expiresAt).getTime() < Date.now())

  const jobUrl = `${SITE_URL}/jobs/${job.slug}`

  // Always generate Breadcrumbs
  const breadcrumbsSchema = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      {
        '@type': 'ListItem',
        position: 1,
        name: 'Home',
        item: `${SITE_URL}/`,
      },
      {
        '@type': 'ListItem',
        position: 2,
        name: 'Jobs',
        item: `${SITE_URL}/jobs`,
      },
      {
        '@type': 'ListItem',
        position: 3,
        name: cleanTitle,
        item: jobUrl,
      },
    ],
  }

  // Do not emit active JobPosting schema for closed/expired listings
  if (isExpired) {
    return (
      <Helmet>
        <script type="application/ld+json">{JSON.stringify(breadcrumbsSchema)}</script>
      </Helmet>
    )
  }

  const rawDatePosted = job.publishedAt || job.createdAt || new Date().toISOString()
  const datePosted = new Date(rawDatePosted).toISOString()

  const rawValidThrough =
    job.applicationDeadline ||
    anyJob.expiresAt ||
    new Date(new Date(datePosted).getTime() + 60 * 24 * 60 * 60 * 1000).toISOString()
  const validThrough = new Date(rawValidThrough).toISOString()

  const companyName = job.company?.name || 'Career Wings Employer'
  const companyProfileUrl = job.company?.slug ? `${SITE_URL}/companies/${job.company.slug}` : SITE_URL
  const hiringOrg: any = {
    '@type': 'Organization',
    name: companyName,
    sameAs: normalizeWebsiteUrl(job.company?.website, companyProfileUrl),
    logo: job.company?.logo
      ? (job.company.logo.startsWith('http') ? job.company.logo : `${SITE_URL}${job.company.logo}`)
      : `${SITE_URL}/images/logo.png`,
  }

  const workMode = (job.workMode || '').toUpperCase()
  const isRemote = workMode === 'REMOTE'
  const locality =
    job.city ||
    (typeof job.location === 'string' ? job.location : job.location?.city) ||
    'Guwahati'
  const region =
    job.state ||
    (typeof job.location === 'object' ? job.location?.state : null) ||
    'Assam'
  const streetAddress = anyJob.locationText || `${locality}, ${region}, India`

  const jobPostingSchema: any = {
    '@context': 'https://schema.org',
    '@type': 'JobPosting',
    title: cleanTitle,
    description: buildFullJobHtmlDescription(job),
    identifier: {
      '@type': 'PropertyValue',
      name: 'Career Wings',
      value: String(job.id || job._id || job.slug),
    },
    datePosted,
    validThrough,
    employmentType: mapEmploymentType(job.jobType),
    hiringOrganization: hiringOrg,
    url: jobUrl,
  }

  if (job.category?.name) {
    jobPostingSchema.occupationalCategory = job.category.name
  }

  if (isRemote) {
    jobPostingSchema.jobLocationType = 'TELECOMMUTE'
    jobPostingSchema.applicantLocationRequirements = {
      '@type': 'Country',
      name: 'India',
    }
  } else {
    const address: Record<string, string> = {
      '@type': 'PostalAddress',
      streetAddress,
      addressLocality: locality,
      addressRegion: region,
      addressCountry: 'IN',
    }
    const postalCode = anyJob.postalCode || (typeof job.location === 'object' ? (job.location as any)?.postalCode : null)
    if (postalCode) {
      address.postalCode = String(postalCode)
    }
    jobPostingSchema.jobLocation = {
      '@type': 'Place',
      address,
    }
  }

  const { min, max } = normalizeSalaryBounds(job.salaryMin ?? job.minSalary, job.salaryMax ?? job.maxSalary)
  if (job.showSalary !== false && (min > 0 || max > 0)) {
    const unitText = mapSalaryUnitText(job.salaryPeriod)

    const quantValue: any = {
      '@type': 'QuantitativeValue',
      unitText,
    }
    if (min === max) {
      quantValue.value = min
    } else {
      quantValue.minValue = min
      quantValue.maxValue = max
    }

    jobPostingSchema.baseSalary = {
      '@type': 'MonetaryAmount',
      currency: job.salaryCurrency || job.currency || 'INR',
      value: quantValue,
    }
  }

  jobPostingSchema.directApply = job.applicationMethod === 'PORTAL' || !job.applicationUrl

  return (
    <Helmet>
      <script type="application/ld+json">{JSON.stringify(jobPostingSchema)}</script>
      <script type="application/ld+json">{JSON.stringify(breadcrumbsSchema)}</script>
    </Helmet>
  )
}

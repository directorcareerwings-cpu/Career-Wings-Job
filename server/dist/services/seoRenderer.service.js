"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.renderSeoHtmlForPath = exports.isCrawlerUserAgent = exports.CRAWLER_USER_AGENT_REGEX = exports.getClientIndexHtmlTemplate = exports.FALLBACK_SEO_HTML = exports.resolveClientDistDir = void 0;
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
const prisma_1 = require("../lib/prisma");
const uploadedAssetStore_1 = require("../lib/uploadedAssetStore");
const seo_service_1 = require("./seo.service");
const resolveClientDistDir = () => {
    const potentialClientDirs = [
        path_1.default.join(process.cwd(), 'client', 'dist'),
        path_1.default.resolve(__dirname, '../../../client/dist'),
        path_1.default.resolve(__dirname, '../../client/dist'),
        path_1.default.resolve(__dirname, '../client/dist'),
        path_1.default.join(process.cwd(), 'dist'),
    ];
    return potentialClientDirs.find((dir) => fs_1.default.existsSync(path_1.default.join(dir, 'index.html')));
};
exports.resolveClientDistDir = resolveClientDistDir;
exports.FALLBACK_SEO_HTML = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>Career Wings — Jobs in Guwahati, Assam &amp; Northeast India</title>
  </head>
  <body><div id="root"></div></body>
</html>`;
let cachedTemplateHtml = null;
let cachedTemplatePath = null;
let cachedTemplateMtimeMs = 0;
const getClientIndexHtmlTemplate = () => {
    const clientDistDir = (0, exports.resolveClientDistDir)();
    if (!clientDistDir)
        return exports.FALLBACK_SEO_HTML;
    const indexPath = path_1.default.join(clientDistDir, 'index.html');
    try {
        const stat = fs_1.default.statSync(indexPath);
        if (cachedTemplateHtml && cachedTemplatePath === indexPath && cachedTemplateMtimeMs === stat.mtimeMs) {
            return cachedTemplateHtml;
        }
        cachedTemplateHtml = fs_1.default.readFileSync(indexPath, 'utf-8');
        cachedTemplatePath = indexPath;
        cachedTemplateMtimeMs = stat.mtimeMs;
        return cachedTemplateHtml;
    }
    catch {
        return exports.FALLBACK_SEO_HTML;
    }
};
exports.getClientIndexHtmlTemplate = getClientIndexHtmlTemplate;
const SITE_NAME = 'Career Wings';
const DEFAULT_SITE_URL = 'https://careerwings.in';
const DEFAULT_OG_IMAGE = `${DEFAULT_SITE_URL}/og-image.jpg`;
exports.CRAWLER_USER_AGENT_REGEX = /(Googlebot|Google-InspectionTool|GoogleOther|Google-Extended|APIs-Google|AdsBot-Google|Storebot-Google|Feedfetcher-Google|Google-Read-Aloud|bingbot|Slurp|DuckDuckBot|Baiduspider|YandexBot|facebot|facebookexternalhit|Twitterbot|LinkedInBot|WhatsApp|Slackbot|TelegramBot|Applebot|Pinterestbot|Discordbot|SchemaValidator|W3C_Validator|Chrome-Lighthouse|HeadlessChrome)/i;
const isCrawlerUserAgent = (userAgent) => Boolean(userAgent && exports.CRAWLER_USER_AGENT_REGEX.test(userAgent));
exports.isCrawlerUserAgent = isCrawlerUserAgent;
const escapeHtml = (str) => String(str)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
const toAbsoluteUrl = (rawUrl, siteUrl, fallback = DEFAULT_OG_IMAGE) => {
    if (!rawUrl || !rawUrl.trim())
        return fallback;
    const trimmed = rawUrl.trim();
    if (/^https?:\/\//i.test(trimmed))
        return trimmed;
    return `${siteUrl}${trimmed.startsWith('/') ? '' : '/'}${trimmed}`;
};
const normalizePath = (rawPath) => {
    const pathOnly = String(rawPath || '/').split('?')[0].split('#')[0] || '/';
    const withLeading = pathOnly.startsWith('/') ? pathOnly : `/${pathOnly}`;
    return withLeading !== '/' ? withLeading.replace(/\/+$/, '') : '/';
};
const PRIVATE_ROUTE_REGEX = /^\/(admin|employer|dashboard|candidate|profile|my-applications|saved-jobs|job-alerts|notifications|subscription|my-package|payments|settings|messages|career-tools|checkout|forgot-password|reset-password)(\/|$)/i;
const buildHomeSchemas = (siteUrl) => [
    {
        '@context': 'https://schema.org',
        '@type': 'Organization',
        '@id': `${siteUrl}/#organization`,
        name: SITE_NAME,
        url: `${siteUrl}/`,
        logo: `${siteUrl}/images/logo.png`,
        description: "Northeast India's premier job portal connecting skilled candidates with verified employers across Assam, Meghalaya, and Pan-India.",
        address: {
            '@type': 'PostalAddress',
            streetAddress: 'Zoo Road Tiniali, Hriday Ranjan Path, By Lane 6, House No 5',
            addressLocality: 'Guwahati',
            addressRegion: 'Assam',
            postalCode: '781003',
            addressCountry: 'IN',
        },
        contactPoint: {
            '@type': 'ContactPoint',
            telephone: '+91-8876211864',
            contactType: 'customer support',
            email: 'info@careerwings.in',
            areaServed: 'IN',
        },
    },
    {
        '@context': 'https://schema.org',
        '@type': 'WebSite',
        '@id': `${siteUrl}/#website`,
        url: `${siteUrl}/`,
        name: SITE_NAME,
        publisher: { '@id': `${siteUrl}/#organization` },
        potentialAction: {
            '@type': 'SearchAction',
            target: `${siteUrl}/jobs?keyword={search_term_string}`,
            'query-input': 'required name=search_term_string',
        },
    },
];
const toAbsoluteCanonical = (rawUrl, siteUrl, fallbackPath) => {
    const raw = (rawUrl || fallbackPath || '/').trim();
    if (/^https?:\/\//i.test(raw))
        return raw;
    return `${siteUrl}${raw.startsWith('/') ? '' : '/'}${raw}`;
};
const sanitizeSsrHtml = (html) => String(html || '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|src)\s*=\s*(["'])\s*javascript:[^"']*\2/gi, '$1="#"');
const formatJobTypeLabel = (type) => {
    const t = String(type || 'FULL_TIME').toUpperCase();
    if (t === 'PART_TIME')
        return 'Part Time';
    if (t === 'CONTRACT' || t === 'CONTRACTOR')
        return 'Contract';
    if (t === 'INTERNSHIP' || t === 'INTERN')
        return 'Internship';
    if (t === 'FREELANCE')
        return 'Freelance';
    return 'Full Time';
};
const formatWorkModeLabel = (mode) => {
    const m = String(mode || 'ON_SITE').toUpperCase();
    if (m === 'REMOTE')
        return 'Remote';
    if (m === 'HYBRID')
        return 'Hybrid';
    return 'On-site';
};
const buildSsrJobBodyHtml = (job, isExpired, siteUrl) => {
    const cleanTitle = (0, seo_service_1.normalizeJobTitleForSeo)(job.title);
    const companyName = job.company?.name || 'Career Wings Employer';
    const city = job.city || job.location?.city || 'Guwahati';
    const state = job.state || job.location?.state || 'Assam';
    const locationText = job.locationText || `${city}, ${state}, India`;
    const jobTypeLabel = formatJobTypeLabel(job.jobType);
    const workModeLabel = formatWorkModeLabel(job.workMode);
    const rawMin = Number(job.salaryMin ?? 0);
    const rawMax = Number(job.salaryMax ?? 0);
    const lo = rawMin > 0 && rawMax > 0 ? Math.min(rawMin, rawMax) : rawMin || rawMax;
    const hi = rawMin > 0 && rawMax > 0 ? Math.max(rawMin, rawMax) : rawMin || rawMax;
    const periodLabel = String(job.salaryPeriod || 'MONTHLY').toUpperCase() === 'YEARLY' ? 'year' : 'month';
    const salaryText = job.showSalary !== false && lo > 0
        ? lo === hi
            ? `₹${lo.toLocaleString('en-IN')} / ${periodLabel}`
            : `₹${lo.toLocaleString('en-IN')} - ₹${hi.toLocaleString('en-IN')} / ${periodLabel}`
        : 'As per company norms';
    const expMin = job.experienceMin ?? 0;
    const expMax = job.experienceMax ?? 0;
    const expText = expMax > 0 ? `${expMin} - ${expMax} years` : `${expMin}+ years`;
    const postedDate = new Date(job.publishedAt || job.createdAt || Date.now()).toISOString().split('T')[0];
    const validThroughDate = new Date(job.applicationDeadline ||
        job.expiresAt ||
        new Date(job.publishedAt || job.createdAt || Date.now()).getTime() + 60 * 24 * 60 * 60 * 1000)
        .toISOString()
        .split('T')[0];
    const descParts = [];
    const mainDesc = (0, seo_service_1.cleanJobDescriptionForSchema)(job.description);
    if (mainDesc)
        descParts.push(mainDesc);
    const respHtml = (0, seo_service_1.cleanJobDescriptionForSchema)(job.responsibilities);
    if (respHtml)
        descParts.push(`<h2>Responsibilities</h2>${respHtml}`);
    const reqHtml = (0, seo_service_1.cleanJobDescriptionForSchema)(job.requirements);
    if (reqHtml)
        descParts.push(`<h2>Requirements</h2>${reqHtml}`);
    const benHtml = (0, seo_service_1.cleanJobDescriptionForSchema)(job.benefits);
    if (benHtml)
        descParts.push(`<h2>Benefits</h2>${benHtml}`);
    const descHtml = sanitizeSsrHtml(descParts.join('') || '<p>Full job details and online application available on Career Wings.</p>');
    const skillsHtml = Array.isArray(job.jobSkills) && job.jobSkills.length > 0
        ? `<section style="margin-top:20px;"><h2>Required Skills</h2><p>${job.jobSkills
            .map((js) => escapeHtml(js.skill?.name || ''))
            .filter(Boolean)
            .join(', ')}</p></section>`
        : '';
    return `<main style="max-width:920px;margin:32px auto;padding:0 16px;font-family:'Plus Jakarta Sans',system-ui,-apple-system,sans-serif;color:#0f172a;line-height:1.6;">
    <nav aria-label="Breadcrumb" style="font-size:13px;color:#475569;margin-bottom:16px;">
      <a href="${siteUrl}/">Home</a> &rsaquo; <a href="${siteUrl}/jobs">Jobs</a> &rsaquo; <span>${escapeHtml(cleanTitle)}</span>
    </nav>
    <article style="background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;padding:24px;">
      ${isExpired
        ? `<div style="background:#fffbeb;border:1px solid #fde68a;color:#92400e;padding:12px 16px;border-radius:10px;margin-bottom:16px;font-size:14px;"><strong>Notice:</strong> This job vacancy has expired or is no longer accepting new applications.</div>`
        : ''}
      <h1 style="font-size:26px;font-weight:700;margin:0 0 8px 0;color:#0f172a;">${escapeHtml(cleanTitle)}</h1>
      <p style="font-size:16px;font-weight:600;color:#2563eb;margin:0 0 16px 0;">${escapeHtml(companyName)}</p>
      <dl style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px;background:#f8fafc;padding:16px;border-radius:12px;margin:0 0 20px 0;font-size:14px;">
        <div><dt style="color:#64748b;font-size:12px;">Location</dt><dd style="margin:2px 0 0 0;font-weight:600;">${escapeHtml(locationText)}</dd></div>
        <div><dt style="color:#64748b;font-size:12px;">Employment Type</dt><dd style="margin:2px 0 0 0;font-weight:600;">${escapeHtml(jobTypeLabel)}</dd></div>
        <div><dt style="color:#64748b;font-size:12px;">Work Mode</dt><dd style="margin:2px 0 0 0;font-weight:600;">${escapeHtml(workModeLabel)}</dd></div>
        <div><dt style="color:#64748b;font-size:12px;">Salary</dt><dd style="margin:2px 0 0 0;font-weight:600;">${escapeHtml(salaryText)}</dd></div>
        <div><dt style="color:#64748b;font-size:12px;">Experience</dt><dd style="margin:2px 0 0 0;font-weight:600;">${escapeHtml(expText)}</dd></div>
        <div><dt style="color:#64748b;font-size:12px;">Posted / Apply By</dt><dd style="margin:2px 0 0 0;font-weight:600;">${escapeHtml(postedDate)} (Valid through ${escapeHtml(validThroughDate)})</dd></div>
      </dl>
      <section><h2>Job Description</h2>${descHtml}</section>
      ${skillsHtml}
      <div style="margin-top:24px;padding-top:16px;border-top:1px solid #e2e8f0;display:flex;gap:12px;flex-wrap:wrap;">
        ${isExpired
        ? `<span style="padding:10px 18px;border-radius:10px;background:#f1f5f9;color:#64748b;font-weight:600;">Applications Closed</span>`
        : `<a href="${siteUrl}/jobs/${escapeHtml(job.slug)}?apply=true" style="display:inline-block;padding:10px 20px;border-radius:10px;background:#ea580c;color:#ffffff;font-weight:700;text-decoration:none;">Apply Now</a>`}
        <a href="${siteUrl}/jobs" style="display:inline-block;padding:10px 18px;border-radius:10px;border:1px solid #cbd5e1;color:#334155;font-weight:600;text-decoration:none;">Browse More Jobs</a>
      </div>
    </article>
  </main>`;
};
const renderSeoHtmlForPath = async (rawPath, htmlTemplate, options) => {
    const includeBodyHtml = options?.includeBodyHtml !== false;
    const settings = await (0, seo_service_1.getOrCreateSeoGlobalSettings)().catch(() => null);
    const siteUrl = (0, seo_service_1.resolveProductionSiteUrl)(settings?.siteUrl);
    const cleanPath = normalizePath(rawPath);
    const verificationRow = await prisma_1.prisma.adminSetting
        .findUnique({ where: { key: 'GOOGLE_SITE_VERIFICATION' } })
        .catch(() => null);
    const verificationToken = verificationRow?.value?.trim() || '';
    if (PRIVATE_ROUTE_REGEX.test(cleanPath)) {
        const safeRobots = 'noindex,nofollow';
        let html = htmlTemplate
            .replace(/<meta\s+name="robots"[^>]*>/gi, '')
            .replace(/<link\s+rel="canonical"[^>]*>/gi, '')
            .replace(/<script\s+type="application\/ld\+json">[\s\S]*?<\/script>/gi, '');
        const tags = [
            `<meta data-rh="true" name="robots" content="${safeRobots}" />`,
            verificationToken ? `<meta data-rh="true" name="google-site-verification" content="${escapeHtml(verificationToken)}" />` : '',
        ]
            .filter(Boolean)
            .join('\n    ');
        html = html.replace('</head>', `    ${tags}\n  </head>`);
        return { statusCode: 200, html };
    }
    const seoPage = await prisma_1.prisma.seoPage
        .findUnique({ where: { url: cleanPath } })
        .catch(() => null);
    let resolved = {
        statusCode: 200,
        title: seoPage?.seoTitle || 'Jobs in Guwahati, Assam & Northeast India | Career Wings',
        description: seoPage?.seoDescription ||
            'Career Wings is Northeast India’s premier job portal. Browse thousands of verified jobs in Guwahati, Assam & Northeast India with zero placement fees.',
        canonicalUrl: toAbsoluteCanonical(seoPage?.canonicalUrl, siteUrl, cleanPath),
        robots: seoPage && !seoPage.isIndexable
            ? 'noindex,nofollow'
            : 'index,follow,max-image-preview:large,max-snippet:-1,max-video-preview:-1',
        ogType: 'website',
        ogImage: toAbsoluteUrl(seoPage?.ogImage, siteUrl, `${siteUrl}/og-image.jpg`),
        schemas: cleanPath === '/' ? buildHomeSchemas(siteUrl) : [],
    };
    const categoryAltMatch = cleanPath.match(/^\/jobs\/category\/([^/]+)$/);
    const jobMatch = categoryAltMatch ? null : cleanPath.match(/^\/jobs\/([^/]+)$/);
    const companyMatch = cleanPath.match(/^\/companies\/([^/]+)$/);
    const blogMatch = cleanPath.match(/^\/blog\/([^/]+)$/);
    const categoryMatch = categoryAltMatch || cleanPath.match(/^\/categories\/([^/]+)$/);
    const locationSlugMatch = cleanPath.match(/^\/locations\/([^/]+)$/);
    const jobsInMatch = cleanPath.match(/^\/jobs-in-([^/]+)$/);
    if (jobMatch) {
        const slug = decodeURIComponent(jobMatch[1]);
        const job = await prisma_1.prisma.job
            .findUnique({
            where: { slug },
            include: {
                company: true,
                location: true,
                category: true,
                jobSkills: { include: { skill: true } },
            },
        })
            .catch(() => null);
        if (!job || job.deletedAt || ['DRAFT', 'PENDING', 'REJECTED'].includes(job.status)) {
            resolved = {
                ...resolved,
                statusCode: 404,
                title: 'Job Not Found | Career Wings',
                description: 'This job listing is no longer available on Career Wings.',
                robots: 'noindex,nofollow',
                schemas: [],
                bodyHtml: `<main style="max-width:720px;margin:48px auto;padding:0 16px;font-family:system-ui,sans-serif;text-align:center;"><h1>Job Not Found</h1><p>This job listing is no longer available on Career Wings.</p><p><a href="${siteUrl}/jobs">Browse Active Jobs</a></p></main>`,
            };
        }
        else {
            const isExpired = (job.status !== 'PUBLISHED' && job.status !== 'FEATURED') ||
                Boolean(job.applicationDeadline && new Date(job.applicationDeadline).getTime() < Date.now()) ||
                Boolean(job.expiresAt && new Date(job.expiresAt).getTime() < Date.now());
            const cleanTitle = (0, seo_service_1.normalizeJobTitleForSeo)(job.title);
            const companyName = job.company?.name || 'Career Wings Employer';
            if (job.company) {
                const resolvedLogo = await (0, uploadedAssetStore_1.resolveEffectiveCompanyLogo)(job.company);
                job.company = { ...job.company, logo: resolvedLogo.logo };
            }
            const city = job.city || job.location?.city || 'Guwahati';
            const state = job.state || job.location?.state || 'Assam';
            resolved = {
                statusCode: 200,
                title: seoPage?.seoTitle || job.seoTitle || `${cleanTitle} at ${companyName} | Career Wings`,
                description: seoPage?.seoDescription ||
                    job.seoDescription ||
                    `${cleanTitle} vacancy at ${companyName} in ${city}, ${state}. Apply online on Career Wings.`,
                canonicalUrl: `${siteUrl}/jobs/${job.slug}`,
                robots: isExpired
                    ? 'noindex,nofollow'
                    : 'index,follow,max-image-preview:large,max-snippet:-1,max-video-preview:-1',
                ogType: 'website',
                ogImage: toAbsoluteUrl(job.company?.logo || seoPage?.ogImage, siteUrl, `${siteUrl}/og-image.jpg`),
                schemas: isExpired
                    ? [(0, seo_service_1.buildJobBreadcrumbsSchema)(job, siteUrl)]
                    : [(0, seo_service_1.buildJobPostingSchema)(job, siteUrl), (0, seo_service_1.buildJobBreadcrumbsSchema)(job, siteUrl)],
                bodyHtml: includeBodyHtml ? buildSsrJobBodyHtml(job, isExpired, siteUrl) : undefined,
            };
        }
    }
    else if (includeBodyHtml && (cleanPath === '/' || cleanPath === '/jobs')) {
        const now = new Date();
        const recentJobs = await prisma_1.prisma.job
            .findMany({
            where: {
                status: { in: ['PUBLISHED', 'FEATURED'] },
                deletedAt: null,
                AND: [
                    { OR: [{ applicationDeadline: null }, { applicationDeadline: { gt: now } }] },
                    { OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
                ],
            },
            include: { company: { select: { name: true } } },
            orderBy: [{ isFeatured: 'desc' }, { publishedAt: 'desc' }],
            take: 20,
        })
            .catch(() => []);
        const listItems = recentJobs
            .map((j) => `<li style="margin-bottom:8px;"><a href="${siteUrl}/jobs/${escapeHtml(j.slug)}">${escapeHtml((0, seo_service_1.normalizeJobTitleForSeo)(j.title))}</a> — ${escapeHtml(j.company?.name || 'Career Wings')} (${escapeHtml(j.city || 'Guwahati')}, ${escapeHtml(j.state || 'Assam')})</li>`)
            .join('');
        resolved.bodyHtml = `<main style="max-width:960px;margin:32px auto;padding:0 16px;font-family:'Plus Jakarta Sans',system-ui,sans-serif;color:#0f172a;">
      <h1>${escapeHtml(resolved.title)}</h1>
      <p>${escapeHtml(resolved.description)}</p>
      <nav style="margin:12px 0;display:flex;gap:14px;flex-wrap:wrap;">
        <a href="${siteUrl}/jobs">All Jobs</a>
        <a href="${siteUrl}/companies">Companies</a>
        <a href="${siteUrl}/categories">Categories</a>
        <a href="${siteUrl}/locations">Locations</a>
        <a href="${siteUrl}/blog">Blog</a>
      </nav>
      ${listItems ? `<section><h2>Latest Verified Job Openings</h2><ul>${listItems}</ul></section>` : ''}
    </main>`;
    }
    else if (companyMatch) {
        const slug = decodeURIComponent(companyMatch[1]);
        const company = await prisma_1.prisma.company
            .findUnique({ where: { slug } })
            .catch(() => null);
        if (!company || company.deletedAt) {
            resolved = {
                ...resolved,
                statusCode: 404,
                title: 'Company Not Found | Career Wings',
                description: 'The requested employer profile was not found on Career Wings.',
                robots: 'noindex,nofollow',
                schemas: [],
            };
        }
        else {
            const resolvedLogo = await (0, uploadedAssetStore_1.resolveEffectiveCompanyLogo)(company);
            const effectiveCompanyLogo = resolvedLogo.logo;
            const compUrl = `${siteUrl}/companies/${company.slug}`;
            resolved = {
                statusCode: 200,
                title: seoPage?.seoTitle || `${company.name} Careers & Job Vacancies | Career Wings`,
                description: seoPage?.seoDescription ||
                    company.description?.slice(0, 155) ||
                    `Explore open job vacancies at ${company.name} in Guwahati & Northeast India on Career Wings.`,
                canonicalUrl: compUrl,
                robots: 'index,follow,max-image-preview:large,max-snippet:-1,max-video-preview:-1',
                ogType: 'website',
                ogImage: toAbsoluteUrl(effectiveCompanyLogo, siteUrl, `${siteUrl}/og-image.jpg`),
                schemas: [
                    {
                        '@context': 'https://schema.org',
                        '@type': 'Organization',
                        name: company.name,
                        url: company.website || compUrl,
                        logo: toAbsoluteUrl(effectiveCompanyLogo, siteUrl, `${siteUrl}/images/logo.png`),
                        description: company.description || `Careers at ${company.name} on Career Wings.`,
                    },
                    {
                        '@context': 'https://schema.org',
                        '@type': 'BreadcrumbList',
                        itemListElement: [
                            { '@type': 'ListItem', position: 1, name: 'Home', item: `${siteUrl}/` },
                            { '@type': 'ListItem', position: 2, name: 'Companies', item: `${siteUrl}/companies` },
                            { '@type': 'ListItem', position: 3, name: company.name, item: compUrl },
                        ],
                    },
                ],
            };
        }
    }
    else if (blogMatch) {
        const slug = decodeURIComponent(blogMatch[1]);
        const post = await prisma_1.prisma.blogPost
            .findUnique({ where: { slug } })
            .catch(() => null);
        if (!post || !post.isPublished) {
            resolved = {
                ...resolved,
                statusCode: 404,
                title: 'Article Not Found | Career Wings Blog',
                description: 'The requested career guide or blog article was not found.',
                robots: 'noindex,nofollow',
                schemas: [],
            };
        }
        else {
            const postUrl = `${siteUrl}/blog/${post.slug}`;
            const coverUrl = toAbsoluteUrl(post.coverImage, siteUrl, `${siteUrl}/og-image.jpg`);
            resolved = {
                statusCode: 200,
                title: seoPage?.seoTitle || `${post.title} | Career Wings Blog`,
                description: seoPage?.seoDescription || post.excerpt.slice(0, 160),
                canonicalUrl: postUrl,
                robots: 'index,follow,max-image-preview:large,max-snippet:-1,max-video-preview:-1',
                ogType: 'article',
                ogImage: coverUrl,
                schemas: [
                    {
                        '@context': 'https://schema.org',
                        '@type': 'BlogPosting',
                        headline: post.title,
                        description: post.excerpt,
                        image: coverUrl,
                        datePublished: (post.publishedAt || post.createdAt).toISOString(),
                        dateModified: post.updatedAt.toISOString(),
                        author: {
                            '@type': 'Person',
                            name: post.authorName || 'Career Wings Editorial Team',
                        },
                        publisher: {
                            '@type': 'Organization',
                            name: SITE_NAME,
                            logo: { '@type': 'ImageObject', url: `${siteUrl}/images/logo.png` },
                        },
                        mainEntityOfPage: { '@type': 'WebPage', '@id': postUrl },
                    },
                    {
                        '@context': 'https://schema.org',
                        '@type': 'BreadcrumbList',
                        itemListElement: [
                            { '@type': 'ListItem', position: 1, name: 'Home', item: `${siteUrl}/` },
                            { '@type': 'ListItem', position: 2, name: 'Blog', item: `${siteUrl}/blog` },
                            { '@type': 'ListItem', position: 3, name: post.title, item: postUrl },
                        ],
                    },
                ],
            };
        }
    }
    else if (categoryMatch) {
        const slug = decodeURIComponent(categoryMatch[1]);
        const category = await prisma_1.prisma.category.findUnique({ where: { slug } }).catch(() => null);
        if (category) {
            const catUrl = `${siteUrl}${cleanPath}`;
            resolved.title = seoPage?.seoTitle || `${category.name} Jobs in Guwahati & Northeast | Career Wings`;
            resolved.description =
                seoPage?.seoDescription ||
                    `Find verified ${category.name} job openings in Guwahati, Assam & Northeast India on Career Wings.`;
            resolved.canonicalUrl = catUrl;
            resolved.schemas = [
                {
                    '@context': 'https://schema.org',
                    '@type': 'BreadcrumbList',
                    itemListElement: [
                        { '@type': 'ListItem', position: 1, name: 'Home', item: `${siteUrl}/` },
                        { '@type': 'ListItem', position: 2, name: 'Categories', item: `${siteUrl}/categories` },
                        { '@type': 'ListItem', position: 3, name: category.name, item: catUrl },
                    ],
                },
            ];
        }
    }
    else if (locationSlugMatch || jobsInMatch) {
        const slugOrCity = decodeURIComponent((locationSlugMatch || jobsInMatch)[1]);
        const location = await prisma_1.prisma.location
            .findFirst({
            where: {
                OR: [
                    { slug: slugOrCity },
                    { city: { contains: slugOrCity.replace(/-/g, ' ') } },
                ],
            },
        })
            .catch(() => null);
        const cityLabel = location?.city || slugOrCity.replace(/-/g, ' ');
        const stateLabel = location?.state || 'Assam';
        const locUrl = `${siteUrl}${cleanPath}`;
        resolved.title = seoPage?.seoTitle || `Jobs in ${cityLabel}, ${stateLabel} | Career Wings`;
        resolved.description =
            seoPage?.seoDescription ||
                `Explore verified job vacancies in ${cityLabel}, ${stateLabel}. Direct recruitment with zero placement fees on Career Wings.`;
        resolved.canonicalUrl = locUrl;
        resolved.schemas = [
            {
                '@context': 'https://schema.org',
                '@type': 'BreadcrumbList',
                itemListElement: [
                    { '@type': 'ListItem', position: 1, name: 'Home', item: `${siteUrl}/` },
                    { '@type': 'ListItem', position: 2, name: 'Locations', item: `${siteUrl}/locations` },
                    { '@type': 'ListItem', position: 3, name: `${cityLabel}, ${stateLabel}`, item: locUrl },
                ],
            },
        ];
    }
    else if (seoPage?.structuredData) {
        try {
            const parsed = JSON.parse(seoPage.structuredData);
            resolved.schemas = Array.isArray(parsed) ? parsed : [parsed];
        }
        catch { }
    }
    let html = htmlTemplate;
    const safeTitle = escapeHtml(resolved.title);
    const safeDesc = escapeHtml(resolved.description);
    const safeCanonical = escapeHtml(resolved.canonicalUrl);
    const safeImage = escapeHtml(resolved.ogImage);
    const safeRobots = escapeHtml(resolved.robots);
    // Strip baseline meta/title/canonical/schema tags before injecting route-accurate metadata
    html = html
        .replace(/<title>[\s\S]*?<\/title>/i, `<title data-rh="true">${safeTitle}</title>`)
        .replace(/<meta\s+name="description"[^>]*>/gi, '')
        .replace(/<meta\s+name="robots"[^>]*>/gi, '')
        .replace(/<link\s+rel="canonical"[^>]*>/gi, '')
        .replace(/<meta\s+property="og:(title|description|type|url|image)"[^>]*>/gi, '')
        .replace(/<meta\s+name="twitter:(title|description|image)"[^>]*>/gi, '')
        .replace(/<meta\s+name="google-site-verification"[^>]*>/gi, '')
        .replace(/<script\s+type="application\/ld\+json">[\s\S]*?<\/script>/gi, '');
    const schemaScripts = resolved.schemas
        .map((s) => `<script data-rh="true" type="application/ld+json">${JSON.stringify(s).replace(/<\/script/gi, '<\\/script')}</script>`)
        .join('\n    ');
    const injectedTags = [
        `<meta data-rh="true" name="description" content="${safeDesc}" />`,
        `<meta data-rh="true" name="robots" content="${safeRobots}" />`,
        `<link data-rh="true" rel="canonical" href="${safeCanonical}" />`,
        verificationToken ? `<meta data-rh="true" name="google-site-verification" content="${escapeHtml(verificationToken)}" />` : '',
        `<meta data-rh="true" property="og:title" content="${safeTitle}" />`,
        `<meta data-rh="true" property="og:description" content="${safeDesc}" />`,
        `<meta data-rh="true" property="og:type" content="${resolved.ogType}" />`,
        `<meta data-rh="true" property="og:url" content="${safeCanonical}" />`,
        `<meta data-rh="true" property="og:image" content="${safeImage}" />`,
        `<meta data-rh="true" name="twitter:title" content="${safeTitle}" />`,
        `<meta data-rh="true" name="twitter:description" content="${safeDesc}" />`,
        `<meta data-rh="true" name="twitter:image" content="${safeImage}" />`,
        schemaScripts,
    ]
        .filter(Boolean)
        .join('\n    ');
    html = html.replace('</head>', `    ${injectedTags}\n  </head>`);
    if (includeBodyHtml && resolved.bodyHtml) {
        html = html.replace(/<div\s+id=["']root["']\s*>\s*<\/div>/i, `<div id="root">${resolved.bodyHtml}</div>`);
    }
    return { statusCode: resolved.statusCode, html };
};
exports.renderSeoHtmlForPath = renderSeoHtmlForPath;
//# sourceMappingURL=seoRenderer.service.js.map
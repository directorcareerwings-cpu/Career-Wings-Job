"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.inspectUrlWithGoogleSearchConsole = exports.submitUrlToGoogleIndexingApi = exports.processIndexingQueueBatch = exports.submitUrlsToIndexNow = exports.enqueueAllActiveJobsForIndexing = exports.enqueueUrlsForIndexing = exports.validateRobotsTxtContent = exports.generateMasterSitemapXml = exports.generateSectionSitemapXml = exports.generateSitemapIndexXml = exports.getAllJobSchemasValidation = exports.regenerateJobSchemaAndAudit = exports.onBlogDeleted = exports.onBlogPublished = exports.onJobRemovedOrExpired = exports.onJobPublished = exports.validateJobPostingSchema = exports.buildJobBreadcrumbsSchema = exports.buildJobPostingSchema = exports.normalizeJobTitleForSeo = exports.cleanJobDescriptionForSchema = exports.mapEmploymentTypeToSchema = exports.ensureSeoCatalogInitialized = exports.syncAllPublicPagesToCatalog = exports.calculatePageSeoAudit = exports.getSafeRobotsTxt = exports.getOrCreateSeoGlobalSettings = exports.invalidateSeoGlobalSettingsCache = exports.buildDefaultRobotsTxt = exports.resolveProductionSiteUrl = exports.invalidatePublicBlogCaches = exports.invalidatePublicJobCaches = void 0;
const prisma_1 = require("../lib/prisma");
const crypto_1 = __importDefault(require("crypto"));
const memoryCache_1 = require("../lib/memoryCache");
const invalidatePublicJobCaches = () => {
    (0, memoryCache_1.invalidateCache)('public_jobs');
    (0, memoryCache_1.invalidateCache)('public_featured_jobs');
    (0, memoryCache_1.invalidateCache)('public_similar_jobs');
    (0, memoryCache_1.invalidateCache)('public_stats');
    (0, memoryCache_1.invalidateCache)('public_top_companies');
    (0, memoryCache_1.invalidateCache)('public_companies');
    (0, memoryCache_1.invalidateCache)('public_categories');
    (0, memoryCache_1.invalidateCache)('public_locations');
    (0, memoryCache_1.invalidateCache)('seo_html:');
    (0, memoryCache_1.invalidateCache)('sitemap_xml:');
};
exports.invalidatePublicJobCaches = invalidatePublicJobCaches;
const invalidatePublicBlogCaches = () => {
    (0, memoryCache_1.invalidateCache)('public_blog_list');
    (0, memoryCache_1.invalidateCache)('seo_html:');
    (0, memoryCache_1.invalidateCache)('sitemap_xml:');
};
exports.invalidatePublicBlogCaches = invalidatePublicBlogCaches;
// ─── 1. GLOBAL SETTINGS ───────────────────────────────────────────────────────
const DEFAULT_SITE_URL = 'https://careerwings.in';
const isLocalHostUrl = (url) => Boolean(url && /(localhost|127\.0\.0\.1|0\.0\.0\.0|192\.168\.|10\.)/i.test(url));
const resolveProductionSiteUrl = (raw) => {
    const candidate = (raw || process.env.CLIENT_URL || DEFAULT_SITE_URL).trim().replace(/\/+$/, '');
    if (!candidate || isLocalHostUrl(candidate)) {
        return DEFAULT_SITE_URL;
    }
    return candidate.replace(/^https?:\/\/www\.careerwings\.in/i, 'https://careerwings.in');
};
exports.resolveProductionSiteUrl = resolveProductionSiteUrl;
const buildDefaultRobotsTxt = (siteUrl) => `User-agent: *
Allow: /
Allow: /api/jobs
Allow: /api/companies
Allow: /api/categories
Allow: /api/locations
Allow: /api/blog
Allow: /api/settings
Allow: /api/stats
Allow: /api/packages
Allow: /api/cool-places
Allow: /api/education-master
Disallow: /api/admin/
Disallow: /api/auth/
Disallow: /api/candidate/
Disallow: /api/employer/
Disallow: /api/payments/
Disallow: /api/chat/
Disallow: /api/setup-db
Disallow: /api/init-db

Sitemap: ${siteUrl}/sitemap.xml
Sitemap: ${siteUrl}/sitemap-index.xml`;
exports.buildDefaultRobotsTxt = buildDefaultRobotsTxt;
const escapeXml = (str) => String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
let activeSeoSyncPromise = null;
let activeGlobalSettingsPromise = null;
let lastKnownRobotsTxt = null;
const invalidateSeoGlobalSettingsCache = (updatedRobotsTxt) => {
    (0, memoryCache_1.invalidateCache)('seo_global_settings');
    if (typeof updatedRobotsTxt === 'string' && updatedRobotsTxt.trim()) {
        lastKnownRobotsTxt = updatedRobotsTxt;
    }
    else if (updatedRobotsTxt === null) {
        lastKnownRobotsTxt = null;
    }
};
exports.invalidateSeoGlobalSettingsCache = invalidateSeoGlobalSettingsCache;
const getOrCreateSeoGlobalSettings = async () => {
    const cached = (0, memoryCache_1.getCached)('seo_global_settings');
    if (cached) {
        if (cached.robotsTxtContent)
            lastKnownRobotsTxt = cached.robotsTxtContent;
        return cached;
    }
    if (activeGlobalSettingsPromise) {
        return activeGlobalSettingsPromise;
    }
    const loadFromDb = async () => {
        let settings = await prisma_1.prisma.seoGlobalSetting.findUnique({
            where: { key: 'GLOBAL' },
        });
        const targetSiteUrl = (0, exports.resolveProductionSiteUrl)(process.env.CLIENT_URL);
        if (!settings) {
            settings = await prisma_1.prisma.seoGlobalSetting.upsert({
                where: { key: 'GLOBAL' },
                update: {},
                create: {
                    key: 'GLOBAL',
                    enableSeo: true,
                    enableSitemap: true,
                    enableIndexing: true,
                    defaultRobotsPolicy: 'index,follow',
                    defaultCanonicalPolicy: 'self',
                    autoSubmitPublishedJobs: true,
                    autoUpdateSitemap: true,
                    siteUrl: targetSiteUrl,
                    robotsTxtContent: (0, exports.buildDefaultRobotsTxt)(targetSiteUrl),
                },
            });
        }
        else {
            const needsSiteUrlHeal = isLocalHostUrl(settings.siteUrl) || /www\.careerwings\.in/i.test(settings.siteUrl || '');
            const hasLegacyBlanketApiDisallow = Boolean(settings.robotsTxtContent &&
                /^\s*Disallow:\s*\/api\/\s*$/im.test(settings.robotsTxtContent) &&
                !/Disallow:\s*\/api\/admin\//im.test(settings.robotsTxtContent));
            // Strip private frontend page rules that hide noindex tags from crawlers
            const hasLegacyPrivatePageDisallow = Boolean(settings.robotsTxtContent &&
                /^\s*Disallow:\s*\/forgot-password\s*$/im.test(settings.robotsTxtContent) &&
                /^\s*Disallow:\s*\/reset-password\s*$/im.test(settings.robotsTxtContent) &&
                /^\s*Disallow:\s*\/checkout\s*$/im.test(settings.robotsTxtContent));
            const needsRobotsHeal = !settings.robotsTxtContent ||
                isLocalHostUrl(settings.robotsTxtContent) ||
                hasLegacyBlanketApiDisallow ||
                hasLegacyPrivatePageDisallow;
            if (needsSiteUrlHeal || needsRobotsHeal) {
                const healedSiteUrl = (0, exports.resolveProductionSiteUrl)(settings.siteUrl);
                let healedRobots = settings.robotsTxtContent && !hasLegacyBlanketApiDisallow
                    ? isLocalHostUrl(settings.robotsTxtContent)
                        ? settings.robotsTxtContent.replace(/https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?/gi, healedSiteUrl)
                        : settings.robotsTxtContent
                    : (0, exports.buildDefaultRobotsTxt)(healedSiteUrl);
                if (hasLegacyPrivatePageDisallow) {
                    healedRobots = healedRobots
                        .split(/\r?\n/)
                        .filter((line) => !/^\s*Disallow:\s*\/(?:admin\/|dashboard\/|employer\/|candidate\/|checkout|forgot-password|reset-password)\s*$/i.test(line))
                        .join('\n');
                }
                settings = await prisma_1.prisma.seoGlobalSetting.update({
                    where: { key: 'GLOBAL' },
                    data: {
                        siteUrl: healedSiteUrl,
                        robotsTxtContent: healedRobots,
                    },
                });
            }
        }
        if (settings.robotsTxtContent) {
            lastKnownRobotsTxt = settings.robotsTxtContent;
        }
        (0, memoryCache_1.setCached)('seo_global_settings', settings, 300);
        return settings;
    };
    let dbTimer;
    const dbLookupPromise = loadFromDb();
    dbLookupPromise.catch(() => { });
    activeGlobalSettingsPromise = Promise.race([
        dbLookupPromise,
        new Promise((_, reject) => {
            dbTimer = setTimeout(() => reject(new Error('SEO global settings lookup timed out')), 3000);
        }),
    ]).finally(() => {
        if (dbTimer)
            clearTimeout(dbTimer);
        activeGlobalSettingsPromise = null;
    });
    return activeGlobalSettingsPromise;
};
exports.getOrCreateSeoGlobalSettings = getOrCreateSeoGlobalSettings;
/**
 * Always returns valid robots.txt content within a bounded DB timeout so search
 * crawlers never receive a 5xx server error on /robots.txt.
 */
const getSafeRobotsTxt = async (timeoutMs = 1500) => {
    const cached = (0, memoryCache_1.getCached)('seo_global_settings');
    if (cached?.robotsTxtContent) {
        lastKnownRobotsTxt = cached.robotsTxtContent;
        return cached.robotsTxtContent;
    }
    let timer;
    try {
        const settingsPromise = (0, exports.getOrCreateSeoGlobalSettings)();
        settingsPromise.catch(() => { });
        const settings = await Promise.race([
            settingsPromise,
            new Promise((resolve) => {
                timer = setTimeout(() => resolve(null), timeoutMs);
            }),
        ]);
        if (settings?.robotsTxtContent) {
            return settings.robotsTxtContent;
        }
    }
    catch (err) {
        console.warn('robots.txt DB lookup fallback active:', err?.message || err);
    }
    finally {
        if (timer)
            clearTimeout(timer);
    }
    return lastKnownRobotsTxt || (0, exports.buildDefaultRobotsTxt)((0, exports.resolveProductionSiteUrl)(process.env.CLIENT_URL));
};
exports.getSafeRobotsTxt = getSafeRobotsTxt;
// ─── 2. SEO HEALTH CHECKER / AUDITOR ─────────────────────────────────────────
const calculatePageSeoAudit = (page) => {
    let score = 100;
    const passedChecks = [];
    const warnings = [];
    const failedChecks = [];
    const recommendations = [];
    const title = (page.seoTitle || '').trim();
    const desc = (page.seoDescription || '').trim();
    // 1. Title Tag Check
    if (!title) {
        score -= 25;
        failedChecks.push('Missing Title Tag');
        recommendations.push('Add an SEO title tag with targeted keywords and company/portal branding.');
    }
    else if (title.length < 30) {
        score -= 10;
        warnings.push(`Title tag is brief (${title.length} characters)`);
        recommendations.push('Expand title tag to 30-60 characters for optimal click-through rates.');
    }
    else if (title.length > 65) {
        score -= 5;
        warnings.push(`Title tag may truncate in search (${title.length} characters)`);
        recommendations.push('Keep title tag under 60-65 characters so it is not clipped in Google SERPs.');
    }
    else {
        passedChecks.push(`Optimal Title length (${title.length} chars)`);
    }
    // 2. Meta Description Check
    if (!desc) {
        score -= 20;
        failedChecks.push('Missing Meta Description');
        recommendations.push('Provide a compelling meta description summarizing page contents.');
    }
    else if (desc.length < 80) {
        score -= 8;
        warnings.push(`Meta description is short (${desc.length} characters)`);
        recommendations.push('Aim for 120-160 characters in meta description for higher Google CTR.');
    }
    else if (desc.length > 165) {
        score -= 5;
        warnings.push(`Meta description is slightly long (${desc.length} characters)`);
        recommendations.push('Meta description should ideally stay within 120-160 characters.');
    }
    else {
        passedChecks.push(`Optimal Meta Description length (${desc.length} chars)`);
    }
    // 3. Canonical URL
    if (!page.canonicalUrl) {
        score -= 15;
        warnings.push('No explicit Canonical URL defined');
        recommendations.push('Specify a canonical URL to avoid duplicate content penalties.');
    }
    else {
        passedChecks.push('Valid Canonical URL configured');
    }
    // 4. Indexing & Sitemap Alignment
    if (page.isIndexable && !page.inSitemap) {
        score -= 8;
        warnings.push('Page is indexable but excluded from sitemap');
        recommendations.push('Include this page in XML sitemaps to ensure search engine discovery.');
    }
    else if (!page.isIndexable && page.inSitemap) {
        score -= 15;
        failedChecks.push('Conflict: Page is marked noindex but included in sitemap');
        recommendations.push('Remove noindex pages from XML sitemaps to prevent crawl waste.');
    }
    else if (page.isIndexable && page.inSitemap) {
        passedChecks.push('Indexable & included in XML Sitemap');
    }
    else {
        passedChecks.push('Noindex directive properly excluded from sitemap');
    }
    // 5. Open Graph & Social Cards
    if (page.ogTitle || page.ogDescription || page.ogImage) {
        passedChecks.push('Social OpenGraph tags configured');
    }
    else {
        score -= 5;
        warnings.push('Missing OpenGraph social preview tags');
        recommendations.push('Configure OG title, description, and image for rich social sharing previews.');
    }
    // 6. Structured Data
    if (page.structuredData) {
        try {
            JSON.parse(page.structuredData);
            passedChecks.push('Valid JSON-LD Structured Data Schema');
        }
        catch {
            score -= 10;
            failedChecks.push('Malformed JSON in Structured Data field');
            recommendations.push('Fix JSON syntax error in structured data schema.');
        }
    }
    else {
        if (page.url.startsWith('/jobs/')) {
            score -= 10;
            warnings.push('JobPosting Schema recommended for job detail page');
            recommendations.push('Add JobPosting structured data to qualify for Google for Jobs rich snippets.');
        }
    }
    const finalScore = Math.max(0, Math.min(100, score));
    return {
        score: finalScore,
        passedChecks,
        warnings,
        failedChecks,
        recommendations,
    };
};
exports.calculatePageSeoAudit = calculatePageSeoAudit;
// ─── 3. SYNC ALL PUBLIC PAGES INTO CATALOG ────────────────────────────────────
const syncAllPublicPagesToCatalog = async () => {
    const settings = await (0, exports.getOrCreateSeoGlobalSettings)();
    const siteUrl = settings.siteUrl.replace(/\/$/, '');
    // 1. Static Pages
    const staticPages = [
        {
            url: '/',
            name: 'Home Page',
            pageType: 'HOMEPAGE',
            seoTitle: 'Career Wings — Find Top Jobs in Guwahati, Assam & Northeast India',
            seoDescription: 'Career Wings connects skilled job seekers with top employers in Assam and Northeast India. Search thousands of verified jobs and apply today.',
            sitemapPriority: 1.0,
            sitemapChangeFreq: 'daily',
        },
        {
            url: '/jobs',
            name: 'Browse All Jobs',
            pageType: 'JOB_LISTING',
            seoTitle: 'Browse Jobs in Assam, Northeast & All India | Career Wings',
            seoDescription: 'Find verified full-time, remote, hybrid, and contract jobs in Guwahati, Assam, and across Northeast India on Career Wings.',
            sitemapPriority: 0.9,
            sitemapChangeFreq: 'hourly',
        },
        {
            url: '/companies',
            name: 'Companies Directory',
            pageType: 'COMPANY_LISTING',
            seoTitle: 'Top Hiring Companies in Assam & Northeast India | Career Wings',
            seoDescription: 'Explore verified hiring companies, corporate profiles, open positions, and work culture in Assam on Career Wings.',
            sitemapPriority: 0.8,
            sitemapChangeFreq: 'daily',
        },
        {
            url: '/categories',
            name: 'Job Categories Directory',
            pageType: 'CATEGORY_LISTING',
            seoTitle: 'Explore Jobs by Category & Industry | Career Wings',
            seoDescription: 'Browse jobs by categories: IT & Software, Banking, Healthcare, Education, Sales, and more on Career Wings.',
            sitemapPriority: 0.8,
            sitemapChangeFreq: 'weekly',
        },
        {
            url: '/locations',
            name: 'Job Locations Directory',
            pageType: 'LOCATION_LISTING',
            seoTitle: 'Jobs by Location — Guwahati, Dibrugarh, Silchar, Shillong',
            seoDescription: 'Find jobs by city and state across Assam and Northeast India. Browse top vacancies in your preferred location.',
            sitemapPriority: 0.8,
            sitemapChangeFreq: 'weekly',
        },
        {
            url: '/blog',
            name: 'Career Wings Blog',
            pageType: 'BLOG_LISTING',
            seoTitle: 'Career Wings Blog — Career Advice, Resume Tips & Job Insights',
            seoDescription: 'Expert career advice, resume guides, interview preparation, and recruitment trends across Assam and Northeast India.',
            sitemapPriority: 0.8,
            sitemapChangeFreq: 'daily',
        },
        {
            url: '/pricing',
            name: 'Pricing & Packages',
            pageType: 'STATIC_PAGE',
            seoTitle: 'Pricing & Subscription Plans for Candidates & Employers | Career Wings',
            seoDescription: 'Transparent pricing for job seekers and recruiters. Choose the best plan to boost your career or hire top talent faster.',
            sitemapPriority: 0.7,
            sitemapChangeFreq: 'weekly',
        },
        {
            url: '/about',
            name: 'About Career Wings',
            pageType: 'STATIC_PAGE',
            seoTitle: 'About Us — Empowering Northeast India’s Workforce | Career Wings',
            seoDescription: 'Learn how Career Wings is bridging talent and opportunity across Assam and Northeast India.',
            sitemapPriority: 0.6,
            sitemapChangeFreq: 'monthly',
        },
        {
            url: '/contact',
            name: 'Contact Us',
            pageType: 'STATIC_PAGE',
            seoTitle: 'Contact Career Wings Support & Recruitment Team',
            seoDescription: 'Get in touch with Career Wings for assistance, corporate inquiries, or partnership opportunities.',
            sitemapPriority: 0.5,
            sitemapChangeFreq: 'monthly',
        },
        {
            url: '/privacy-policy',
            name: 'Privacy Policy',
            pageType: 'STATIC_PAGE',
            seoTitle: 'Privacy Policy | Career Wings Job Portal',
            seoDescription: 'Read the privacy policy of Career Wings regarding how candidate and employer data is handled securely.',
            sitemapPriority: 0.3,
            sitemapChangeFreq: 'monthly',
        },
        {
            url: '/terms-of-service',
            name: 'Terms of Service',
            pageType: 'STATIC_PAGE',
            seoTitle: 'Terms of Service | Career Wings Job Portal',
            seoDescription: 'Terms and conditions governing the use of Career Wings recruitment and job discovery platform.',
            sitemapPriority: 0.3,
            sitemapChangeFreq: 'monthly',
        },
        {
            url: '/refund-policy',
            name: 'Refund & Cancellation Policy',
            pageType: 'STATIC_PAGE',
            seoTitle: 'Refund Policy | Career Wings',
            seoDescription: 'Refund and cancellation guidelines for subscriptions and packages on Career Wings.',
            sitemapPriority: 0.3,
            sitemapChangeFreq: 'monthly',
        },
        // Custom SEO Landing Pages
        {
            url: '/jobs-in-guwahati',
            name: 'Jobs in Guwahati SEO Landing',
            pageType: 'SEO_LANDING',
            seoTitle: 'Jobs in Guwahati, Assam — Latest Vacancies & Hiring | Career Wings',
            seoDescription: 'Find urgent job openings in Guwahati for freshers and experienced candidates. Apply directly on Career Wings.',
            sitemapPriority: 0.9,
            sitemapChangeFreq: 'daily',
        },
        {
            url: '/jobs-in-assam',
            name: 'Jobs in Assam SEO Landing',
            pageType: 'SEO_LANDING',
            seoTitle: 'Jobs in Assam — Government & Private Sector Careers | Career Wings',
            seoDescription: 'Explore private and corporate jobs across Assam. Top companies hiring in Guwahati, Silchar, Dibrugarh, and Jorhat.',
            sitemapPriority: 0.9,
            sitemapChangeFreq: 'daily',
        },
        {
            url: '/jobs/category/it-software',
            name: 'IT & Software Jobs SEO Landing',
            pageType: 'SEO_LANDING',
            seoTitle: 'IT & Software Developer Jobs in Guwahati & Assam | Career Wings',
            seoDescription: 'Apply to high-paying software engineering, web development, and IT support jobs in Guwahati, Assam.',
            sitemapPriority: 0.8,
            sitemapChangeFreq: 'daily',
        },
    ];
    for (const page of staticPages) {
        const audit = (0, exports.calculatePageSeoAudit)({
            url: page.url,
            seoTitle: page.seoTitle,
            seoDescription: page.seoDescription,
            canonicalUrl: page.url,
            isIndexable: true,
            inSitemap: true,
        });
        await prisma_1.prisma.seoPage.upsert({
            where: { url: page.url },
            update: {
                name: page.name,
                pageType: page.pageType,
                sitemapPriority: page.sitemapPriority,
                sitemapChangeFreq: page.sitemapChangeFreq,
                seoScore: audit.score,
                seoAuditResults: JSON.stringify(audit),
            },
            create: {
                url: page.url,
                name: page.name,
                pageType: page.pageType,
                seoTitle: page.seoTitle,
                seoDescription: page.seoDescription,
                canonicalUrl: page.url,
                sitemapPriority: page.sitemapPriority,
                sitemapChangeFreq: page.sitemapChangeFreq,
                isIndexable: true,
                isFollowable: true,
                inSitemap: true,
                seoScore: audit.score,
                seoAuditResults: JSON.stringify(audit),
            },
        });
    }
    // 2. Published Jobs (strictly active and non-expired)
    const now = new Date();
    const jobs = await prisma_1.prisma.job.findMany({
        where: {
            status: { in: ['PUBLISHED', 'FEATURED'] },
            deletedAt: null,
            AND: [
                { OR: [{ applicationDeadline: null }, { applicationDeadline: { gt: now } }] },
                { OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
            ],
        },
        include: {
            company: true,
            location: true,
            category: true,
        },
    });
    const activeJobUrls = new Set();
    for (const job of jobs) {
        const jobUrl = `/jobs/${job.slug}`;
        activeJobUrls.add(jobUrl);
        const cleanJobTitle = (0, exports.normalizeJobTitleForSeo)(job.title);
        const companyName = job.company?.name || 'Top Employer';
        const locationCity = job.city || job.location?.city || 'Guwahati';
        const locationState = job.state || job.location?.state || 'Assam';
        const defaultTitle = job.seoTitle || `${cleanJobTitle} at ${companyName} — Jobs in ${locationCity}, ${locationState}`;
        const defaultDesc = job.seoDescription ||
            `Apply for ${cleanJobTitle} vacancy at ${companyName} in ${locationCity}, ${locationState}. ${job.experienceMin !== null && job.experienceMin !== undefined ? `${job.experienceMin}+ yrs experience.` : ''} Apply online on Career Wings.`;
        const jobSchema = (0, exports.buildJobPostingSchema)(job, siteUrl);
        const audit = (0, exports.calculatePageSeoAudit)({
            url: jobUrl,
            seoTitle: defaultTitle,
            seoDescription: defaultDesc,
            canonicalUrl: jobUrl,
            isIndexable: true,
            inSitemap: true,
            structuredData: JSON.stringify(jobSchema),
        });
        await prisma_1.prisma.seoPage.upsert({
            where: { url: jobUrl },
            update: {
                name: `${cleanJobTitle} — ${companyName}`,
                pageType: 'JOB_DETAIL',
                entityId: job.id,
                isIndexable: true,
                isFollowable: true,
                inSitemap: true,
                seoScore: audit.score,
                seoAuditResults: JSON.stringify(audit),
                structuredData: JSON.stringify(jobSchema),
            },
            create: {
                url: jobUrl,
                name: `${cleanJobTitle} — ${companyName}`,
                pageType: 'JOB_DETAIL',
                entityId: job.id,
                seoTitle: defaultTitle,
                seoDescription: defaultDesc,
                canonicalUrl: jobUrl,
                isIndexable: true,
                isFollowable: true,
                inSitemap: true,
                sitemapPriority: 0.8,
                sitemapChangeFreq: 'weekly',
                structuredData: JSON.stringify(jobSchema),
                seoScore: audit.score,
                seoAuditResults: JSON.stringify(audit),
            },
        });
    }
    // Prune orphaned/hard-deleted/expired JOB_DETAIL rows so 404 URLs never stay in sitemaps
    const existingJobPages = await prisma_1.prisma.seoPage.findMany({
        where: {
            pageType: 'JOB_DETAIL',
            OR: [{ isIndexable: true }, { inSitemap: true }],
        },
        select: { id: true, url: true },
    });
    const staleJobPageIds = existingJobPages
        .filter((p) => !activeJobUrls.has(p.url))
        .map((p) => p.id);
    if (staleJobPageIds.length > 0) {
        await prisma_1.prisma.seoPage.updateMany({
            where: { id: { in: staleJobPageIds } },
            data: {
                isIndexable: false,
                inSitemap: false,
                indexStatus: 'NOT_INDEXED',
            },
        });
    }
    // 3. Companies
    const companies = await prisma_1.prisma.company.findMany({
        where: { deletedAt: null },
    });
    const activeCompanyUrls = new Set();
    for (const comp of companies) {
        const compUrl = `/companies/${comp.slug}`;
        activeCompanyUrls.add(compUrl);
        const compTitle = `${comp.name} Careers, Jobs & Company Profile | Career Wings`;
        const compDesc = `Explore open vacancies, job opportunities, and company information for ${comp.name} in Assam and Northeast India.`;
        const audit = (0, exports.calculatePageSeoAudit)({
            url: compUrl,
            seoTitle: compTitle,
            seoDescription: compDesc,
            canonicalUrl: compUrl,
            isIndexable: true,
            inSitemap: true,
        });
        await prisma_1.prisma.seoPage.upsert({
            where: { url: compUrl },
            update: {
                name: `${comp.name} Profile`,
                pageType: 'COMPANY_DETAIL',
                entityId: comp.id,
                isIndexable: true,
                isFollowable: true,
                inSitemap: true,
                seoScore: audit.score,
                seoAuditResults: JSON.stringify(audit),
            },
            create: {
                url: compUrl,
                name: `${comp.name} Profile`,
                pageType: 'COMPANY_DETAIL',
                entityId: comp.id,
                seoTitle: compTitle,
                seoDescription: compDesc,
                canonicalUrl: compUrl,
                isIndexable: true,
                isFollowable: true,
                inSitemap: true,
                sitemapPriority: 0.7,
                sitemapChangeFreq: 'weekly',
                seoScore: audit.score,
                seoAuditResults: JSON.stringify(audit),
            },
        });
    }
    const existingCompanyPages = await prisma_1.prisma.seoPage.findMany({
        where: {
            pageType: 'COMPANY_DETAIL',
            OR: [{ isIndexable: true }, { inSitemap: true }],
        },
        select: { id: true, url: true },
    });
    const staleCompanyPageIds = existingCompanyPages
        .filter((p) => !activeCompanyUrls.has(p.url))
        .map((p) => p.id);
    if (staleCompanyPageIds.length > 0) {
        await prisma_1.prisma.seoPage.updateMany({
            where: { id: { in: staleCompanyPageIds } },
            data: {
                isIndexable: false,
                inSitemap: false,
                indexStatus: 'NOT_INDEXED',
            },
        });
    }
    // 4. Categories
    const categories = await prisma_1.prisma.category.findMany({
        where: { isActive: true },
    });
    for (const cat of categories) {
        const catUrl = `/categories/${cat.slug}`;
        const catTitle = `${cat.name} Jobs in Assam & Northeast India | Career Wings`;
        const catDesc = `Find the latest ${cat.name} job vacancies in Guwahati and Assam. Discover top hiring companies and apply online.`;
        const audit = (0, exports.calculatePageSeoAudit)({
            url: catUrl,
            seoTitle: catTitle,
            seoDescription: catDesc,
            canonicalUrl: catUrl,
            isIndexable: true,
            inSitemap: true,
        });
        await prisma_1.prisma.seoPage.upsert({
            where: { url: catUrl },
            update: {
                name: `${cat.name} Category`,
                pageType: 'CATEGORY_DETAIL',
                entityId: cat.id,
                seoScore: audit.score,
                seoAuditResults: JSON.stringify(audit),
            },
            create: {
                url: catUrl,
                name: `${cat.name} Category`,
                pageType: 'CATEGORY_DETAIL',
                entityId: cat.id,
                seoTitle: catTitle,
                seoDescription: catDesc,
                canonicalUrl: catUrl,
                isIndexable: true,
                isFollowable: true,
                inSitemap: true,
                sitemapPriority: 0.6,
                sitemapChangeFreq: 'weekly',
                seoScore: audit.score,
                seoAuditResults: JSON.stringify(audit),
            },
        });
    }
    // 5. Locations
    const locations = await prisma_1.prisma.location.findMany();
    for (const loc of locations) {
        const locUrl = `/locations/${loc.slug}`;
        const locTitle = `Jobs in ${loc.city}, ${loc.state} — Latest Vacancies | Career Wings`;
        const locDesc = `Browse all active jobs and vacancies in ${loc.city}, ${loc.state}. Connect with verified recruiters on Career Wings.`;
        const audit = (0, exports.calculatePageSeoAudit)({
            url: locUrl,
            seoTitle: locTitle,
            seoDescription: locDesc,
            canonicalUrl: locUrl,
            isIndexable: true,
            inSitemap: true,
        });
        await prisma_1.prisma.seoPage.upsert({
            where: { url: locUrl },
            update: {
                name: `Jobs in ${loc.city}`,
                pageType: 'LOCATION_DETAIL',
                entityId: loc.id,
                seoScore: audit.score,
                seoAuditResults: JSON.stringify(audit),
            },
            create: {
                url: locUrl,
                name: `Jobs in ${loc.city}`,
                pageType: 'LOCATION_DETAIL',
                entityId: loc.id,
                seoTitle: locTitle,
                seoDescription: locDesc,
                canonicalUrl: locUrl,
                isIndexable: true,
                isFollowable: true,
                inSitemap: true,
                sitemapPriority: 0.6,
                sitemapChangeFreq: 'weekly',
                seoScore: audit.score,
                seoAuditResults: JSON.stringify(audit),
            },
        });
    }
    // Mark expired, closed, rejected, or deleted jobs as non-indexable and remove from sitemap
    const inactiveJobs = await prisma_1.prisma.job.findMany({
        where: {
            OR: [
                { deletedAt: { not: null } },
                { status: { notIn: ['PUBLISHED', 'FEATURED'] } },
                { applicationDeadline: { lte: now } },
                { expiresAt: { lte: now } },
            ],
        },
        select: { slug: true },
    });
    if (inactiveJobs.length > 0) {
        const inactiveUrls = inactiveJobs.map((j) => `/jobs/${j.slug}`);
        await prisma_1.prisma.seoPage.updateMany({
            where: { url: { in: inactiveUrls } },
            data: {
                isIndexable: false,
                inSitemap: false,
                indexStatus: 'NOT_INDEXED',
            },
        });
    }
    // 6. Published Blog Posts
    try {
        const blogPosts = await prisma_1.prisma.blogPost.findMany({
            where: { isPublished: true },
        });
        const activeBlogUrls = new Set();
        for (const post of blogPosts) {
            const postUrl = `/blog/${post.slug}`;
            activeBlogUrls.add(postUrl);
            const postTitle = `${post.title} | Career Wings Blog`;
            const postDesc = (post.excerpt || post.title).slice(0, 160);
            const ogImg = post.coverImage
                ? (post.coverImage.startsWith('http') ? post.coverImage : `${siteUrl}${post.coverImage}`)
                : `${siteUrl}/og-image.jpg`;
            const blogSchema = {
                '@context': 'https://schema.org',
                '@type': 'BlogPosting',
                headline: post.title,
                description: postDesc,
                image: ogImg,
                datePublished: (post.publishedAt || post.createdAt).toISOString(),
                dateModified: post.updatedAt.toISOString(),
                author: {
                    '@type': 'Person',
                    name: post.authorName || 'Career Wings Editorial Team',
                },
                publisher: {
                    '@type': 'Organization',
                    name: 'Career Wings',
                    logo: { '@type': 'ImageObject', url: `${siteUrl}/images/logo.png` },
                },
                mainEntityOfPage: { '@type': 'WebPage', '@id': `${siteUrl}${postUrl}` },
            };
            const audit = (0, exports.calculatePageSeoAudit)({
                url: postUrl,
                seoTitle: postTitle,
                seoDescription: postDesc,
                canonicalUrl: postUrl,
                isIndexable: true,
                inSitemap: true,
                structuredData: JSON.stringify(blogSchema),
                ogTitle: postTitle,
                ogDescription: postDesc,
                ogImage: ogImg,
            });
            await prisma_1.prisma.seoPage.upsert({
                where: { url: postUrl },
                update: {
                    name: post.title,
                    pageType: 'BLOG_POST',
                    entityId: post.id,
                    isIndexable: true,
                    inSitemap: true,
                    seoScore: audit.score,
                    seoAuditResults: JSON.stringify(audit),
                    structuredData: JSON.stringify(blogSchema),
                    ogImage: ogImg,
                },
                create: {
                    url: postUrl,
                    name: post.title,
                    pageType: 'BLOG_POST',
                    entityId: post.id,
                    seoTitle: postTitle,
                    seoDescription: postDesc,
                    canonicalUrl: postUrl,
                    ogTitle: postTitle,
                    ogDescription: postDesc,
                    ogImage: ogImg,
                    isIndexable: true,
                    isFollowable: true,
                    inSitemap: true,
                    sitemapPriority: 0.7,
                    sitemapChangeFreq: 'weekly',
                    structuredData: JSON.stringify(blogSchema),
                    seoScore: audit.score,
                    seoAuditResults: JSON.stringify(audit),
                },
            });
        }
        const existingBlogPages = await prisma_1.prisma.seoPage.findMany({
            where: {
                pageType: 'BLOG_POST',
                OR: [{ isIndexable: true }, { inSitemap: true }],
            },
            select: { id: true, url: true },
        });
        const staleBlogIds = existingBlogPages
            .filter((p) => !activeBlogUrls.has(p.url))
            .map((p) => p.id);
        if (staleBlogIds.length > 0) {
            await prisma_1.prisma.seoPage.updateMany({
                where: { id: { in: staleBlogIds } },
                data: { isIndexable: false, inSitemap: false, indexStatus: 'NOT_INDEXED' },
            });
        }
    }
    catch (blogSyncErr) {
        console.warn('SEO blog catalog sync notice:', blogSyncErr);
    }
    return { success: true, message: 'SEO Page catalog synced successfully' };
};
exports.syncAllPublicPagesToCatalog = syncAllPublicPagesToCatalog;
const ensureSeoCatalogInitialized = async () => {
    const count = await prisma_1.prisma.seoPage.count().catch(() => 0);
    if (count > 0)
        return;
    if (!activeSeoSyncPromise) {
        activeSeoSyncPromise = (0, exports.syncAllPublicPagesToCatalog)().finally(() => {
            activeSeoSyncPromise = null;
        });
    }
    await activeSeoSyncPromise;
};
exports.ensureSeoCatalogInitialized = ensureSeoCatalogInitialized;
// ─── 3B. SCHEMA.ORG JOBPOSTING ENGINE & VALIDATOR ───────────────────────────
const mapEmploymentTypeToSchema = (type) => {
    if (!type)
        return 'FULL_TIME';
    const norm = type.toUpperCase().replace(/[-\s]/g, '_');
    if (norm === 'CONTRACT' || norm === 'FREELANCE' || norm === 'CONTRACTOR')
        return 'CONTRACTOR';
    if (norm === 'INTERNSHIP' || norm === 'INTERN')
        return 'INTERN';
    if (norm === 'PART_TIME')
        return 'PART_TIME';
    if (norm === 'TEMPORARY' || norm === 'TEMP')
        return 'TEMPORARY';
    if (norm === 'VOLUNTEER')
        return 'VOLUNTEER';
    if (norm === 'PER_DIEM')
        return 'PER_DIEM';
    if (norm === 'OTHER')
        return 'OTHER';
    return 'FULL_TIME';
};
exports.mapEmploymentTypeToSchema = mapEmploymentTypeToSchema;
const cleanJobDescriptionForSchema = (raw) => {
    if (!raw)
        return '';
    let cleaned = raw
        .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
        .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, '')
        .replace(/<iframe\b[^<]*(?:(?!<\/iframe>)<[^<]*)*<\/iframe>/gi, '')
        .replace(/<noscript\b[^<]*(?:(?!<\/noscript>)<[^<]*)*<\/noscript>/gi, '')
        .trim();
    if (!cleaned)
        return '';
    if (!/<(p|div|ul|ol|li|br|h[1-6])\b/i.test(cleaned)) {
        cleaned = cleaned
            .split(/\n\n+/)
            .map((p) => `<p>${p.replace(/\n/g, '<br/>')}</p>`)
            .join('');
    }
    return cleaned;
};
exports.cleanJobDescriptionForSchema = cleanJobDescriptionForSchema;
const mapSalaryUnitToSchema = (period) => {
    const p = (period || 'MONTHLY').toUpperCase();
    if (p === 'YEARLY' || p === 'ANNUAL' || p === 'ANNUALLY')
        return 'YEAR';
    if (p === 'HOURLY')
        return 'HOUR';
    if (p === 'WEEKLY')
        return 'WEEK';
    if (p === 'DAILY')
        return 'DAY';
    return 'MONTH';
};
const TITLE_ACRONYMS = new Set([
    'HR', 'IT', 'CSE', 'BPO', 'KPO', 'MIS', 'SEO', 'SEM', 'SMM', 'UI', 'UX', 'QA',
    'GST', 'TDS', 'CRM', 'ERP', 'GM', 'AGM', 'DGM', 'CEO', 'CTO', 'CFO', 'COO',
    'VP', 'AVP', 'AI', 'ML', 'CA', 'CS', 'ICWA', 'CMA', 'LLB', 'LLM', 'MBA', 'BBA',
    'MCA', 'BCA', 'BTECH', 'MTECH', 'RN', 'ICU', 'OPD', 'OT', 'NICU', 'EPC', 'FMCG',
    'BFSI', 'NBFC', 'CNC', 'CAD', 'CAM', 'PHP', 'SQL', 'AWS', 'API', 'AC', 'HV',
    'LV', 'MEP', 'BD', 'BDE', 'BDM', 'TL', 'PRO', 'PA', 'EA', 'ASM', 'RSM', 'TSM',
    'ZSM', 'DTP', 'MIS', 'TALLY', 'ERP', 'KYC', 'AML', 'R&D', 'PR', 'CSR', 'EHS',
]);
const normalizeJobTitleForSeo = (rawTitle) => {
    const collapsed = String(rawTitle || '').replace(/\s+/g, ' ').trim();
    if (!collapsed)
        return 'Job Opening';
    const lettersOnly = collapsed.replace(/[^A-Za-z]/g, '');
    const isAllCaps = lettersOnly.length >= 3 && lettersOnly === lettersOnly.toUpperCase();
    if (!isAllCaps)
        return collapsed;
    return collapsed
        .split(' ')
        .map((word) => {
        const stripped = word.replace(/[^A-Za-z0-9&]/g, '').toUpperCase();
        if (TITLE_ACRONYMS.has(stripped)) {
            return word.toUpperCase();
        }
        return word.replace(/[A-Za-z]+/g, (part) => {
            const up = part.toUpperCase();
            if (TITLE_ACRONYMS.has(up))
                return up;
            return part.charAt(0).toUpperCase() + part.slice(1).toLowerCase();
        });
    })
        .join(' ');
};
exports.normalizeJobTitleForSeo = normalizeJobTitleForSeo;
const normalizeWebsiteUrl = (rawUrl, fallback) => {
    const trimmed = String(rawUrl || '').trim();
    if (!trimmed)
        return fallback;
    if (/^https?:\/\//i.test(trimmed))
        return trimmed;
    if (/^[a-z0-9.-]+\.[a-z]{2,}(\/.*)?$/i.test(trimmed))
        return `https://${trimmed}`;
    return fallback;
};
const buildJobPostingSchema = (job, siteUrl) => {
    const companyName = job.company?.name || 'Career Wings Verified Employer';
    const companyProfileUrl = job.company?.slug ? `${siteUrl}/companies/${job.company.slug}` : siteUrl;
    const locationCity = job.city || job.location?.city || 'Guwahati';
    const locationState = job.state || job.location?.state || 'Assam';
    const streetAddress = job.locationText || `${locationCity}, ${locationState}, India`;
    const cleanTitle = (0, exports.normalizeJobTitleForSeo)(job.title);
    const datePosted = job.publishedAt
        ? new Date(job.publishedAt).toISOString()
        : new Date(job.createdAt || Date.now()).toISOString();
    const validThrough = job.applicationDeadline
        ? new Date(job.applicationDeadline).toISOString()
        : job.expiresAt
            ? new Date(job.expiresAt).toISOString()
            : new Date(new Date(datePosted).getTime() + 60 * 24 * 60 * 60 * 1000).toISOString();
    const logoUrl = job.company?.logo
        ? (job.company.logo.startsWith('http') ? job.company.logo : `${siteUrl}${job.company.logo}`)
        : `${siteUrl}/images/logo.png`;
    const descriptionParts = [];
    const mainDesc = (0, exports.cleanJobDescriptionForSchema)(job.description);
    if (mainDesc)
        descriptionParts.push(mainDesc);
    const respHtml = (0, exports.cleanJobDescriptionForSchema)(job.responsibilities);
    if (respHtml)
        descriptionParts.push(`<p><strong>Responsibilities:</strong></p>${respHtml}`);
    const reqHtml = (0, exports.cleanJobDescriptionForSchema)(job.requirements);
    if (reqHtml)
        descriptionParts.push(`<p><strong>Requirements:</strong></p>${reqHtml}`);
    const benHtml = (0, exports.cleanJobDescriptionForSchema)(job.benefits);
    if (benHtml)
        descriptionParts.push(`<p><strong>Benefits:</strong></p>${benHtml}`);
    const fullDescription = descriptionParts.join('') || '<p>Detailed job description and online application available on Career Wings.</p>';
    const schema = {
        '@context': 'https://schema.org',
        '@type': 'JobPosting',
        title: cleanTitle,
        description: fullDescription,
        identifier: {
            '@type': 'PropertyValue',
            name: 'Career Wings',
            value: String(job.id || job.slug),
        },
        datePosted,
        validThrough,
        employmentType: (0, exports.mapEmploymentTypeToSchema)(job.jobType),
        hiringOrganization: {
            '@type': 'Organization',
            name: companyName,
            sameAs: normalizeWebsiteUrl(job.company?.website, companyProfileUrl),
            logo: logoUrl,
        },
        url: `${siteUrl}/jobs/${job.slug}`,
    };
    if (job.category?.name) {
        schema.occupationalCategory = job.category.name;
    }
    // Location logic: Google strictly reserves TELECOMMUTE for 100% remote jobs (never HYBRID)
    const workMode = (job.workMode || '').toUpperCase();
    if (workMode === 'REMOTE') {
        schema.jobLocationType = 'TELECOMMUTE';
        schema.applicantLocationRequirements = {
            '@type': 'Country',
            name: 'India',
        };
    }
    else {
        const postalAddress = {
            '@type': 'PostalAddress',
            streetAddress,
            addressLocality: locationCity,
            addressRegion: locationState,
            addressCountry: 'IN',
        };
        const postalCode = job.postalCode || job.location?.postalCode;
        if (postalCode) {
            postalAddress.postalCode = String(postalCode);
        }
        schema.jobLocation = {
            '@type': 'Place',
            address: postalAddress,
        };
    }
    // Salary logic
    const minSal = Number(job.salaryMin ?? 0);
    const maxSal = Number(job.salaryMax ?? 0);
    if (job.showSalary !== false && (minSal > 0 || maxSal > 0)) {
        const min = minSal > 0 ? minSal : maxSal;
        const max = maxSal > 0 ? maxSal : minSal;
        const unitText = mapSalaryUnitToSchema(job.salaryPeriod);
        const quantValue = {
            '@type': 'QuantitativeValue',
            unitText,
        };
        if (min === max) {
            quantValue.value = min;
        }
        else {
            quantValue.minValue = Math.min(min, max);
            quantValue.maxValue = Math.max(min, max);
        }
        schema.baseSalary = {
            '@type': 'MonetaryAmount',
            currency: job.salaryCurrency || 'INR',
            value: quantValue,
        };
    }
    schema.directApply = job.applicationMethod === 'PORTAL' || !job.applicationUrl;
    return schema;
};
exports.buildJobPostingSchema = buildJobPostingSchema;
const buildJobBreadcrumbsSchema = (job, siteUrl) => {
    return {
        '@context': 'https://schema.org',
        '@type': 'BreadcrumbList',
        itemListElement: [
            {
                '@type': 'ListItem',
                position: 1,
                name: 'Home',
                item: `${siteUrl}/`,
            },
            {
                '@type': 'ListItem',
                position: 2,
                name: 'Jobs',
                item: `${siteUrl}/jobs`,
            },
            {
                '@type': 'ListItem',
                position: 3,
                name: (0, exports.normalizeJobTitleForSeo)(job.title),
                item: `${siteUrl}/jobs/${job.slug}`,
            },
        ],
    };
};
exports.buildJobBreadcrumbsSchema = buildJobBreadcrumbsSchema;
const validateJobPostingSchema = (schema, jobStatus) => {
    const requiredFields = ['title', 'description', 'datePosted', 'validThrough', 'hiringOrganization', 'jobLocation'];
    const missingFields = [];
    const invalidFields = [];
    const warnings = [];
    if (!schema || typeof schema !== 'object') {
        return {
            status: 'INVALID',
            requiredFields,
            missingFields: ['ALL'],
            invalidFields: ['malformed_schema'],
            warnings: ['Schema is missing or empty'],
            googleTestUrl: '',
            schemaOrgTestUrl: '',
        };
    }
    if (schema['@type'] !== 'JobPosting') {
        invalidFields.push('@type must be JobPosting');
    }
    if (!schema.title?.trim())
        missingFields.push('title');
    if (!schema.description?.trim())
        missingFields.push('description');
    if (!schema.datePosted)
        missingFields.push('datePosted');
    if (!schema.validThrough)
        missingFields.push('validThrough');
    if (!schema.hiringOrganization?.name?.trim())
        missingFields.push('hiringOrganization.name');
    // Location check: either jobLocation or jobLocationType === 'TELECOMMUTE'
    if (!schema.jobLocation && schema.jobLocationType !== 'TELECOMMUTE') {
        missingFields.push('jobLocation (or jobLocationType TELECOMMUTE)');
    }
    // Content quality checks for Google for Jobs policy compliance
    const plainDesc = String(schema.description || '')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    if (plainDesc.length > 0 && plainDesc.length < 80) {
        warnings.push(`Description is only ${plainDesc.length} chars — Google Jobs recommends detailed duties & qualifications (80+ chars).`);
    }
    // Warnings
    if (!schema.baseSalary) {
        warnings.push('baseSalary omitted (recommended by Google for Jobs when known)');
    }
    if (!schema.hiringOrganization?.logo) {
        warnings.push('Employer logo not provided in hiringOrganization');
    }
    if (!schema.identifier?.value) {
        warnings.push('Unique identifier value recommended');
    }
    // Check expired state
    const isExpired = jobStatus === 'EXPIRED' ||
        jobStatus === 'CLOSED' ||
        (schema.validThrough && new Date(schema.validThrough).getTime() < Date.now());
    let status = 'VALID';
    if (missingFields.length > 0 || invalidFields.length > 0) {
        status = 'INVALID';
    }
    else if (isExpired) {
        status = 'EXPIRED';
    }
    else if (warnings.length > 0) {
        status = 'WARNING';
    }
    const jobUrl = schema.url || '';
    const googleTestUrl = `https://search.google.com/test/rich-results?url=${encodeURIComponent(jobUrl)}`;
    const schemaOrgTestUrl = `https://validator.schema.org/#url=${encodeURIComponent(jobUrl)}`;
    return {
        status,
        requiredFields,
        missingFields,
        invalidFields,
        warnings,
        googleTestUrl,
        schemaOrgTestUrl,
    };
};
exports.validateJobPostingSchema = validateJobPostingSchema;
const onJobPublished = async (jobId) => {
    try {
        const settings = await (0, exports.getOrCreateSeoGlobalSettings)();
        const siteUrl = settings.siteUrl.replace(/\/$/, '');
        const job = await prisma_1.prisma.job.findUnique({
            where: { id: jobId },
            include: { company: true, location: true, category: true },
        });
        if (!job)
            return;
        const jobUrl = `/jobs/${job.slug}`;
        const cleanTitle = (0, exports.normalizeJobTitleForSeo)(job.title);
        const companyName = job.company?.name || 'Top Employer';
        const locationCity = job.city || job.location?.city || 'Guwahati';
        const locationState = job.state || job.location?.state || 'Assam';
        const defaultTitle = job.seoTitle || `${cleanTitle} at ${companyName} — Jobs in ${locationCity}, ${locationState}`;
        const defaultDesc = job.seoDescription ||
            `Apply for ${cleanTitle} vacancy at ${companyName} in ${locationCity}, ${locationState}. Apply online on Career Wings.`;
        const jobSchema = (0, exports.buildJobPostingSchema)(job, siteUrl);
        const now = new Date();
        const notExpired = (!job.applicationDeadline || new Date(job.applicationDeadline) > now) &&
            (!job.expiresAt || new Date(job.expiresAt) > now);
        const isAvailable = (job.status === 'PUBLISHED' || job.status === 'FEATURED') && !job.deletedAt && notExpired;
        const audit = (0, exports.calculatePageSeoAudit)({
            url: jobUrl,
            seoTitle: defaultTitle,
            seoDescription: defaultDesc,
            canonicalUrl: jobUrl,
            isIndexable: isAvailable,
            inSitemap: isAvailable,
            structuredData: JSON.stringify(jobSchema),
        });
        await prisma_1.prisma.seoPage.upsert({
            where: { url: jobUrl },
            update: {
                name: `${cleanTitle} — ${companyName}`,
                pageType: 'JOB_DETAIL',
                entityId: job.id,
                isIndexable: isAvailable,
                isFollowable: isAvailable,
                inSitemap: isAvailable,
                seoScore: audit.score,
                seoAuditResults: JSON.stringify(audit),
                structuredData: JSON.stringify(jobSchema),
            },
            create: {
                url: jobUrl,
                name: `${cleanTitle} — ${companyName}`,
                pageType: 'JOB_DETAIL',
                entityId: job.id,
                seoTitle: defaultTitle,
                seoDescription: defaultDesc,
                canonicalUrl: jobUrl,
                isIndexable: isAvailable,
                isFollowable: isAvailable,
                inSitemap: isAvailable,
                sitemapPriority: 0.8,
                sitemapChangeFreq: 'weekly',
                structuredData: JSON.stringify(jobSchema),
                seoScore: audit.score,
                seoAuditResults: JSON.stringify(audit),
            },
        });
        if (isAvailable && settings.autoSubmitPublishedJobs) {
            await (0, exports.enqueueUrlsForIndexing)([jobUrl], 'SYSTEM_AUTO_PUBLISH');
            if (settings.gscConnected && settings.gscClientEmail && settings.gscPrivateKey) {
                (0, exports.processIndexingQueueBatch)(5).catch((err) => console.warn('Immediate indexing batch notice:', err?.message || err));
            }
        }
        (0, exports.invalidatePublicJobCaches)();
    }
    catch (err) {
        console.error('Error in onJobPublished SEO hook:', err);
    }
};
exports.onJobPublished = onJobPublished;
const onJobRemovedOrExpired = async (jobId) => {
    try {
        const settings = await (0, exports.getOrCreateSeoGlobalSettings)();
        const job = await prisma_1.prisma.job.findUnique({
            where: { id: jobId },
            select: { slug: true },
        });
        if (!job)
            return;
        const jobUrl = `/jobs/${job.slug}`;
        await prisma_1.prisma.seoPage.updateMany({
            where: { url: jobUrl },
            data: {
                isIndexable: false,
                inSitemap: false,
                indexStatus: 'NOT_INDEXED',
            },
        });
        if (settings.autoSubmitPublishedJobs && settings.gscConnected && settings.gscClientEmail && settings.gscPrivateKey) {
            await (0, exports.enqueueUrlsForIndexing)([jobUrl], 'SYSTEM_AUTO_REMOVE', 'REMOVE');
            (0, exports.processIndexingQueueBatch)(5).catch((err) => console.warn('Immediate removal indexing batch notice:', err?.message || err));
        }
        (0, exports.invalidatePublicJobCaches)();
    }
    catch (err) {
        console.error('Error in onJobRemovedOrExpired SEO hook:', err);
    }
};
exports.onJobRemovedOrExpired = onJobRemovedOrExpired;
const onBlogPublished = async (postId) => {
    try {
        const settings = await (0, exports.getOrCreateSeoGlobalSettings)();
        const siteUrl = settings.siteUrl.replace(/\/$/, '');
        const post = await prisma_1.prisma.blogPost.findUnique({ where: { id: postId } });
        if (!post)
            return;
        const postUrl = `/blog/${post.slug}`;
        const isAvailable = Boolean(post.isPublished);
        const postTitle = `${post.title} | Career Wings Blog`;
        const postDesc = (post.excerpt || post.title).slice(0, 160);
        const ogImg = post.coverImage
            ? (post.coverImage.startsWith('http') ? post.coverImage : `${siteUrl}${post.coverImage}`)
            : `${siteUrl}/og-image.jpg`;
        const blogSchema = {
            '@context': 'https://schema.org',
            '@type': 'BlogPosting',
            headline: post.title,
            description: postDesc,
            image: ogImg,
            datePublished: (post.publishedAt || post.createdAt).toISOString(),
            dateModified: post.updatedAt.toISOString(),
            author: { '@type': 'Person', name: post.authorName || 'Career Wings Editorial Team' },
            publisher: {
                '@type': 'Organization',
                name: 'Career Wings',
                logo: { '@type': 'ImageObject', url: `${siteUrl}/images/logo.png` },
            },
            mainEntityOfPage: { '@type': 'WebPage', '@id': `${siteUrl}${postUrl}` },
        };
        const audit = (0, exports.calculatePageSeoAudit)({
            url: postUrl,
            seoTitle: postTitle,
            seoDescription: postDesc,
            canonicalUrl: postUrl,
            isIndexable: isAvailable,
            inSitemap: isAvailable,
            structuredData: JSON.stringify(blogSchema),
            ogTitle: postTitle,
            ogDescription: postDesc,
            ogImage: ogImg,
        });
        await prisma_1.prisma.seoPage.upsert({
            where: { url: postUrl },
            update: {
                name: post.title,
                pageType: 'BLOG_POST',
                entityId: post.id,
                isIndexable: isAvailable,
                inSitemap: isAvailable,
                seoScore: audit.score,
                seoAuditResults: JSON.stringify(audit),
                structuredData: JSON.stringify(blogSchema),
                ogImage: ogImg,
            },
            create: {
                url: postUrl,
                name: post.title,
                pageType: 'BLOG_POST',
                entityId: post.id,
                seoTitle: postTitle,
                seoDescription: postDesc,
                canonicalUrl: postUrl,
                ogTitle: postTitle,
                ogDescription: postDesc,
                ogImage: ogImg,
                isIndexable: isAvailable,
                isFollowable: isAvailable,
                inSitemap: isAvailable,
                sitemapPriority: 0.7,
                sitemapChangeFreq: 'weekly',
                structuredData: JSON.stringify(blogSchema),
                seoScore: audit.score,
                seoAuditResults: JSON.stringify(audit),
            },
        });
        if (isAvailable && settings.autoSubmitPublishedJobs) {
            await (0, exports.enqueueUrlsForIndexing)([postUrl], 'SYSTEM_AUTO_PUBLISH');
        }
        else if (!isAvailable && settings.autoSubmitPublishedJobs && settings.gscConnected) {
            await (0, exports.enqueueUrlsForIndexing)([postUrl], 'SYSTEM_AUTO_REMOVE', 'REMOVE');
        }
        (0, exports.invalidatePublicBlogCaches)();
    }
    catch (err) {
        console.error('Error in onBlogPublished SEO hook:', err);
    }
};
exports.onBlogPublished = onBlogPublished;
const onBlogDeleted = async (slug) => {
    try {
        const settings = await (0, exports.getOrCreateSeoGlobalSettings)();
        const postUrl = `/blog/${slug}`;
        await prisma_1.prisma.seoPage.updateMany({
            where: { url: postUrl },
            data: { isIndexable: false, inSitemap: false, indexStatus: 'NOT_INDEXED' },
        });
        if (settings.autoSubmitPublishedJobs && settings.gscConnected) {
            await (0, exports.enqueueUrlsForIndexing)([postUrl], 'SYSTEM_AUTO_REMOVE', 'REMOVE');
        }
        (0, exports.invalidatePublicBlogCaches)();
    }
    catch (err) {
        console.error('Error in onBlogDeleted SEO hook:', err);
    }
};
exports.onBlogDeleted = onBlogDeleted;
const regenerateJobSchemaAndAudit = async (jobId) => {
    const settings = await (0, exports.getOrCreateSeoGlobalSettings)();
    const siteUrl = settings.siteUrl.replace(/\/$/, '');
    const job = await prisma_1.prisma.job.findUnique({
        where: { id: jobId },
        include: { company: true, location: true, category: true },
    });
    if (!job)
        throw new Error('Job not found');
    const jobUrl = `/jobs/${job.slug}`;
    const jobSchema = (0, exports.buildJobPostingSchema)(job, siteUrl);
    const breadcrumbsSchema = (0, exports.buildJobBreadcrumbsSchema)(job, siteUrl);
    const combinedSchemas = [jobSchema, breadcrumbsSchema];
    const validation = (0, exports.validateJobPostingSchema)(jobSchema, job.status);
    const audit = (0, exports.calculatePageSeoAudit)({
        url: jobUrl,
        seoTitle: job.seoTitle || job.title,
        seoDescription: job.seoDescription || job.description.slice(0, 160),
        canonicalUrl: jobUrl,
        isIndexable: job.status === 'PUBLISHED' || job.status === 'FEATURED',
        inSitemap: job.status === 'PUBLISHED' || job.status === 'FEATURED',
        structuredData: JSON.stringify(jobSchema),
    });
    const updatedPage = await prisma_1.prisma.seoPage.upsert({
        where: { url: jobUrl },
        update: {
            structuredData: JSON.stringify(jobSchema),
            seoScore: audit.score,
            seoAuditResults: JSON.stringify(audit),
        },
        create: {
            url: jobUrl,
            name: `${job.title} — ${job.company?.name || 'Career Wings'}`,
            pageType: 'JOB_DETAIL',
            entityId: job.id,
            seoTitle: job.seoTitle || job.title,
            seoDescription: job.seoDescription || job.description.slice(0, 160),
            canonicalUrl: jobUrl,
            structuredData: JSON.stringify(jobSchema),
            seoScore: audit.score,
            seoAuditResults: JSON.stringify(audit),
            isIndexable: job.status === 'PUBLISHED' || job.status === 'FEATURED',
            inSitemap: job.status === 'PUBLISHED' || job.status === 'FEATURED',
        },
    });
    return {
        jobId: job.id,
        jobTitle: job.title,
        schema: jobSchema,
        combinedSchemas,
        validation,
        updatedPage,
    };
};
exports.regenerateJobSchemaAndAudit = regenerateJobSchemaAndAudit;
const getAllJobSchemasValidation = async (params) => {
    const settings = await (0, exports.getOrCreateSeoGlobalSettings)();
    const siteUrl = settings.siteUrl.replace(/\/$/, '');
    const where = { deletedAt: null };
    const searchTerm = params.search?.trim();
    if (searchTerm) {
        where.OR = [
            { id: { contains: searchTerm } },
            { title: { contains: searchTerm } },
            { slug: { contains: searchTerm } },
            { city: { contains: searchTerm } },
            { locationText: { contains: searchTerm } },
            { company: { is: { name: { contains: searchTerm } } } },
        ];
    }
    const VALIDATION_STATES = new Set(['VALID', 'WARNING', 'INVALID', 'EXPIRED']);
    const requestedStatus = params.status?.trim().toUpperCase();
    if (requestedStatus && requestedStatus !== 'ALL' && !VALIDATION_STATES.has(requestedStatus)) {
        where.status = requestedStatus;
    }
    const jobs = await prisma_1.prisma.job.findMany({
        where,
        include: { company: true, location: true, category: true },
        orderBy: [{ createdAt: 'desc' }],
    });
    // Sort by most recently posted or published so viewCount increments on older jobs never bury new jobs
    jobs.sort((a, b) => {
        const aTime = Math.max(a.publishedAt ? new Date(a.publishedAt).getTime() : 0, new Date(a.createdAt).getTime());
        const bTime = Math.max(b.publishedAt ? new Date(b.publishedAt).getTime() : 0, new Date(b.createdAt).getTime());
        if (bTime !== aTime)
            return bTime - aTime;
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
    const items = jobs.map((job) => {
        const jobUrl = `/jobs/${job.slug}`;
        const schema = (0, exports.buildJobPostingSchema)(job, siteUrl);
        const breadcrumbs = (0, exports.buildJobBreadcrumbsSchema)(job, siteUrl);
        const validation = (0, exports.validateJobPostingSchema)(schema, job.status);
        const salMin = job.salaryMin || 0;
        const salMax = job.salaryMax || 0;
        const lo = salMin > 0 && salMax > 0 ? Math.min(salMin, salMax) : salMin || salMax;
        const hi = salMin > 0 && salMax > 0 ? Math.max(salMin, salMax) : salMin || salMax;
        return {
            id: job.id,
            title: (0, exports.normalizeJobTitleForSeo)(job.title),
            slug: job.slug,
            url: jobUrl,
            absoluteUrl: `${siteUrl}${jobUrl}`,
            company: job.company?.name || 'Career Wings Employer',
            companyLogo: job.company?.logo,
            location: job.city || job.location?.city || 'Guwahati, Assam',
            workMode: job.workMode,
            jobType: job.jobType,
            employmentTypeMapped: (0, exports.mapEmploymentTypeToSchema)(job.jobType),
            status: job.status,
            showSalary: job.showSalary,
            salaryRange: lo > 0 && hi > 0 && lo !== hi
                ? `₹${lo.toLocaleString()} - ₹${hi.toLocaleString()} / ${job.salaryPeriod || 'month'}`
                : lo > 0
                    ? `₹${lo.toLocaleString()} / ${job.salaryPeriod || 'month'}`
                    : 'Not Disclosed',
            datePosted: job.publishedAt ? new Date(job.publishedAt).toLocaleDateString() : new Date(job.createdAt).toLocaleDateString(),
            validThrough: job.applicationDeadline
                ? new Date(job.applicationDeadline).toLocaleDateString()
                : '60 days standard',
            applicationMethod: job.applicationMethod,
            schema,
            breadcrumbs,
            validation,
            createdAt: job.createdAt,
            publishedAt: job.publishedAt,
            updatedAt: job.updatedAt,
        };
    });
    if (requestedStatus && VALIDATION_STATES.has(requestedStatus)) {
        return items.filter((item) => item.validation?.status === requestedStatus);
    }
    return items;
};
exports.getAllJobSchemasValidation = getAllJobSchemasValidation;
// ─── 4. DYNAMIC XML SITEMAP GENERATION ────────────────────────────────────────
const generateSitemapIndexXml = async () => {
    const cachedXml = (0, memoryCache_1.getCached)('sitemap_xml:index');
    if (cachedXml)
        return cachedXml;
    await (0, exports.ensureSeoCatalogInitialized)();
    const settings = await (0, exports.getOrCreateSeoGlobalSettings)();
    const siteUrl = settings.siteUrl.replace(/\/$/, '');
    const now = new Date().toISOString();
    const sections = [
        { loc: `${siteUrl}/sitemap-pages.xml`, lastmod: now },
        { loc: `${siteUrl}/sitemap-jobs.xml`, lastmod: now },
        { loc: `${siteUrl}/sitemap-companies.xml`, lastmod: now },
        { loc: `${siteUrl}/sitemap-categories.xml`, lastmod: now },
        { loc: `${siteUrl}/sitemap-locations.xml`, lastmod: now },
        { loc: `${siteUrl}/sitemap-blog.xml`, lastmod: now },
    ];
    let xml = `<?xml version="1.0" encoding="UTF-8"?>\n`;
    xml += `<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n`;
    for (const s of sections) {
        xml += `  <sitemap>\n`;
        xml += `    <loc>${escapeXml(s.loc)}</loc>\n`;
        xml += `    <lastmod>${s.lastmod}</lastmod>\n`;
        xml += `  </sitemap>\n`;
    }
    xml += `</sitemapindex>`;
    (0, memoryCache_1.setCached)('sitemap_xml:index', xml, 60);
    return xml;
};
exports.generateSitemapIndexXml = generateSitemapIndexXml;
const buildSitemapLoc = (siteUrl, rawPathOrUrl) => {
    const val = String(rawPathOrUrl || '/').trim();
    if (/^https?:\/\//i.test(val))
        return val;
    return `${siteUrl}${val.startsWith('/') ? '' : '/'}${val}`;
};
const getLiveVerifiedSitemapPages = async (pageTypeFilter) => {
    const pages = await prisma_1.prisma.seoPage.findMany({
        where: {
            isIndexable: true,
            inSitemap: true,
            ...(pageTypeFilter && pageTypeFilter.length > 0 ? { pageType: { in: pageTypeFilter } } : {}),
        },
        orderBy: [{ sitemapPriority: 'desc' }, { updatedAt: 'desc' }],
    });
    const needsJobFilter = !pageTypeFilter || pageTypeFilter.length === 0 || pageTypeFilter.includes('JOB_DETAIL');
    const needsCompanyFilter = !pageTypeFilter || pageTypeFilter.length === 0 || pageTypeFilter.includes('COMPANY_DETAIL');
    const needsBlogFilter = !pageTypeFilter || pageTypeFilter.length === 0 || pageTypeFilter.includes('BLOG_POST');
    const now = new Date();
    const [activeJobs, activeCompanies, activeBlogs] = await Promise.all([
        needsJobFilter
            ? prisma_1.prisma.job.findMany({
                where: {
                    status: { in: ['PUBLISHED', 'FEATURED'] },
                    deletedAt: null,
                    AND: [
                        { OR: [{ applicationDeadline: null }, { applicationDeadline: { gt: now } }] },
                        { OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
                    ],
                },
                select: { slug: true },
            })
            : Promise.resolve(null),
        needsCompanyFilter
            ? prisma_1.prisma.company.findMany({ where: { deletedAt: null }, select: { slug: true } })
            : Promise.resolve(null),
        needsBlogFilter
            ? prisma_1.prisma.blogPost.findMany({ where: { isPublished: true }, select: { slug: true } }).catch(() => null)
            : Promise.resolve(null),
    ]);
    const activeJobUrls = activeJobs ? new Set(activeJobs.map((j) => `/jobs/${j.slug}`)) : null;
    const activeCompanyUrls = activeCompanies ? new Set(activeCompanies.map((c) => `/companies/${c.slug}`)) : null;
    const activeBlogUrls = activeBlogs ? new Set(activeBlogs.map((b) => `/blog/${b.slug}`)) : null;
    const staleIds = [];
    const filtered = pages.filter((p) => {
        if (p.pageType === 'JOB_DETAIL' && activeJobUrls && !activeJobUrls.has(p.url)) {
            staleIds.push(p.id);
            return false;
        }
        if (p.pageType === 'COMPANY_DETAIL' && activeCompanyUrls && !activeCompanyUrls.has(p.url)) {
            staleIds.push(p.id);
            return false;
        }
        if (p.pageType === 'BLOG_POST' && activeBlogUrls && !activeBlogUrls.has(p.url)) {
            staleIds.push(p.id);
            return false;
        }
        return true;
    });
    if (staleIds.length > 0) {
        prisma_1.prisma.seoPage
            .updateMany({
            where: { id: { in: staleIds } },
            data: { isIndexable: false, inSitemap: false, indexStatus: 'NOT_INDEXED' },
        })
            .catch(() => { });
    }
    return filtered;
};
const generateSectionSitemapXml = async (section) => {
    const sectionKey = section.toLowerCase();
    const cacheKey = `sitemap_xml:section:${sectionKey}`;
    const cachedXml = (0, memoryCache_1.getCached)(cacheKey);
    if (cachedXml)
        return cachedXml;
    await (0, exports.ensureSeoCatalogInitialized)();
    const settings = await (0, exports.getOrCreateSeoGlobalSettings)();
    const siteUrl = settings.siteUrl.replace(/\/$/, '');
    let pageTypeFilter = [];
    switch (sectionKey) {
        case 'pages':
            pageTypeFilter = ['HOMEPAGE', 'JOB_LISTING', 'COMPANY_LISTING', 'CATEGORY_LISTING', 'LOCATION_LISTING', 'BLOG_LISTING', 'STATIC_PAGE'];
            break;
        case 'jobs':
            pageTypeFilter = ['JOB_DETAIL'];
            break;
        case 'companies':
            pageTypeFilter = ['COMPANY_DETAIL'];
            break;
        case 'categories':
            pageTypeFilter = ['CATEGORY_DETAIL'];
            break;
        case 'locations':
            pageTypeFilter = ['LOCATION_DETAIL'];
            break;
        case 'blog':
            pageTypeFilter = ['BLOG_POST', 'BLOG_LISTING', 'SEO_LANDING'];
            break;
        case 'landings':
            pageTypeFilter = ['SEO_LANDING'];
            break;
        default:
            pageTypeFilter = [];
    }
    const pages = await getLiveVerifiedSitemapPages(pageTypeFilter);
    let xml = `<?xml version="1.0" encoding="UTF-8"?>\n`;
    xml += `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n`;
    for (const page of pages) {
        const loc = buildSitemapLoc(siteUrl, page.canonicalUrl || page.url);
        const lastmod = page.updatedAt ? page.updatedAt.toISOString() : new Date().toISOString();
        const priority = page.sitemapPriority?.toFixed(1) || '0.7';
        const changefreq = page.sitemapChangeFreq || 'weekly';
        xml += `  <url>\n`;
        xml += `    <loc>${escapeXml(loc)}</loc>\n`;
        xml += `    <lastmod>${lastmod}</lastmod>\n`;
        xml += `    <changefreq>${changefreq}</changefreq>\n`;
        xml += `    <priority>${priority}</priority>\n`;
        xml += `  </url>\n`;
    }
    xml += `</urlset>`;
    (0, memoryCache_1.setCached)(cacheKey, xml, 60);
    return xml;
};
exports.generateSectionSitemapXml = generateSectionSitemapXml;
const generateMasterSitemapXml = async () => {
    const cachedXml = (0, memoryCache_1.getCached)('sitemap_xml:master');
    if (cachedXml)
        return cachedXml;
    await (0, exports.ensureSeoCatalogInitialized)();
    const pages = await getLiveVerifiedSitemapPages();
    // If count is greater than 500, serve as sitemapindex. Otherwise direct urlset
    if (pages.length > 500) {
        const indexXml = await (0, exports.generateSitemapIndexXml)();
        (0, memoryCache_1.setCached)('sitemap_xml:master', indexXml, 60);
        return indexXml;
    }
    const settings = await (0, exports.getOrCreateSeoGlobalSettings)();
    const siteUrl = settings.siteUrl.replace(/\/$/, '');
    let xml = `<?xml version="1.0" encoding="UTF-8"?>\n`;
    xml += `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n`;
    for (const page of pages) {
        const loc = buildSitemapLoc(siteUrl, page.canonicalUrl || page.url);
        const lastmod = page.updatedAt ? page.updatedAt.toISOString() : new Date().toISOString();
        const priority = page.sitemapPriority?.toFixed(1) || '0.7';
        const changefreq = page.sitemapChangeFreq || 'weekly';
        xml += `  <url>\n`;
        xml += `    <loc>${escapeXml(loc)}</loc>\n`;
        xml += `    <lastmod>${lastmod}</lastmod>\n`;
        xml += `    <changefreq>${changefreq}</changefreq>\n`;
        xml += `    <priority>${priority}</priority>\n`;
        xml += `  </url>\n`;
    }
    xml += `</urlset>`;
    (0, memoryCache_1.setCached)('sitemap_xml:master', xml, 60);
    return xml;
};
exports.generateMasterSitemapXml = generateMasterSitemapXml;
// ─── 5. ROBOTS.TXT MANAGER & VALIDATOR ────────────────────────────────────────
const validateRobotsTxtContent = (content) => {
    const warnings = [];
    const suggestions = [];
    const lines = content.split('\n').map((l) => l.trim().toLowerCase());
    // Check 1: Disallow: / (blocks entire site!)
    const disallowRoot = lines.some((l) => /^disallow:\s*\/\s*$/.test(l));
    if (disallowRoot) {
        warnings.push('CRITICAL: Rule "Disallow: /" blocks search engines from crawling the ENTIRE website!');
    }
    // Check 2: Blocking public directory paths
    if (lines.some((l) => /^disallow:\s*\/jobs\/?$/.test(l))) {
        warnings.push('WARNING: "Disallow: /jobs" blocks all job listing pages from Google indexing!');
    }
    if (lines.some((l) => /^disallow:\s*\/companies\/?$/.test(l) || /^disallow:\s*\/company\/?$/.test(l))) {
        warnings.push('WARNING: "Disallow: /companies" blocks company profile pages from Google indexing!');
    }
    if (lines.some((l) => /^disallow:\s*\/categories\/?$/.test(l) || /^disallow:\s*\/category\/?$/.test(l))) {
        warnings.push('WARNING: "Disallow: /categories" blocks category pages from Google indexing!');
    }
    if (lines.some((l) => /^disallow:\s*\/locations\/?$/.test(l) || /^disallow:\s*\/location\/?$/.test(l))) {
        warnings.push('WARNING: "Disallow: /locations" blocks city & regional job pages from search results!');
    }
    if (lines.some((l) => /^disallow:\s*\/api\/?$/.test(l))) {
        warnings.push('WARNING: Blanket "Disallow: /api/" blocks Googlebot from loading jobs and company data while rendering React pages. Disallow private APIs (/api/admin/, /api/auth/, etc.) instead.');
    }
    // Check 3: Sitemap directive present
    const hasSitemap = lines.some((l) => l.startsWith('sitemap:'));
    if (!hasSitemap) {
        suggestions.push('Recommended: Include "Sitemap: [YOUR_SITE_URL]/sitemap.xml" so search engines can discover all pages.');
    }
    return {
        isDangerous: warnings.length > 0,
        warnings,
        suggestions,
    };
};
exports.validateRobotsTxtContent = validateRobotsTxtContent;
// ─── 6. INDEXING QUEUE PROCESSOR ──────────────────────────────────────────────
const enqueueUrlsForIndexing = async (urls, requestedBy = 'ADMIN', action = 'INDEX') => {
    const settings = await (0, exports.getOrCreateSeoGlobalSettings)();
    const siteUrl = settings.siteUrl.replace(/\/$/, '');
    const queuedItems = [];
    for (const rawUrl of urls) {
        const formattedUrl = rawUrl.startsWith('http') ? rawUrl : `${siteUrl}${rawUrl.startsWith('/') ? '' : '/'}${rawUrl}`;
        const relativeUrl = rawUrl.startsWith('http') ? new URL(rawUrl).pathname : (rawUrl.startsWith('/') ? rawUrl : `/${rawUrl}`);
        // Find corresponding page if any
        const page = await prisma_1.prisma.seoPage.findUnique({ where: { url: relativeUrl } });
        // Deduplicate: avoid creating queue item if pending or already processing
        const existing = await prisma_1.prisma.indexingQueue.findFirst({
            where: {
                url: formattedUrl,
                action,
                status: { in: ['PENDING', 'PROCESSING'] },
            },
        });
        if (!existing) {
            const item = await prisma_1.prisma.indexingQueue.create({
                data: {
                    url: formattedUrl,
                    pageId: page?.id,
                    status: 'PENDING',
                    action,
                    requestedBy,
                },
            });
            queuedItems.push(item);
        }
    }
    return queuedItems;
};
exports.enqueueUrlsForIndexing = enqueueUrlsForIndexing;
const enqueueAllActiveJobsForIndexing = async (requestedBy = 'ADMIN') => {
    await (0, exports.syncAllPublicPagesToCatalog)();
    const now = new Date();
    const jobs = await prisma_1.prisma.job.findMany({
        where: {
            status: { in: ['PUBLISHED', 'FEATURED'] },
            deletedAt: null,
            AND: [
                { OR: [{ applicationDeadline: null }, { applicationDeadline: { gt: now } }] },
                { OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
            ],
        },
        select: { slug: true },
        orderBy: { publishedAt: 'desc' },
    });
    const urls = jobs.map((j) => `/jobs/${j.slug}`);
    const queued = await (0, exports.enqueueUrlsForIndexing)(urls, requestedBy, 'INDEX');
    const settings = await (0, exports.getOrCreateSeoGlobalSettings)();
    let batchResult = null;
    if (settings.gscConnected && settings.gscClientEmail && settings.gscPrivateKey) {
        batchResult = await (0, exports.processIndexingQueueBatch)(Math.min(50, urls.length || 20));
    }
    return {
        totalActiveJobs: urls.length,
        newlyQueued: queued.length,
        batchResult,
        gscConnected: Boolean(settings.gscConnected && settings.gscClientEmail && settings.gscPrivateKey),
    };
};
exports.enqueueAllActiveJobsForIndexing = enqueueAllActiveJobsForIndexing;
const submitUrlsToIndexNow = async (urls, settings) => {
    if (!settings?.bingApiKey || urls.length === 0)
        return;
    try {
        const siteUrl = (settings.siteUrl || DEFAULT_SITE_URL).replace(/\/$/, '');
        const host = new URL(siteUrl).host;
        await fetch('https://api.indexnow.org/indexnow', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                host,
                key: settings.bingApiKey,
                keyLocation: `${siteUrl}/${settings.bingApiKey}.txt`,
                urlList: urls,
            }),
        });
    }
    catch (err) {
        console.warn('IndexNow submission notice:', err);
    }
};
exports.submitUrlsToIndexNow = submitUrlsToIndexNow;
const processIndexingQueueBatch = async (limit = 10) => {
    const settings = await (0, exports.getOrCreateSeoGlobalSettings)();
    const items = await prisma_1.prisma.indexingQueue.findMany({
        where: {
            status: { in: ['PENDING', 'FAILED'] },
            attemptCount: { lt: 3 },
        },
        take: limit,
        orderBy: { createdAt: 'asc' },
    });
    if (items.length === 0) {
        return { processed: 0, message: 'Queue is currently empty' };
    }
    let processedCount = 0;
    const submittedUrlsForIndexNow = [];
    for (const item of items) {
        await prisma_1.prisma.indexingQueue.update({
            where: { id: item.id },
            data: {
                status: 'PROCESSING',
                attemptCount: { increment: 1 },
            },
        });
        try {
            const normalizedItemUrl = item.url.replace(/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?/i, (0, exports.resolveProductionSiteUrl)(settings.siteUrl));
            const relativeUrl = new URL(normalizedItemUrl).pathname;
            // Require live Google Service Account credentials & enabled submission flag before marking as Google-submitted
            const hasGscCredentials = Boolean(settings.gscConnected && settings.gscClientEmail && settings.gscPrivateKey);
            if (!hasGscCredentials) {
                const reasonMsg = 'Google Indexing API not configured: paste Service Account JSON and enable "Enable Live Google Indexing Submissions" in Admin > SEO > Google Search Console.';
                await prisma_1.prisma.indexingQueue.update({
                    where: { id: item.id },
                    data: {
                        url: normalizedItemUrl,
                        status: 'FAILED',
                        errorMessage: reasonMsg,
                        lastResponse: JSON.stringify({
                            status: 'GSC_NOT_CONNECTED',
                            timestamp: new Date().toISOString(),
                            note: reasonMsg,
                        }),
                    },
                });
                await prisma_1.prisma.seoPage.updateMany({
                    where: { url: relativeUrl },
                    data: {
                        indexStatus: 'UNKNOWN',
                    },
                });
                if (settings.bingApiKey) {
                    submittedUrlsForIndexNow.push(normalizedItemUrl);
                }
                processedCount++;
                continue;
            }
            // If Google credentials are provided, call Google Indexing API
            const notificationType = item.action === 'REMOVE' ? 'URL_DELETED' : 'URL_UPDATED';
            const result = await (0, exports.submitUrlToGoogleIndexingApi)(normalizedItemUrl, settings, notificationType);
            await prisma_1.prisma.indexingQueue.update({
                where: { id: item.id },
                data: {
                    url: normalizedItemUrl,
                    status: result.success ? 'COMPLETED' : 'FAILED',
                    lastResponse: JSON.stringify(result.data || result.error),
                    errorMessage: result.error ? String(result.error) : null,
                },
            });
            await prisma_1.prisma.seoPage.updateMany({
                where: { url: relativeUrl },
                data: {
                    indexStatus: result.success ? (item.action === 'REMOVE' ? 'NOT_INDEXED' : 'SUBMITTED') : 'FAILED',
                    lastSubmittedAt: new Date(),
                },
            });
            if (result.success) {
                submittedUrlsForIndexNow.push(normalizedItemUrl);
            }
            processedCount++;
        }
        catch (err) {
            await prisma_1.prisma.indexingQueue.update({
                where: { id: item.id },
                data: {
                    status: 'FAILED',
                    errorMessage: err.message || 'Submission error',
                },
            });
        }
    }
    if (submittedUrlsForIndexNow.length > 0 && settings.bingApiKey) {
        await (0, exports.submitUrlsToIndexNow)(submittedUrlsForIndexNow, settings);
    }
    return { processed: processedCount, totalFound: items.length };
};
exports.processIndexingQueueBatch = processIndexingQueueBatch;
// ─── 7. GOOGLE SEARCH CONSOLE & GOOGLE INDEXING API CLIENT ────────────────────
const submitUrlToGoogleIndexingApi = async (targetUrl, settings, type = 'URL_UPDATED') => {
    if (!settings.gscClientEmail || !settings.gscPrivateKey) {
        return {
            success: false,
            error: 'Google Service Account credentials not configured in SEO Settings.',
        };
    }
    try {
        // Generate Google OAuth2 JWT token for Service Account
        const token = await getGoogleServiceAccountAccessToken(settings.gscClientEmail, settings.gscPrivateKey, ['https://www.googleapis.com/auth/indexing']);
        if (!token) {
            return { success: false, error: 'Failed to acquire Google OAuth access token' };
        }
        const response = await fetch('https://indexing.googleapis.com/v3/urlNotifications:publish', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
                url: targetUrl,
                type,
            }),
        });
        const data = await response.json();
        if (!response.ok) {
            return {
                success: false,
                error: data.error?.message || `Google API error: HTTP ${response.status}`,
                data,
            };
        }
        return { success: true, data };
    }
    catch (err) {
        return { success: false, error: err.message || 'Error communicating with Google Indexing API' };
    }
};
exports.submitUrlToGoogleIndexingApi = submitUrlToGoogleIndexingApi;
const inspectUrlWithGoogleSearchConsole = async (targetUrl) => {
    const settings = await (0, exports.getOrCreateSeoGlobalSettings)();
    if (!settings.gscClientEmail || !settings.gscPrivateKey) {
        return {
            inspectionUrl: targetUrl,
            verdict: 'UNKNOWN',
            message: 'This information is not available through the Google API. Google Search Console credentials are not configured.',
        };
    }
    try {
        const token = await getGoogleServiceAccountAccessToken(settings.gscClientEmail, settings.gscPrivateKey, ['https://www.googleapis.com/auth/webmasters.readonly']);
        if (!token) {
            return {
                inspectionUrl: targetUrl,
                verdict: 'UNKNOWN',
                message: 'Could not authenticate with Google Search Console API. Check Service Account private key.',
            };
        }
        const propertyUrl = settings.gscProperty || settings.siteUrl || 'https://careerwings.in';
        const response = await fetch('https://searchconsole.googleapis.com/v1/urlInspection/index:inspect', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
                inspectionUrl: targetUrl,
                siteUrl: propertyUrl,
            }),
        });
        if (!response.ok) {
            const errData = await response.json();
            return {
                inspectionUrl: targetUrl,
                verdict: 'ERROR',
                message: errData.error?.message || `Google API error: HTTP ${response.status}`,
                rawResponse: errData,
            };
        }
        const data = await response.json();
        const result = data.inspectionResult?.indexStatusResult;
        let verdict = 'UNKNOWN';
        if (result?.verdict === 'PASS') {
            verdict = 'INDEXED';
        }
        else if (result?.verdict === 'FAIL' || result?.verdict === 'NEUTRAL') {
            verdict = 'NOT_INDEXED';
        }
        return {
            inspectionUrl: targetUrl,
            verdict,
            coverageState: result?.coverageState || 'Not available through Google API',
            crawlState: result?.crawledAs || 'Googlebot Smartphone',
            indexingState: result?.indexingState || 'Unknown',
            lastCrawlTime: result?.lastCrawlTime,
            robotsTxtState: result?.robotsTxtState,
            pageFetchState: result?.pageFetchState,
            rawResponse: data,
        };
    }
    catch (err) {
        return {
            inspectionUrl: targetUrl,
            verdict: 'ERROR',
            message: err.message || 'Error communicating with Google Search Console API',
        };
    }
};
exports.inspectUrlWithGoogleSearchConsole = inspectUrlWithGoogleSearchConsole;
// ─── 8. HELPER: GOOGLE SERVICE ACCOUNT JWT TOKEN GENERATOR ──────────────────
async function getGoogleServiceAccountAccessToken(clientEmail, privateKeyPem, scopes) {
    try {
        const now = Math.floor(Date.now() / 1000);
        const header = { alg: 'RS256', typ: 'JWT' };
        const claimSet = {
            iss: clientEmail,
            scope: scopes.join(' '),
            aud: 'https://oauth2.googleapis.com/token',
            exp: now + 3600,
            iat: now,
        };
        const b64Header = Buffer.from(JSON.stringify(header)).toString('base64url');
        const b64Claim = Buffer.from(JSON.stringify(claimSet)).toString('base64url');
        const signatureInput = `${b64Header}.${b64Claim}`;
        // Normalize private key string
        let formattedKey = privateKeyPem.replace(/\\n/g, '\n');
        if (!formattedKey.includes('-----BEGIN PRIVATE KEY-----')) {
            formattedKey = `-----BEGIN PRIVATE KEY-----\n${formattedKey}\n-----END PRIVATE KEY-----`;
        }
        const signer = crypto_1.default.createSign('RSA-SHA256');
        signer.update(signatureInput);
        const signature = signer.sign(formattedKey, 'base64url');
        const jwt = `${signatureInput}.${signature}`;
        const res = await fetch('https://oauth2.googleapis.com/token', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({
                grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
                assertion: jwt,
            }),
        });
        if (!res.ok) {
            console.error('Google OAuth token error:', await res.text());
            return null;
        }
        const tokenData = await res.json();
        return tokenData.access_token || null;
    }
    catch (err) {
        console.error('Failed to create Service Account JWT:', err);
        return null;
    }
}
//# sourceMappingURL=seo.service.js.map
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getVapidPublicKey = exports.getPublicEducationMaster = exports.getPublicSettings = exports.getPublicCoolPlaces = exports.healCoolPlaceLogos = exports.resolveCoolPlaceBrandFallback = exports.getRobots = exports.getSitemap = exports.getLocationBySlug = exports.getLocations = exports.getCategoryBySlug = exports.getCategories = exports.getCompanyJobs = exports.getCompanyBySlug = exports.getTopCompanies = exports.getCompanies = exports.getFeaturedJobs = exports.getPublicPackages = exports.getStats = void 0;
const prisma_1 = require("../lib/prisma");
const uploadedAssetStore_1 = require("../lib/uploadedAssetStore");
const response_1 = require("../lib/response");
const errors_1 = require("../lib/errors");
const memoryCache_1 = require("../lib/memoryCache");
const mysql_auto_init_1 = require("../lib/mysql-auto-init");
const admin_controller_1 = require("./admin.controller");
const seo_service_1 = require("../services/seo.service");
const push_service_1 = require("../services/push.service");
const jobs_controller_1 = require("./jobs.controller");
const PUBLIC_COMPANY_CARD_SELECT = {
    id: true,
    name: true,
    slug: true,
    logo: true,
    industry: true,
    headquarters: true,
    isVerified: true,
    isFeatured: true,
    companySize: true,
    _count: {
        select: {
            jobs: { where: { status: { in: ['PUBLISHED', 'FEATURED'] }, deletedAt: null } },
        },
    },
};
const getStats = async (req, res, next) => {
    try {
        const cached = (0, memoryCache_1.getCached)('public_stats');
        if (cached) {
            (0, response_1.sendSuccess)(res, cached);
            return;
        }
        const [totalJobs, totalCompanies, totalCandidates, totalEmployers, totalCategories, totalLocations, totalApplications, totalPlaced,] = await Promise.all([
            prisma_1.prisma.job.count({ where: { status: { in: ['PUBLISHED', 'FEATURED'] }, deletedAt: null } }),
            prisma_1.prisma.company.count({ where: { deletedAt: null } }),
            prisma_1.prisma.candidate.count({ where: { deletedAt: null } }),
            prisma_1.prisma.employer.count({ where: { deletedAt: null } }),
            prisma_1.prisma.category.count({ where: { isActive: true } }),
            prisma_1.prisma.location.count(),
            prisma_1.prisma.application.count({ where: { deletedAt: null } }),
            prisma_1.prisma.application.count({ where: { status: 'SELECTED', deletedAt: null } }),
        ]);
        const payload = {
            jobs: totalJobs,
            companies: totalCompanies,
            candidates: totalCandidates,
            placed: totalPlaced,
            employers: totalEmployers,
            categories: totalCategories,
            locations: totalLocations,
            applications: totalApplications,
            totalJobs,
            totalCompanies,
            totalCandidates,
            totalPlacements: totalPlaced,
        };
        (0, memoryCache_1.setCached)('public_stats', payload, 30);
        (0, response_1.sendSuccess)(res, payload);
    }
    catch (error) {
        next(error);
    }
};
exports.getStats = getStats;
const getPublicPackages = async (req, res, next) => {
    try {
        const { type } = req.query;
        const normalizedType = type ? String(type).toUpperCase() : 'ALL';
        const cacheKey = `public_packages:${normalizedType}`;
        const cached = (0, memoryCache_1.getCached)(cacheKey);
        if (cached) {
            (0, response_1.sendSuccess)(res, cached);
            return;
        }
        const where = { isActive: true };
        if (type)
            where.type = normalizedType;
        let packages;
        try {
            packages = await prisma_1.prisma.package.findMany({
                where,
                orderBy: { sortOrder: 'asc' },
            });
        }
        catch (dbErr) {
            if (dbErr?.message?.includes('invalid datetime') || dbErr?.message?.includes('Value out of range')) {
                await (0, mysql_auto_init_1.sanitizeMysqlDatetimes)().catch(() => { });
                packages = await prisma_1.prisma.package.findMany({
                    where,
                    orderBy: { sortOrder: 'asc' },
                });
            }
            else {
                throw dbErr;
            }
        }
        (0, memoryCache_1.setCached)(cacheKey, packages, 120);
        (0, response_1.sendSuccess)(res, packages);
    }
    catch (error) {
        next(error);
    }
};
exports.getPublicPackages = getPublicPackages;
const getFeaturedJobs = async (req, res, next) => {
    try {
        const cached = (0, memoryCache_1.getCached)('public_featured_jobs_short');
        if (cached) {
            (0, response_1.sendSuccess)(res, cached);
            return;
        }
        const jobs = await prisma_1.prisma.job.findMany({
            where: {
                status: { in: ['PUBLISHED', 'FEATURED'] },
                deletedAt: null,
            },
            select: jobs_controller_1.PUBLIC_JOB_CARD_SELECT,
            orderBy: [{ isFeatured: 'desc' }, { publishedAt: 'desc' }],
            take: 8,
        });
        const sanitizedJobs = await (0, uploadedAssetStore_1.sanitizeJobsCompanyLogos)(jobs);
        (0, memoryCache_1.setCached)('public_featured_jobs_short', sanitizedJobs, 45);
        (0, response_1.sendSuccess)(res, sanitizedJobs);
    }
    catch (error) {
        next(error);
    }
};
exports.getFeaturedJobs = getFeaturedJobs;
const getCompanyActiveJobsWhere = (companyId) => ({
    status: { in: ['PUBLISHED', 'FEATURED'] },
    deletedAt: null,
    OR: [
        { companyId },
        { companyId: null, employer: { companyId } },
    ],
});
/**
 * Computes accurate open-job counts per company, including jobs linked via the
 * employer's companyId when Job.companyId was left null.
 */
const attachCompanyJobCounts = async (companies) => {
    if (companies.length === 0)
        return [];
    const companyIds = companies.map((c) => c.id);
    const matchingJobs = await prisma_1.prisma.job.findMany({
        where: {
            status: { in: ['PUBLISHED', 'FEATURED'] },
            deletedAt: null,
            OR: [
                { companyId: { in: companyIds } },
                { companyId: null, employer: { companyId: { in: companyIds } } },
            ],
        },
        select: {
            companyId: true,
            employer: { select: { companyId: true } },
        },
    });
    const countMap = new Map();
    for (const job of matchingJobs) {
        const cid = job.companyId || job.employer?.companyId;
        if (cid) {
            countMap.set(cid, (countMap.get(cid) || 0) + 1);
        }
    }
    return companies.map((comp) => {
        const totalJobs = countMap.get(comp.id) ?? 0;
        return {
            ...comp,
            totalJobs,
            _count: { ...(comp._count || {}), jobs: totalJobs },
        };
    });
};
const getCompanies = async (req, res, next) => {
    try {
        const cacheKey = `public_companies:${req.originalUrl}`;
        const cached = (0, memoryCache_1.getCached)(cacheKey);
        if (cached) {
            (0, response_1.sendPaginated)(res, cached.companies, cached.total, cached.page, cached.limit);
            return;
        }
        const page = parseInt(req.query.page || '1', 10);
        const limit = parseInt(req.query.limit || '12', 10);
        const skip = (page - 1) * limit;
        const { q, industry, sort } = req.query;
        const where = { deletedAt: null };
        if (q)
            where.name = { contains: String(q) };
        if (industry)
            where.industry = String(industry);
        let enrichedCompanies;
        let total;
        if (sort === 'jobs') {
            const allCompanies = await prisma_1.prisma.company.findMany({
                where,
                select: PUBLIC_COMPANY_CARD_SELECT,
                orderBy: [{ isFeatured: 'desc' }, { name: 'asc' }],
            });
            const counted = await attachCompanyJobCounts(allCompanies);
            counted.sort((a, b) => b.totalJobs - a.totalJobs ||
                (b.isFeatured ? 1 : 0) - (a.isFeatured ? 1 : 0) ||
                String(a.name || '').localeCompare(String(b.name || '')));
            total = counted.length;
            enrichedCompanies = counted.slice(skip, skip + limit);
        }
        else {
            const [companies, count] = await Promise.all([
                prisma_1.prisma.company.findMany({
                    where,
                    select: PUBLIC_COMPANY_CARD_SELECT,
                    orderBy: [{ isFeatured: 'desc' }, { name: 'asc' }],
                    skip,
                    take: limit,
                }),
                prisma_1.prisma.company.count({ where }),
            ]);
            total = count;
            enrichedCompanies = await attachCompanyJobCounts(companies);
        }
        const sanitizedCompanies = await (0, uploadedAssetStore_1.sanitizeCompaniesLogos)(enrichedCompanies);
        (0, memoryCache_1.setCached)(cacheKey, { companies: sanitizedCompanies, total, page, limit }, 45);
        (0, response_1.sendPaginated)(res, sanitizedCompanies, total, page, limit);
    }
    catch (error) {
        next(error);
    }
};
exports.getCompanies = getCompanies;
const getTopCompanies = async (req, res, next) => {
    try {
        const cached = (0, memoryCache_1.getCached)('public_top_companies');
        if (cached) {
            (0, response_1.sendSuccess)(res, cached);
            return;
        }
        const companies = await prisma_1.prisma.company.findMany({
            where: { deletedAt: null },
            select: PUBLIC_COMPANY_CARD_SELECT,
            orderBy: [{ isFeatured: 'desc' }, { createdAt: 'desc' }],
            take: 8,
        });
        const enrichedCompanies = await (0, uploadedAssetStore_1.sanitizeCompaniesLogos)(await attachCompanyJobCounts(companies));
        (0, memoryCache_1.setCached)('public_top_companies', enrichedCompanies, 60);
        (0, response_1.sendSuccess)(res, enrichedCompanies);
    }
    catch (error) {
        next(error);
    }
};
exports.getTopCompanies = getTopCompanies;
const getCompanyBySlug = async (req, res, next) => {
    try {
        const company = await prisma_1.prisma.company.findUnique({
            where: { slug: req.params.slug },
        });
        if (!company || company.deletedAt) {
            throw new errors_1.AppError('Company not found', 404);
        }
        const jobs = await prisma_1.prisma.job.findMany({
            where: getCompanyActiveJobsWhere(company.id),
            include: { location: true, category: true },
            orderBy: { publishedAt: 'desc' },
        });
        const resolvedLogo = await (0, uploadedAssetStore_1.resolveEffectiveCompanyLogo)(company);
        (0, response_1.sendSuccess)(res, {
            ...company,
            logo: resolvedLogo.logo,
            totalJobs: jobs.length,
            jobs,
        });
    }
    catch (error) {
        next(error);
    }
};
exports.getCompanyBySlug = getCompanyBySlug;
const getCompanyJobs = async (req, res, next) => {
    try {
        const company = await prisma_1.prisma.company.findUnique({ where: { slug: req.params.slug } });
        if (!company)
            throw new errors_1.AppError('Company not found', 404);
        const page = parseInt(req.query.page || '1', 10);
        const limit = parseInt(req.query.limit || '10', 10);
        const skip = (page - 1) * limit;
        const where = getCompanyActiveJobsWhere(company.id);
        const [jobs, total] = await Promise.all([
            prisma_1.prisma.job.findMany({
                where,
                include: { location: true, category: true, company: true },
                orderBy: { publishedAt: 'desc' },
                skip,
                take: limit,
            }),
            prisma_1.prisma.job.count({ where }),
        ]);
        const sanitizedJobs = await (0, uploadedAssetStore_1.sanitizeJobsCompanyLogos)(jobs);
        (0, response_1.sendPaginated)(res, sanitizedJobs, total, page, limit);
    }
    catch (error) {
        next(error);
    }
};
exports.getCompanyJobs = getCompanyJobs;
const getCategories = async (req, res, next) => {
    try {
        const cached = (0, memoryCache_1.getCached)('public_categories');
        if (cached) {
            (0, response_1.sendSuccess)(res, cached);
            return;
        }
        const categories = await prisma_1.prisma.category.findMany({
            where: { isActive: true },
            include: {
                _count: {
                    select: {
                        jobs: { where: { status: { in: ['PUBLISHED', 'FEATURED'] }, deletedAt: null } },
                    },
                },
            },
            orderBy: { sortOrder: 'asc' },
        });
        (0, memoryCache_1.setCached)('public_categories', categories, 60);
        (0, response_1.sendSuccess)(res, categories);
    }
    catch (error) {
        next(error);
    }
};
exports.getCategories = getCategories;
const getCategoryBySlug = async (req, res, next) => {
    try {
        const category = await prisma_1.prisma.category.findUnique({
            where: { slug: req.params.slug },
        });
        if (!category)
            throw new errors_1.AppError('Category not found', 404);
        const jobWhere = {
            categoryId: category.id,
            status: { in: ['PUBLISHED', 'FEATURED'] },
            deletedAt: null,
        };
        const [jobs, totalJobs] = await Promise.all([
            prisma_1.prisma.job.findMany({
                where: jobWhere,
                include: { company: true, location: true },
                orderBy: [{ isFeatured: 'desc' }, { publishedAt: 'desc' }],
                take: 100,
            }),
            prisma_1.prisma.job.count({ where: jobWhere }),
        ]);
        const sanitizedJobs = await (0, uploadedAssetStore_1.sanitizeJobsCompanyLogos)(jobs);
        (0, response_1.sendSuccess)(res, {
            ...category,
            jobs: sanitizedJobs,
            totalJobs,
            _count: { jobs: totalJobs },
        });
    }
    catch (error) {
        next(error);
    }
};
exports.getCategoryBySlug = getCategoryBySlug;
const doesJobMatchLocation = (job, loc) => {
    if (job.locationId)
        return job.locationId === loc.id;
    const cityLower = loc.city.trim().toLowerCase();
    if (!cityLower)
        return false;
    const jCity = (job.city || '').trim().toLowerCase();
    const jLocText = (job.locationText || '').trim().toLowerCase();
    return jCity.includes(cityLower) || jLocText.includes(cityLower);
};
const getLocations = async (req, res, next) => {
    try {
        const cached = (0, memoryCache_1.getCached)('public_locations');
        if (cached) {
            (0, response_1.sendSuccess)(res, cached);
            return;
        }
        const [locations, activeJobs] = await Promise.all([
            prisma_1.prisma.location.findMany({
                orderBy: [{ isPopular: 'desc' }, { city: 'asc' }],
            }),
            prisma_1.prisma.job.findMany({
                where: { status: { in: ['PUBLISHED', 'FEATURED'] }, deletedAt: null },
                select: { id: true, locationId: true, city: true, locationText: true },
            }),
        ]);
        const enrichedLocations = locations.map((loc) => ({
            ...loc,
            _count: {
                jobs: activeJobs.filter((job) => doesJobMatchLocation(job, loc)).length,
            },
        }));
        (0, memoryCache_1.setCached)('public_locations', enrichedLocations, 30);
        (0, response_1.sendSuccess)(res, enrichedLocations);
    }
    catch (error) {
        next(error);
    }
};
exports.getLocations = getLocations;
const getLocationBySlug = async (req, res, next) => {
    try {
        const location = await prisma_1.prisma.location.findUnique({
            where: { slug: req.params.slug },
        });
        if (!location)
            throw new errors_1.AppError('Location not found', 404);
        const jobWhere = {
            status: { in: ['PUBLISHED', 'FEATURED'] },
            deletedAt: null,
            OR: [
                { locationId: location.id },
                {
                    locationId: null,
                    OR: [
                        { city: { contains: location.city } },
                        { locationText: { contains: location.city } },
                    ],
                },
            ],
        };
        const [jobs, totalJobs] = await Promise.all([
            prisma_1.prisma.job.findMany({
                where: jobWhere,
                include: { company: true, category: true },
                orderBy: [{ isFeatured: 'desc' }, { publishedAt: 'desc' }],
                take: 100,
            }),
            prisma_1.prisma.job.count({ where: jobWhere }),
        ]);
        const sanitizedJobs = await (0, uploadedAssetStore_1.sanitizeJobsCompanyLogos)(jobs);
        (0, response_1.sendSuccess)(res, {
            ...location,
            jobs: sanitizedJobs,
            totalJobs,
            _count: { jobs: totalJobs },
        });
    }
    catch (error) {
        next(error);
    }
};
exports.getLocationBySlug = getLocationBySlug;
const getSitemap = async (req, res, next) => {
    try {
        const [jobs, companies, categories, locations] = await Promise.all([
            prisma_1.prisma.job.findMany({
                where: { status: { in: ['PUBLISHED', 'FEATURED'] }, deletedAt: null },
                select: { slug: true, updatedAt: true },
            }),
            prisma_1.prisma.company.findMany({
                where: { deletedAt: null },
                select: { slug: true, updatedAt: true },
            }),
            prisma_1.prisma.category.findMany({
                where: { isActive: true },
                select: { slug: true, createdAt: true },
            }),
            prisma_1.prisma.location.findMany({
                select: { slug: true, createdAt: true },
            }),
        ]);
        const baseUrl = process.env.CLIENT_URL || 'https://careerwings.in';
        let xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n`;
        xml += `  <url><loc>${baseUrl}/</loc><changefreq>daily</changefreq><priority>1.0</priority></url>\n`;
        xml += `  <url><loc>${baseUrl}/jobs</loc><changefreq>hourly</changefreq><priority>0.9</priority></url>\n`;
        xml += `  <url><loc>${baseUrl}/companies</loc><changefreq>daily</changefreq><priority>0.8</priority></url>\n`;
        xml += `  <url><loc>${baseUrl}/pricing</loc><changefreq>weekly</changefreq><priority>0.7</priority></url>\n`;
        jobs.forEach(j => {
            xml += `  <url><loc>${baseUrl}/jobs/${j.slug}</loc><lastmod>${j.updatedAt.toISOString()}</lastmod><priority>0.8</priority></url>\n`;
        });
        companies.forEach(c => {
            xml += `  <url><loc>${baseUrl}/companies/${c.slug}</loc><lastmod>${c.updatedAt.toISOString()}</lastmod><priority>0.7</priority></url>\n`;
        });
        categories.forEach(cat => {
            xml += `  <url><loc>${baseUrl}/categories/${cat.slug}</loc><priority>0.6</priority></url>\n`;
        });
        locations.forEach(loc => {
            xml += `  <url><loc>${baseUrl}/locations/${loc.slug}</loc><priority>0.6</priority></url>\n`;
        });
        xml += `</urlset>`;
        res.header('Content-Type', 'application/xml');
        res.send(xml);
    }
    catch (error) {
        next(error);
    }
};
exports.getSitemap = getSitemap;
const getRobots = (req, res) => {
    const baseUrl = (0, seo_service_1.resolveProductionSiteUrl)(process.env.CLIENT_URL);
    res.setHeader('Cache-Control', 'no-cache, must-revalidate');
    res.type('text/plain');
    res.send((0, seo_service_1.buildDefaultRobotsTxt)(baseUrl));
};
exports.getRobots = getRobots;
// ---- COOL PLACES TO WORK ----
exports.resolveCoolPlaceBrandFallback = uploadedAssetStore_1.resolveBrandLogoFallback;
const healCoolPlaceLogos = async (logos) => {
    const healed = [];
    for (const logo of logos) {
        const isMissingUpload = !logo.logoUrl ||
            (logo.logoUrl.startsWith('/uploads/') && !(await (0, uploadedAssetStore_1.doesUploadedAssetExistEverywhere)(logo.logoUrl)));
        if (isMissingUpload) {
            const fallbackUrl = (0, exports.resolveCoolPlaceBrandFallback)(logo.name);
            if (fallbackUrl) {
                await prisma_1.prisma.coolPlaceLogo
                    .update({ where: { id: logo.id }, data: { logoUrl: fallbackUrl } })
                    .catch(() => { });
                healed.push({ ...logo, logoUrl: fallbackUrl });
                continue;
            }
        }
        healed.push(logo);
    }
    return healed;
};
exports.healCoolPlaceLogos = healCoolPlaceLogos;
const DEFAULT_COOL_PLACES = [
    { name: 'Tata Consultancy', logoUrl: '/images/brands/tcs.png', website: 'https://www.tcs.com/careers', displayOrder: 1 },
    { name: 'Wipro', logoUrl: '/images/brands/wipro.png', website: 'https://careers.wipro.com', displayOrder: 2 },
    { name: 'Infosys', logoUrl: '/images/brands/infosys.png', website: 'https://www.infosys.com/careers', displayOrder: 3 },
    { name: 'Capgemini', logoUrl: '/images/brands/capgemini.png', website: 'https://www.capgemini.com/in-en/careers', displayOrder: 4 },
    { name: 'HCL Technologies', logoUrl: '/images/brands/hcl.png', website: 'https://www.hcltech.com/careers', displayOrder: 5 },
    { name: 'Kotak Mahindra', logoUrl: '/images/brands/kotak.png', website: 'https://www.kotak.com/en/general/careers.html', displayOrder: 6 },
    { name: 'NTT Data', logoUrl: '/images/brands/ntt-data.png', website: 'https://in.nttdata.com/en/careers', displayOrder: 7 },
    { name: 'LTIMindtree', logoUrl: '/images/brands/ltimindtree.png', website: 'https://www.ltimindtree.com/careers', displayOrder: 8 },
    { name: 'Oil India Limited', logoUrl: '/images/brands/oil-india.png', website: 'https://www.oil-india.com/careers', displayOrder: 9 },
    { name: 'HDFC Bank', logoUrl: '/images/brands/hdfc.png', website: 'https://www.hdfcbank.com/content/bbp/repositories/723fb80a-2dde-42a3-9793-7ae1be57c87f/careers', displayOrder: 10 },
];
const getPublicCoolPlaces = async (req, res, next) => {
    try {
        const cached = (0, memoryCache_1.getCached)('public_cool_places');
        if (cached) {
            (0, response_1.sendSuccess)(res, cached);
            return;
        }
        let logos = await prisma_1.prisma.coolPlaceLogo.findMany({
            where: { isActive: true },
            orderBy: { displayOrder: 'asc' },
        });
        // Auto-seed defaults if no logos exist
        if (logos.length === 0) {
            await prisma_1.prisma.coolPlaceLogo.createMany({
                data: DEFAULT_COOL_PLACES.map(d => ({ ...d, isActive: true })),
            });
            logos = await prisma_1.prisma.coolPlaceLogo.findMany({
                where: { isActive: true },
                orderBy: { displayOrder: 'asc' },
            });
        }
        else {
            logos = await (0, exports.healCoolPlaceLogos)(logos);
        }
        (0, memoryCache_1.setCached)('public_cool_places', logos, 60);
        (0, response_1.sendSuccess)(res, logos);
    }
    catch (error) {
        next(error);
    }
};
exports.getPublicCoolPlaces = getPublicCoolPlaces;
const getPublicSettings = async (req, res, next) => {
    try {
        const cached = (0, memoryCache_1.getCached)('public_settings');
        if (cached) {
            (0, response_1.sendSuccess)(res, cached);
            return;
        }
        const settings = await prisma_1.prisma.adminSetting.findMany({
            where: {
                group: { in: ['GENERAL', 'CMS', 'HERO', 'SEO'] },
            },
        });
        const map = {};
        settings.forEach((s) => {
            map[s.key] = s.value;
        });
        if (map.HERO_IMAGE_URL && map.HERO_IMAGE_URL.startsWith('/uploads/') && !(await (0, uploadedAssetStore_1.doesUploadedAssetExistEverywhere)(map.HERO_IMAGE_URL))) {
            map.HERO_IMAGE_URL = '/images/hero-banner.png';
            prisma_1.prisma.adminSetting
                .updateMany({ where: { key: 'HERO_IMAGE_URL' }, data: { value: '/images/hero-banner.png' } })
                .catch(() => { });
        }
        if (map.SITE_LOGO_URL && map.SITE_LOGO_URL.startsWith('/uploads/') && !(await (0, uploadedAssetStore_1.doesUploadedAssetExistEverywhere)(map.SITE_LOGO_URL))) {
            map.SITE_LOGO_URL = '/images/logo.png';
            prisma_1.prisma.adminSetting
                .updateMany({ where: { key: 'SITE_LOGO_URL' }, data: { value: '/images/logo.png' } })
                .catch(() => { });
        }
        (0, memoryCache_1.setCached)('public_settings', map, 60);
        (0, response_1.sendSuccess)(res, map);
    }
    catch (error) {
        next(error);
    }
};
exports.getPublicSettings = getPublicSettings;
const getPublicEducationMaster = async (req, res, next) => {
    try {
        const cached = (0, memoryCache_1.getCached)('public_education_master');
        if (cached) {
            (0, response_1.sendSuccess)(res, cached, 'Education and degree master list');
            return;
        }
        const data = await (0, admin_controller_1.getEducationMasterData)();
        (0, memoryCache_1.setCached)('public_education_master', data, 300);
        (0, response_1.sendSuccess)(res, data, 'Education and degree master list');
    }
    catch (error) {
        next(error);
    }
};
exports.getPublicEducationMaster = getPublicEducationMaster;
const getVapidPublicKey = async (_req, res, next) => {
    try {
        const { publicKey } = await (0, push_service_1.getVapidKeys)();
        (0, response_1.sendSuccess)(res, { publicKey });
    }
    catch (error) {
        next(error);
    }
};
exports.getVapidPublicKey = getVapidPublicKey;
//# sourceMappingURL=public.controller.js.map